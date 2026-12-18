package steam

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	openIDNamespace        = "http://specs.openid.net/auth/2.0"
	openIDIdentifierSelect = "http://specs.openid.net/auth/2.0/identifier_select"
	defaultOpenIDEndpoint  = "https://steamcommunity.com/openid/login"
	callbackPath           = "/auth/steam/callback"
	stateBytes             = 32
	stateTTL               = 10 * time.Minute
	nonceMaxAge            = 10 * time.Minute
	nonceFutureSkew        = time.Minute
	nonceRetention         = 15 * time.Minute
	steamIDBase            = uint64(76561197960265728)
	maxOpenIDResponseBytes = 64 << 10
)

var (
	claimedIDPattern = regexp.MustCompile(`^https://steamcommunity\.com/openid/id/([0-9]{17})$`)
	requiredSigned   = []string{
		"op_endpoint",
		"claimed_id",
		"identity",
		"return_to",
		"response_nonce",
		"assoc_handle",
	}

	errInvalidOpenID = errors.New("invalid steam openid response")
	errReplayedNonce = errors.New("replayed steam openid nonce")
)

func parsePublicURL(raw string) (string, string, bool) {
	trimmed := strings.TrimRight(strings.TrimSpace(raw), "/")
	if trimmed == "" {
		return "", "", false
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return "", "", false
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return "", "", false
	}
	if parsed.Host == "" || parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" {
		return "", "", false
	}
	realm := parsed.Scheme + "://" + parsed.Host
	return trimmed, realm, true
}

func randomToken() (string, error) {
	buf := make([]byte, stateBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

func (c *Client) authURL(state string) (string, string) {
	returnTo := c.publicURL + callbackPath + "?state=" + url.QueryEscape(state)
	params := url.Values{
		"openid.ns":         {openIDNamespace},
		"openid.mode":       {"checkid_setup"},
		"openid.return_to":  {returnTo},
		"openid.realm":      {c.realm},
		"openid.identity":   {openIDIdentifierSelect},
		"openid.claimed_id": {openIDIdentifierSelect},
	}
	return c.openIDURL + "?" + params.Encode(), returnTo
}

func parseClaimedSteamID(claimedID, identity string) (string, bool) {
	if claimedID == "" || claimedID != identity {
		return "", false
	}
	match := claimedIDPattern.FindStringSubmatch(claimedID)
	if len(match) != 2 {
		return "", false
	}
	steamID := match[1]
	parsed, err := strconv.ParseUint(steamID, 10, 64)
	if err != nil || parsed < steamIDBase {
		return "", false
	}
	return steamID, true
}

func validateSignedFields(signed string) bool {
	if signed == "" {
		return false
	}
	present := make(map[string]struct{})
	for _, field := range strings.Split(signed, ",") {
		name := strings.TrimSpace(field)
		if name != "" {
			present[name] = struct{}{}
		}
	}
	for _, required := range requiredSigned {
		if _, ok := present[required]; !ok {
			return false
		}
	}
	return true
}

func validateNonceFormat(nonce string, now time.Time) bool {
	if len(nonce) < 21 || len(nonce) > 255 {
		return false
	}
	timestamp := nonce[:20]
	if timestamp[19] != 'Z' {
		return false
	}
	issued, err := time.Parse(time.RFC3339, timestamp)
	if err != nil {
		return false
	}
	if issued.Before(now.Add(-nonceMaxAge)) || issued.After(now.Add(nonceFutureSkew)) {
		return false
	}
	return true
}

func (c *Client) checkAuthentication(ctx context.Context, query url.Values) (bool, error) {
	form := url.Values{}
	for key, values := range query {
		if !strings.HasPrefix(key, "openid.") {
			continue
		}
		if len(values) != 1 {
			return false, errInvalidOpenID
		}
		form.Set(key, values[0])
	}
	form.Set("openid.mode", "check_authentication")

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.openIDURL, strings.NewReader(form.Encode()))
	if err != nil {
		return false, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("User-Agent", userAgent)

	resp, err := c.http.Do(req)
	if err != nil {
		return false, c.sanitizeError("steam openid check", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return false, errSteamUnavailable
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxOpenIDResponseBytes))
	if err != nil {
		return false, err
	}

	var (
		hasNamespace bool
		isValid      bool
		seenValid    bool
	)
	for _, line := range strings.Split(string(body), "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		key, value, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		switch key {
		case "ns":
			hasNamespace = value == openIDNamespace
		case "is_valid":
			if seenValid {
				return false, errInvalidOpenID
			}
			seenValid = true
			isValid = value == "true"
		}
	}
	return hasNamespace && isValid, nil
}
