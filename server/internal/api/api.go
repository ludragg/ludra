package api

import (
	"context"
	"net/http"
	"net/netip"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"ludra/internal/account"
	"ludra/internal/chat"
	"ludra/internal/games"
	"ludra/internal/steam"
	"ludra/internal/updates"
)

func NewHandler(
	pool *pgxpool.Pool,
	accounts *account.Service,
	chats *chat.Service,
	feed *updates.Feed,
	steamLinks *steam.Service,
	gameCatalog *games.Service,
	proxies []netip.Prefix,
	realtime http.Handler,
) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", health(pool))
	mux.HandleFunc("GET /avatars/{id}", avatars(accounts))
	mux.HandleFunc("GET /animations/{id}", profileImages(accounts, account.PhotoImage))
	mux.HandleFunc("GET /banners/{id}", profileImages(accounts, account.BannerImage))
	mux.HandleFunc("GET /group-avatars/{id}", groupAvatars(chats))
	mux.HandleFunc("GET /game-covers/{id}", gameCovers(gameCatalog, proxies))
	mux.HandleFunc("GET /game-media/{id}/{kind}/{index}", gameMedia(gameCatalog, proxies))
	mux.HandleFunc("GET /update", latestUpdate(feed))
	mux.HandleFunc("GET /changelog", changelog(feed))
	mux.HandleFunc("GET /auth/steam/callback", steamCallback(steamLinks, proxies))
	mux.Handle("GET /ws", realtime)
	return mux
}

func health(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()

		if err := pool.Ping(ctx); err != nil {
			http.Error(w, "database unavailable", http.StatusServiceUnavailable)
			return
		}

		w.Write([]byte("ok"))
	}
}
