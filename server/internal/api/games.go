package api

import (
	"errors"
	"net/http"
	"net/netip"
	"strconv"
	"time"

	"ludra/internal/games"
	"ludra/internal/limit"
)

func gameCovers(catalog *games.Service, proxies []netip.Prefix) http.HandlerFunc {
	limiter := limit.New(180, time.Minute)
	return func(w http.ResponseWriter, r *http.Request) {
		if catalog == nil {
			http.NotFound(w, r)
			return
		}
		if !limiter.Allow(clientIP(r, proxies)) {
			http.Error(w, "too many requests", http.StatusTooManyRequests)
			return
		}
		data, mime, err := catalog.Cover(r.Context(), r.PathValue("id"))
		if errors.Is(err, games.ErrCoverNotFound) {
			http.NotFound(w, r)
			return
		}
		if err != nil {
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", mime)
		w.Header().Set("Cache-Control", "public, max-age=604800")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Write(data)
	}
}

func gameMedia(catalog *games.Service, proxies []netip.Prefix) http.HandlerFunc {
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
		index, err := strconv.Atoi(r.PathValue("index"))
		if err != nil || index < 0 {
			http.NotFound(w, r)
			return
		}
		data, mime, err := catalog.Media(r.Context(), r.PathValue("id"), r.PathValue("kind"), index)
		if errors.Is(err, games.ErrMediaNotFound) {
			http.NotFound(w, r)
			return
		}
		if err != nil {
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", mime)
		w.Header().Set("Cache-Control", "public, max-age=604800")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Write(data)
	}
}
