package music

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"testing"

	"ludra/internal/unfurl"
)

func TestExtractVideoID(t *testing.T) {
	cases := []struct {
		input string
		want  string
	}{
		{"a5uQMwRMHcs", ""},
		{"Metamorfose", ""},
		{"https://www.youtube.com/watch?v=a5uQMwRMHcs&t=42s", "a5uQMwRMHcs"},
		{"https://youtu.be/a5uQMwRMHcs?si=abc", "a5uQMwRMHcs"},
		{"https://music.youtube.com/watch?v=a5uQMwRMHcs", "a5uQMwRMHcs"},
		{"youtube.com/shorts/a5uQMwRMHcs", "a5uQMwRMHcs"},
		{"daft punk instant crush", ""},
		{"https://evil.example/watch?v=a5uQMwRMHcs", ""},
	}
	for _, tc := range cases {
		if got := ExtractVideoID(tc.input); got != tc.want {
			t.Fatalf("ExtractVideoID(%q) = %q, want %q", tc.input, got, tc.want)
		}
	}
}

func TestDurationParsing(t *testing.T) {
	if got := parseISODuration("PT5M37S"); got != 337 {
		t.Fatalf("parseISODuration(PT5M37S) = %d, want 337", got)
	}
	if got := parseISODuration("PT1H2M3S"); got != 3723 {
		t.Fatalf("parseISODuration(PT1H2M3S) = %d, want 3723", got)
	}
}

func TestSearchWithoutAPIKeyReturnsUnavailable(t *testing.T) {
	client := New("", nil)
	if _, err := client.Search(context.Background(), "daft punk"); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("Search without API key returned %v, want ErrUnavailable", err)
	}
}

func TestQuotaErrorDetection(t *testing.T) {
	quotaErr := &unfurl.StatusError{
		Code: http.StatusForbidden,
		Body: []byte(`{"error":{"errors":[{"reason":"quotaExceeded"}]}}`),
	}
	if !isQuotaError(quotaErr) {
		t.Fatalf("expected 403 quotaExceeded to be detected as quota error")
	}
	otherErr := &unfurl.StatusError{
		Code: http.StatusForbidden,
		Body: []byte(`{"error":{"errors":[{"reason":"keyInvalid"}]}}`),
	}
	if isQuotaError(otherErr) {
		t.Fatalf("expected non-quota 403 not to be detected as quota error")
	}
}

func TestNegativeTrackCache(t *testing.T) {
	client := New("", nil)
	id := "zzzzzzzzzzz"

	if client.IsCachedTrack(id) {
		t.Fatalf("expected unknown id not to be cached initially")
	}

	client.rememberMissing(id)
	if !client.IsCachedTrack(id) {
		t.Fatalf("expected missing id to be present in negative cache")
	}
	if _, err := client.Resolve(context.Background(), id); !errors.Is(err, ErrNotFound) {
		t.Fatalf("Resolve for negative-cached id returned %v, want ErrNotFound", err)
	}
	if !isNotFoundError(&unfurl.StatusError{Code: http.StatusNotFound}) {
		t.Fatalf("expected 404 to be treated as not-found error")
	}
	if isNotFoundError(&unfurl.StatusError{Code: http.StatusInternalServerError}) {
		t.Fatalf("expected 500 not to be treated as not-found error")
	}
}

func TestWebSearchParsing(t *testing.T) {
	body := []byte(`{"contents":{"twoColumnSearchResultsRenderer":{"primaryContents":{"sectionListRenderer":{"contents":[
		{"itemSectionRenderer":{"contents":[
			{"adSlotRenderer":{}},
			{"videoRenderer":{"videoId":"a5uQMwRMHcs","title":{"runs":[{"text":"Instant Crush"}]},"ownerText":{"runs":[{"text":"Daft Punk"}]},"lengthText":{"simpleText":"5:40"}}},
			{"videoRenderer":{"videoId":"a5uQMwRMHcs","title":{"runs":[{"text":"Repeated"}]}}},
			{"videoRenderer":{"videoId":"jfKfPfyJRdk","title":{"runs":[{"text":"Live radio"}]},"ownerText":{"runs":[{"text":"Lofi"}]}}}
		]}},
		{"continuationItemRenderer":{}}
	]}}}}}`)
	results, err := parseWebSearch(body)
	if err != nil {
		t.Fatalf("parseWebSearch returned %v", err)
	}
	want := []TrackInfo{
		{VideoID: "a5uQMwRMHcs", Title: "Instant Crush", Author: "Daft Punk", DurationSeconds: 340},
		{VideoID: "jfKfPfyJRdk", Title: "Live radio", Author: "Lofi"},
	}
	if !slices.Equal(results, want) {
		t.Fatalf("parseWebSearch = %+v, want %+v", results, want)
	}
	if _, err := parseWebSearch([]byte(`{"contents":{}}`)); err == nil {
		t.Fatalf("an unknown response shape must be an error")
	}
	if got := parseClockDuration("1:02:03"); got != 3723 {
		t.Fatalf("parseClockDuration(1:02:03) = %d, want 3723", got)
	}
}

func TestExtractPlaylist(t *testing.T) {
	cases := []struct {
		input string
		want  PlaylistLink
		ok    bool
	}{
		{"https://www.youtube.com/playlist?list=PLabc_123", PlaylistLink{ListID: "PLabc_123"}, true},
		{"https://www.youtube.com/watch?v=a5uQMwRMHcs&list=RDa5uQMwRMHcs&start_radio=1", PlaylistLink{ListID: "RDa5uQMwRMHcs", VideoID: "a5uQMwRMHcs"}, true},
		{"https://youtube.com/playlist?list=RDa5uQMwRMHcs", PlaylistLink{ListID: "RDa5uQMwRMHcs", VideoID: "a5uQMwRMHcs"}, true},
		{"youtu.be/a5uQMwRMHcs?list=PLabc", PlaylistLink{ListID: "PLabc", VideoID: "a5uQMwRMHcs"}, true},
		{"https://www.youtube.com/watch?v=a5uQMwRMHcs", PlaylistLink{}, false},
		{"https://evil.example/playlist?list=PLabc", PlaylistLink{}, false},
		{"list=PLabc", PlaylistLink{}, false},
	}
	for _, tc := range cases {
		if got, ok := ExtractPlaylist(tc.input); got != tc.want || ok != tc.ok {
			t.Fatalf("ExtractPlaylist(%q) = %+v, %v", tc.input, got, ok)
		}
	}
}
