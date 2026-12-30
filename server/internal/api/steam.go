package api

import (
	"net"
	"net/http"
	"net/netip"
	"strings"
	"time"

	"ludra/internal/limit"
	"ludra/internal/steam"
)

const (
	steamHome    = "https://steamcommunity.com/"
	steamProfile = "https://steamcommunity.com/my"
)

func steamCallback(links *steam.Service, proxies []netip.Prefix) http.HandlerFunc {
	limiter := limit.New(30, 10*time.Minute)
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")

		target := steamHome
		if links != nil {
			if !limiter.Allow(clientIP(r, proxies)) {
				links.RefuseCallback(r.URL.Query())
			} else if links.CompleteCallback(r.Context(), r.URL.Query()) == steam.CallbackLinked {
				target = steamProfile
			}
		}
		w.Header().Set("Location", target)
		w.WriteHeader(http.StatusSeeOther)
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
