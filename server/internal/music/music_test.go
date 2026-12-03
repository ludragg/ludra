package music

import "testing"

func TestExtractVideoID(t *testing.T) {
	cases := []struct {
		input string
		want  string
	}{
		{"a5uQMwRMHcs", "a5uQMwRMHcs"},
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
	if got := parseClockDuration("5:37"); got != 337 {
		t.Fatalf("parseClockDuration(5:37) = %d, want 337", got)
	}
	if got := parseClockDuration("1:02:03"); got != 3723 {
		t.Fatalf("parseClockDuration(1:02:03) = %d, want 3723", got)
	}
}

func TestParsePublicSearchHTML(t *testing.T) {
	html := `<html><script>var ytInitialData = {"contents":{"twoColumnSearchResultsRenderer":{"primaryContents":{"sectionListRenderer":{"contents":[{"itemSectionRenderer":{"contents":[{"videoRenderer":{"videoId":"a5uQMwRMHcs","title":{"runs":[{"text":"Daft Punk - Instant Crush"}]},"ownerText":{"runs":[{"text":"Daft Punk"}]},"lengthText":{"simpleText":"5:37"}}},{"videoRenderer":{"videoId":"liveStream1","title":{"runs":[{"text":"24/7 Live"}]},"ownerText":{"runs":[{"text":"Radio"}]}}}]}}]}}}}};</script></html>`
	got := parsePublicSearchHTML(html)
	if len(got) != 1 {
		t.Fatalf("got %d results, want 1", len(got))
	}
	if got[0].VideoID != "a5uQMwRMHcs" || got[0].Title != "Daft Punk - Instant Crush" || got[0].Author != "Daft Punk" || got[0].DurationSeconds != 337 {
		t.Fatalf("unexpected track: %+v", got[0])
	}
}
