package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"ludra/internal/steam"
)

func TestSteamCallbackHeadersAndRateLimit(t *testing.T) {
	svc := steam.NewService(nil, steam.NewClient("test-key", "https://ludra.example"))
	defer svc.Close()

	handler := steamCallback(svc, nil)

	req := httptest.NewRequest(http.MethodGet, "/auth/steam/callback?state=expired-token", nil)
	req.RemoteAddr = "198.51.100.10:12345"
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", rec.Code)
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Fatalf("Cache-Control = %q, want no-store", got)
	}
	if got := rec.Header().Get("Referrer-Policy"); got != "no-referrer" {
		t.Fatalf("Referrer-Policy = %q, want no-referrer", got)
	}
	if got := rec.Header().Get("X-Frame-Options"); got != "DENY" {
		t.Fatalf("X-Frame-Options = %q, want DENY", got)
	}
	if got := rec.Header().Get("Content-Security-Policy"); !strings.Contains(got, "default-src 'none'") {
		t.Fatalf("CSP = %q", got)
	}

	var limited bool
	for i := 0; i < 40; i++ {
		r := httptest.NewRequest(http.MethodGet, "/auth/steam/callback?state=expired-token", nil)
		r.RemoteAddr = "198.51.100.10:12345"
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code == http.StatusTooManyRequests {
			limited = true
			break
		}
	}
	if !limited {
		t.Fatalf("expected callback route to enforce IP rate limit")
	}
}

func TestSteamCallbackUnavailable(t *testing.T) {
	svc := steam.NewService(nil, steam.NewClient("", ""))
	defer svc.Close()

	handler := steamCallback(svc, nil)
	req := httptest.NewRequest(http.MethodGet, "/auth/steam/callback?state=anything", nil)
	req.RemoteAddr = "198.51.100.20:12345"
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, want 503", rec.Code)
	}
}
