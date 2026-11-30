package github

import (
	"context"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	pioneerSlots    = 5
	commitsPerPage  = 100
	rosterAge       = time.Minute
	excludedAuthor  = "claude"
	countedAuthorAs = "User"
)

var lastPagePattern = regexp.MustCompile(`[?&]page=(\d+)[^>]*>;\s*rel="last"`)

type author struct {
	ID    int64  `json:"id"`
	Login string `json:"login"`
	Type  string `json:"type"`
}

type commit struct {
	Author *author `json:"author"`
}

type roster struct {
	mu     sync.Mutex
	ids    []int64
	readAt time.Time
}

func (c *Client) pioneer(ctx context.Context, id int64) (bool, error) {
	c.roster.mu.Lock()
	defer c.roster.mu.Unlock()

	if len(c.roster.ids) < pioneerSlots && time.Since(c.roster.readAt) > rosterAge {
		ids, err := c.firstAuthors(ctx)
		if err != nil {
			return false, err
		}
		c.roster.ids, c.roster.readAt = ids, time.Now()
	}
	return slices.Contains(c.roster.ids, id), nil
}

func (c *Client) firstAuthors(ctx context.Context) ([]int64, error) {
	newest, last, err := c.commits(ctx, 1)
	if err != nil {
		return nil, err
	}

	var found []int64
	for page := last; page >= 1; page-- {
		commits := newest
		if page > 1 {
			if commits, _, err = c.commits(ctx, page); err != nil {
				return nil, err
			}
		}
		for _, entry := range slices.Backward(commits) {
			if !countable(entry.Author) || slices.Contains(found, entry.Author.ID) {
				continue
			}
			found = append(found, entry.Author.ID)
			if len(found) == pioneerSlots {
				return found, nil
			}
		}
	}
	return found, nil
}

func (c *Client) commits(ctx context.Context, page int) ([]commit, int, error) {
	query := url.Values{
		"sha":      {mainBranch},
		"per_page": {strconv.Itoa(commitsPerPage)},
		"page":     {strconv.Itoa(page)},
	}
	var result []commit
	header, err := c.fetch(ctx, "/repos/"+c.repo+"/commits?"+query.Encode(), "", &result)
	if err != nil {
		return nil, 0, err
	}

	last := page
	if match := lastPagePattern.FindStringSubmatch(header.Get("Link")); match != nil {
		if last, err = strconv.Atoi(match[1]); err != nil {
			return nil, 0, err
		}
	}
	return result, last, nil
}

func countable(candidate *author) bool {
	return candidate != nil && candidate.Type == countedAuthorAs && !strings.EqualFold(candidate.Login, excludedAuthor)
}
