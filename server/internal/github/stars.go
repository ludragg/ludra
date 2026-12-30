package github

import (
	"context"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	starsPerPage = 100
	starPages    = 3
	starMedia    = "application/vnd.github.star+json"
)

var repositoryCreated = time.Date(2026, time.November, 12, 0, 0, 0, 0, time.UTC)

type star struct {
	StarredAt time.Time `json:"starred_at"`
	Repo      struct {
		FullName string `json:"full_name"`
	} `json:"repo"`
}

func (c *Client) starred(ctx context.Context, login string) (bool, error) {
	for page := 1; page <= starPages; page++ {
		query := url.Values{
			"sort":      {"created"},
			"direction": {"desc"},
			"per_page":  {strconv.Itoa(starsPerPage)},
			"page":      {strconv.Itoa(page)},
		}
		var stars []star
		path := "/users/" + url.PathEscape(login) + "/starred?" + query.Encode()
		if _, err := c.fetchAs(ctx, path, "", starMedia, &stars); err != nil {
			return false, err
		}
		for _, entry := range stars {
			if strings.EqualFold(entry.Repo.FullName, c.repo) {
				return true, nil
			}
		}
		if len(stars) < starsPerPage || stars[len(stars)-1].StarredAt.Before(repositoryCreated) {
			return false, nil
		}
	}
	return false, nil
}
