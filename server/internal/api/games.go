package api

import (
	"errors"
	"net/http"
	"net/netip"
	"time"

	"ludra/internal/games"
	"ludra/internal/limit"
)

func gameImages(catalog *games.Service) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if catalog == nil {
			http.NotFound(w, r)
			return
		}
		data, err := catalog.Image(r.Context(), r.PathValue("id"))
		if errors.Is(err, games.ErrNotFound) {
			http.NotFound(w, r)
			return
		}
		if err != nil {
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
		writeGameImage(w, "image/jpeg", data)
	}
}

func gameArt(catalog *games.Service, proxies []netip.Prefix) http.HandlerFunc {
	limiter := limit.New(240, time.Minute)
	return func(w http.ResponseWriter, r *http.Request) {
		if catalog == nil {
			http.NotFound(w, r)
			return
		}
		if !limiter.Allow(clientIP(r, proxies)) {
			http.Error(w, "too many requests", http.StatusTooManyRequests)
			return
		}
		data, mime, err := catalog.Preview(r.Context(), r.PathValue("id"), r.PathValue("art"))
		if err != nil {
			http.NotFound(w, r)
			return
		}
		writeGameImage(w, mime, data)
	}
}

func writeGameImage(w http.ResponseWriter, mime string, data []byte) {
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Cache-Control", "public, max-age=604800")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	w.Write(data)
}
