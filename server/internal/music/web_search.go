package music

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
)

const (
	webSearchURL     = "https://www.youtube.com/youtubei/v1/search?prettyPrint=false"
	webClientVersion = "2.20250101.00.00"
	webVideosOnly    = "EgIQAQ=="
	webLiveBadge     = "BADGE_STYLE_TYPE_LIVE_NOW"
	webLimit         = 4 << 20
)

var errWebFormat = errors.New("unexpected search response")

type webText struct {
	SimpleText string `json:"simpleText"`
	Runs       []struct {
		Text string `json:"text"`
	} `json:"runs"`
}

func (t webText) String() string {
	if t.SimpleText != "" {
		return t.SimpleText
	}
	var joined strings.Builder
	for _, run := range t.Runs {
		joined.WriteString(run.Text)
	}
	return joined.String()
}

type webVideo struct {
	VideoID string  `json:"videoId"`
	Title   webText `json:"title"`
	Owner   webText `json:"ownerText"`
	Length  webText `json:"lengthText"`
	Badges  []struct {
		Badge struct {
			Style string `json:"style"`
		} `json:"metadataBadgeRenderer"`
	} `json:"badges"`
	Upcoming *struct{} `json:"upcomingEventData"`
}

func (v *webVideo) live() bool {
	for _, badge := range v.Badges {
		if badge.Badge.Style == webLiveBadge {
			return true
		}
	}
	return false
}

type webResponse struct {
	Contents struct {
		Columns struct {
			Primary struct {
				List struct {
					Sections []struct {
						Section struct {
							Items []struct {
								Video *webVideo `json:"videoRenderer"`
							} `json:"contents"`
						} `json:"itemSectionRenderer"`
					} `json:"contents"`
				} `json:"sectionListRenderer"`
			} `json:"primaryContents"`
		} `json:"twoColumnSearchResultsRenderer"`
	} `json:"contents"`
}

func (c *Client) searchWeb(ctx context.Context, query string) ([]TrackInfo, error) {
	payload, err := json.Marshal(map[string]any{
		"context": map[string]any{
			"client": map[string]string{"clientName": "WEB", "clientVersion": webClientVersion, "hl": "pt", "gl": "BR"},
		},
		"query":  query,
		"params": webVideosOnly,
	})
	if err != nil {
		return nil, err
	}
	body, err := c.fetcher.PostJSON(ctx, webSearchURL, payload, webLimit)
	if err != nil {
		return nil, err
	}
	return parseWebSearch(body)
}

func parseWebSearch(body []byte) ([]TrackInfo, error) {
	var parsed webResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, err
	}
	sections := parsed.Contents.Columns.Primary.List.Sections
	if len(sections) == 0 {
		return nil, errWebFormat
	}
	var results []TrackInfo
	seen := make(map[string]bool)
	for _, section := range sections {
		for _, item := range section.Section.Items {
			video := item.Video
			if video == nil || !ValidVideoID(video.VideoID) || seen[video.VideoID] {
				continue
			}
			seen[video.VideoID] = true
			results = append(results, TrackInfo{
				VideoID:         video.VideoID,
				Title:           cleanText(video.Title.String(), 140),
				Author:          cleanText(video.Owner.String(), 80),
				DurationSeconds: parseClockDuration(video.Length.String()),
				Unplayable:      video.Upcoming != nil,
				Live:            video.live(),
			})
			if len(results) == maxResults {
				return results, nil
			}
		}
	}
	return results, nil
}

func parseClockDuration(raw string) uint32 {
	var total uint64
	for _, part := range strings.Split(raw, ":") {
		value, err := strconv.ParseUint(strings.TrimSpace(part), 10, 32)
		if err != nil {
			return 0
		}
		total = total*60 + value
	}
	return uint32(total)
}
