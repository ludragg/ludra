package music

import (
	"context"
	"errors"
	"net/http"
	"testing"

	"ludra/internal/unfurl"
)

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
