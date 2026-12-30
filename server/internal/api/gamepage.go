package api

import (
	"errors"
	"net"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"time"

	"ludra/internal/gamepage"
	"ludra/internal/limit"
)

func gameMedia(pages *gamepage.Service, proxies []netip.Prefix) http.HandlerFunc {
	limiter := limit.New(240, time.Minute)
	return func(w http.ResponseWriter, r *http.Request) {
		if pages == nil {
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
		data, mime, err := pages.Media(r.Context(), r.PathValue("id"), r.PathValue("kind"), index)
		if errors.Is(err, gamepage.ErrMediaNotFound) {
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

func clientIP(r *http.Request, proxies []netip.Prefix) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	if !trustedProxy(host, proxies) {
		return host
	}

	hops := strings.Split(r.Header.Get("X-Forwarded-For"), ",")
	for i := len(hops) - 1; i >= 0; i-- {
		hop := strings.TrimSpace(hops[i])
		addr, err := netip.ParseAddr(hop)
		if err != nil {
			break
		}
		if !trustedProxy(hop, proxies) {
			return addr.Unmap().String()
		}
	}
	return host
}

func trustedProxy(ip string, proxies []netip.Prefix) bool {
	addr, err := netip.ParseAddr(ip)
	if err != nil {
		return false
	}
	addr = addr.Unmap()
	for _, prefix := range proxies {
		if prefix.Contains(addr) {
			return true
		}
	}
	return false
}
