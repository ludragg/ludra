package api

import (
	"fmt"
	"html"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"time"

	"ludra/internal/limit"
	"ludra/internal/steam"
)

func steamCallback(links *steam.Service, proxies []netip.Prefix) http.HandlerFunc {
	limiter := limit.New(30, 10*time.Minute)
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")

		if !limiter.Allow(clientIP(r, proxies)) {
			writeSteamPage(w, http.StatusTooManyRequests, "Too many attempts", "Wait a moment and try again from Ludra.")
			return
		}

		if links == nil {
			writeSteamPage(w, http.StatusServiceUnavailable, "Steam unavailable", "Steam connection is not enabled on this server.")
			return
		}

		outcome := links.CompleteCallback(r.Context(), r.URL.Query())
		switch outcome {
		case steam.CallbackLinked:
			writeSteamPage(w, http.StatusOK, "Steam connected", "Your Steam account is now linked to Ludra. You can close this tab and return to the app.")
		case steam.CallbackDenied:
			writeSteamPage(w, http.StatusOK, "Sign-in cancelled", "Steam sign-in was cancelled. You can close this tab and return to Ludra.")
		case steam.CallbackExpired:
			writeSteamPage(w, http.StatusBadRequest, "Sign-in expired", "This Steam sign-in session has expired or was already used. Start again from Ludra.")
		case steam.CallbackAlreadyLinked:
			writeSteamPage(w, http.StatusConflict, "Account already linked", "This Steam account is already connected to another Ludra user.")
		case steam.CallbackInvalid:
			writeSteamPage(w, http.StatusBadRequest, "Invalid sign-in", "Steam sign-in could not be verified. Start again from Ludra.")
		case steam.CallbackUnavailable:
			writeSteamPage(w, http.StatusServiceUnavailable, "Steam unavailable", "Steam connection is not enabled on this server.")
		default:
			writeSteamPage(w, http.StatusBadGateway, "Sign-in failed", "Could not finish connecting Steam right now. Try again from Ludra.")
		}
	}
}

func writeSteamPage(w http.ResponseWriter, status int, title, body string) {
	w.WriteHeader(status)
	fmt.Fprintf(w, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>%s — Ludra</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d0d0d;color:#f0f1f7;font-family:system-ui,-apple-system,sans-serif;padding:24px;box-sizing:border-box}main{width:100%%;max-width:400px;border:1px solid rgba(255,255,255,.08);border-radius:12px;background:#121212;padding:24px}h1{margin:0 0 8px;font-size:18px;font-weight:600}p{margin:0;font-size:14px;line-height:1.5;color:#8e919b}</style></head><body><main><h1>%s</h1><p>%s</p></main></body></html>`,
		html.EscapeString(title),
		html.EscapeString(title),
		html.EscapeString(body),
	)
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
