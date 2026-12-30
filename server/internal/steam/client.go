package steam

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"
)

const (
	defaultAPIURL    = "https://api.steampowered.com"
	steamProfileBase = "https://steamcommunity.com/profiles/"
	userAgent        = "ludra-server"
	maxAPIResponse   = 4 << 20
	visibilityPublic = 3
	steamHTTPTimeout = 10 * time.Second
)

var errSteamUnavailable = errors.New("steam api unavailable")

var ErrAchievementsPrivate = errors.New("steam achievements are private")

type Client struct {
	apiKey    string
	publicURL string
	realm     string
	openIDURL string
	apiURL    string
	http      *http.Client
}

type playerSummary struct {
	PersonaName string
	ProfileURL  string
}

type OwnedGameEntry struct {
	AppID           string
	Name            string
	PlaytimeMinutes uint64
}

func NewClient(apiKey, publicURL string) *Client {
	cleanURL, realm, ok := parsePublicURL(publicURL)
	if !ok {
		cleanURL = ""
		realm = ""
	}
	return &Client{
		apiKey:    strings.TrimSpace(apiKey),
		publicURL: cleanURL,
		realm:     realm,
		openIDURL: defaultOpenIDEndpoint,
		apiURL:    defaultAPIURL,
		http: &http.Client{
			Timeout: steamHTTPTimeout,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
	}
}

func (c *Client) Available() bool {
	return c != nil && c.apiKey != "" && c.publicURL != "" && c.realm != ""
}

func (c *Client) sanitizeError(op string, err error) error {
	if err == nil {
		return nil
	}
	var urlErr *url.Error
	if errors.As(err, &urlErr) && urlErr.Err != nil {
		err = urlErr.Err
	}
	message := err.Error()
	if c.apiKey != "" {
		message = strings.ReplaceAll(message, c.apiKey, "[redacted]")
	}
	return fmt.Errorf("%s: %s", op, message)
}

func (c *Client) defaultProfileURL(steamID string) string {
	return steamProfileBase + steamID
}

func (c *Client) safeProfileURL(raw, steamID string) string {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Scheme != "https" || parsed.Host != "steamcommunity.com" {
		return c.defaultProfileURL(steamID)
	}
	return parsed.String()
}

func (c *Client) doGet(ctx context.Context, path string, params url.Values) (int, []byte, error) {
	params.Set("key", c.apiKey)
	endpoint := c.apiURL + path + "?" + params.Encode()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return 0, nil, c.sanitizeError("steam request", err)
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "application/json")

	resp, err := c.http.Do(req)
	if err != nil {
		return 0, nil, c.sanitizeError("steam request", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxAPIResponse))
	if err != nil {
		return resp.StatusCode, nil, c.sanitizeError("steam response", err)
	}
	return resp.StatusCode, body, nil
}

func (c *Client) playerSummary(ctx context.Context, steamID string) (playerSummary, error) {
	status, body, err := c.doGet(ctx, "/ISteamUser/GetPlayerSummaries/v2/", url.Values{
		"steamids": {steamID},
	})
	if err != nil {
		return playerSummary{}, errSteamUnavailable
	}
	if status != http.StatusOK {
		return playerSummary{}, errSteamUnavailable
	}

	var payload struct {
		Response struct {
			Players []struct {
				SteamID     string `json:"steamid"`
				PersonaName string `json:"personaname"`
				ProfileURL  string `json:"profileurl"`
			} `json:"players"`
		} `json:"response"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return playerSummary{}, errSteamUnavailable
	}
	if len(payload.Response.Players) == 0 {
		return playerSummary{}, errSteamUnavailable
	}

	player := payload.Response.Players[0]
	name := strings.TrimSpace(player.PersonaName)
	if name == "" {
		name = steamID
	}
	return playerSummary{
		PersonaName: name,
		ProfileURL:  c.safeProfileURL(player.ProfileURL, steamID),
	}, nil
}

func (c *Client) OwnedLibrary(ctx context.Context, steamID string) (bool, []OwnedGameEntry, error) {
	status, body, err := c.doGet(ctx, "/IPlayerService/GetOwnedGames/v1/", url.Values{
		"steamid":                   {steamID},
		"include_appinfo":           {"1"},
		"include_played_free_games": {"1"},
	})
	if err != nil {
		return false, nil, errSteamUnavailable
	}
	if status == http.StatusForbidden {
		return false, nil, nil
	}
	if status != http.StatusOK {
		return false, nil, errSteamUnavailable
	}

	var payload struct {
		Response struct {
			GameCount *int `json:"game_count"`
			Games     []struct {
				AppID           int64  `json:"appid"`
				Name            string `json:"name"`
				PlaytimeForever int64  `json:"playtime_forever"`
			} `json:"games"`
		} `json:"response"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return false, nil, errSteamUnavailable
	}
	if payload.Response.GameCount == nil {
		return false, nil, nil
	}

	out := make([]OwnedGameEntry, 0, len(payload.Response.Games))
	for _, game := range payload.Response.Games {
		if game.AppID <= 0 {
			continue
		}
		name := strings.TrimSpace(strings.NewReplacer("™", "", "®", "").Replace(game.Name))
		if name == "" {
			continue
		}
		var playtime uint64
		if game.PlaytimeForever > 0 {
			playtime = uint64(game.PlaytimeForever)
		}
		out = append(out, OwnedGameEntry{
			AppID:           strconv.FormatInt(game.AppID, 10),
			Name:            name,
			PlaytimeMinutes: playtime,
		})
	}
	slices.SortFunc(out, func(a, b OwnedGameEntry) int {
		if a.PlaytimeMinutes > b.PlaytimeMinutes {
			return -1
		}
		if a.PlaytimeMinutes < b.PlaytimeMinutes {
			return 1
		}
		return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	})
	return true, out, nil
}

func (c *Client) Achievements(ctx context.Context, steamID, appID string) (int, int, error) {
	status, body, err := c.doGet(ctx, "/ISteamUserStats/GetPlayerAchievements/v1/", url.Values{
		"steamid": {steamID},
		"appid":   {appID},
	})
	if err != nil {
		return 0, 0, errSteamUnavailable
	}

	var payload struct {
		PlayerStats struct {
			Success      bool   `json:"success"`
			Error        string `json:"error"`
			Achievements []struct {
				Achieved int `json:"achieved"`
			} `json:"achievements"`
		} `json:"playerstats"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return 0, 0, errSteamUnavailable
	}
	if status == http.StatusBadRequest && strings.Contains(payload.PlayerStats.Error, "no stats") {
		return 0, 0, nil
	}
	if status == http.StatusForbidden {
		return 0, 0, ErrAchievementsPrivate
	}
	if status != http.StatusOK || !payload.PlayerStats.Success {
		return 0, 0, errSteamUnavailable
	}

	done := 0
	for _, achievement := range payload.PlayerStats.Achievements {
		if achievement.Achieved == 1 {
			done++
		}
	}
	return done, len(payload.PlayerStats.Achievements), nil
}
