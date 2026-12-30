package github

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	mainBranch  = "main"
	bugLabel    = "valid bug"
	userAgent   = "ludra-server"
	grantType   = "urn:ietf:params:oauth:grant-type:device_code"
	maxResponse = 4 << 20
)

var errRateLimited = errors.New("github rate limit reached")

type Client struct {
	clientID string
	repo     string
	webURL   string
	apiURL   string
	http     *http.Client
	roster   roster
}

type deviceCode struct {
	DeviceCode      string `json:"device_code"`
	UserCode        string `json:"user_code"`
	VerificationURI string `json:"verification_uri"`
	ExpiresIn       int    `json:"expires_in"`
	Interval        int    `json:"interval"`
}

type grant struct {
	AccessToken string `json:"access_token"`
	Error       string `json:"error"`
	Interval    int    `json:"interval"`
}

type account struct {
	ID    int64  `json:"id"`
	Login string `json:"login"`
}

type earned struct {
	developer bool
	bugHunter bool
	pioneer   bool
	stargazer bool
}

func NewClient(clientID, repo string) *Client {
	return &Client{
		clientID: clientID,
		repo:     repo,
		webURL:   "https://github.com",
		apiURL:   "https://api.github.com",
		http:     &http.Client{Timeout: 10 * time.Second},
	}
}

func (c *Client) requestCode(ctx context.Context) (deviceCode, error) {
	var code deviceCode
	err := c.post(ctx, "/login/device/code", url.Values{"client_id": {c.clientID}}, &code)
	if err == nil && (code.DeviceCode == "" || code.UserCode == "" || code.VerificationURI == "" || code.ExpiresIn <= 0) {
		err = errors.New("github returned no device code")
	}
	return code, err
}

func (c *Client) requestGrant(ctx context.Context, device string) (grant, error) {
	var result grant
	err := c.post(ctx, "/login/oauth/access_token", url.Values{
		"client_id":   {c.clientID},
		"device_code": {device},
		"grant_type":  {grantType},
	}, &result)
	return result, err
}

func (c *Client) authorizedAccount(ctx context.Context, token string) (account, error) {
	return c.fetchAccount(ctx, "/user", token)
}

func (c *Client) account(ctx context.Context, id int64) (account, error) {
	return c.fetchAccount(ctx, "/user/"+strconv.FormatInt(id, 10), "")
}

func (c *Client) fetchAccount(ctx context.Context, path, token string) (account, error) {
	var result account
	err := c.get(ctx, path, token, &result)
	if err == nil && (result.ID == 0 || result.Login == "") {
		err = errors.New("github returned no account")
	}
	return result, err
}

func (c *Client) contributions(ctx context.Context, owner account) (earned, error) {
	var result earned
	var err error
	if result.developer, err = c.committed(ctx, owner.Login); err != nil {
		return earned{}, err
	}
	if result.developer {
		if result.pioneer, err = c.pioneer(ctx, owner.ID); err != nil {
			return earned{}, err
		}
	}
	if result.bugHunter, err = c.reportedBug(ctx, owner.Login); err != nil {
		return earned{}, err
	}
	if result.stargazer, err = c.starred(ctx, owner.Login); err != nil {
		return earned{}, err
	}
	return result, nil
}

func (c *Client) committed(ctx context.Context, login string) (bool, error) {
	query := url.Values{"sha": {mainBranch}, "author": {login}, "per_page": {"1"}}
	var commits []struct{}
	if err := c.get(ctx, "/repos/"+c.repo+"/commits?"+query.Encode(), "", &commits); err != nil {
		return false, err
	}
	return len(commits) > 0, nil
}

func (c *Client) reportedBug(ctx context.Context, login string) (bool, error) {
	filter := fmt.Sprintf("repo:%s is:issue author:%s label:%q", c.repo, login, bugLabel)
	query := url.Values{"q": {filter}, "per_page": {"1"}}
	var result struct {
		Total *int `json:"total_count"`
	}
	if err := c.get(ctx, "/search/issues?"+query.Encode(), "", &result); err != nil {
		return false, err
	}
	if result.Total == nil {
		return false, errors.New("github returned no search result")
	}
	return *result.Total > 0, nil
}

func (c *Client) post(ctx context.Context, path string, form url.Values, result any) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, c.webURL+path, strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	request.Header.Set("Accept", "application/json")
	_, err = c.do(request, result)
	return err
}

func (c *Client) get(ctx context.Context, path, token string, result any) error {
	_, err := c.fetch(ctx, path, token, result)
	return err
}

func (c *Client) fetch(ctx context.Context, path, token string, result any) (http.Header, error) {
	return c.fetchAs(ctx, path, token, "application/vnd.github+json", result)
}

func (c *Client) fetchAs(ctx context.Context, path, token, media string, result any) (http.Header, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, c.apiURL+path, nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("Accept", media)
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	return c.do(request, result)
}

func (c *Client) do(request *http.Request, result any) (http.Header, error) {
	request.Header.Set("User-Agent", userAgent)
	response, err := c.http.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()

	switch {
	case response.StatusCode == http.StatusOK:
		return response.Header, json.NewDecoder(io.LimitReader(response.Body, maxResponse)).Decode(result)
	case response.StatusCode == http.StatusTooManyRequests,
		response.StatusCode == http.StatusForbidden && response.Header.Get("X-RateLimit-Remaining") == "0":
		return nil, errRateLimited
	default:
		return nil, fmt.Errorf("%s %s: %s", request.Method, request.URL.Path, response.Status)
	}
}
