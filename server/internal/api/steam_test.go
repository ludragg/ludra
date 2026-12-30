package api

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"ludra/internal/steam"
)

func TestSteamCallbackNeverShowsAPage(t *testing.T) {
	svc := steam.NewService(nil, steam.NewClient("test-key", "https://ludra.example"))
	defer svc.Close()

	handler := steamCallback(svc, nil)

	req := httptest.NewRequest(http.MethodGet, "/auth/steam/callback?state=expired-token", nil)
	req.RemoteAddr = "198.51.100.10:12345"
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusSeeOther {
		t.Fatalf("status = %d, want 303", rec.Code)
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Fatalf("Cache-Control = %q, want no-store", got)
	}
	if got := rec.Header().Get("Referrer-Policy"); got != "no-referrer" {
		t.Fatalf("Referrer-Policy = %q, want no-referrer", got)
	}

	for range 40 {
		r := httptest.NewRequest(http.MethodGet, "/auth/steam/callback?state=expired-token", nil)
		r.RemoteAddr = "198.51.100.10:12345"
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != http.StatusSeeOther || w.Header().Get("Location") != steamHome || w.Body.Len() != 0 {
			t.Fatalf("status = %d, body = %q", w.Code, w.Body)
		}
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

	if rec.Code != http.StatusSeeOther {
		t.Fatalf("status = %d, want 303", rec.Code)
	}
}
