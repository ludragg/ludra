package main

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5"

	"ludra/internal/account"
	"ludra/internal/api"
	"ludra/internal/chat"
	"ludra/internal/config"
	"ludra/internal/database"
	"ludra/internal/friends"
	"ludra/internal/games"
	"ludra/internal/gifs"
	"ludra/internal/github"
	"ludra/internal/history"
	"ludra/internal/mail"
	"ludra/internal/music"
	"ludra/internal/realtime"
	"ludra/internal/steam"
	"ludra/internal/unfurl"
	"ludra/internal/updates"
	"ludra/internal/voice"
)

const handoffLifetime = 5 * time.Minute

func main() {
	if err := run(); err != nil {
		slog.Error("server stopped", "error", err)
		os.Exit(1)
	}
}

func run() error {
	cfg := config.Load()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := database.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	accounts, err := account.NewService(database.New(pool), mail.New(cfg.Mail))
	if err != nil {
		return err
	}
	relay, err := voice.NewRelay(cfg.Turn)
	if err != nil {
		return err
	}
	defer relay.Close()
	slog.Info("voice relay listening", "url", relay.URL())

	chats := chat.NewService(pool)
	ongoing, err := chats.OngoingCalls(ctx)
	if err != nil {
		return err
	}
	calls := handedCalls(ctx, database.New(pool))

	fetcher := unfurl.New()
	links := github.NewService(database.New(pool), github.NewClient(cfg.GitHubID, cfg.GitHubRepo))
	steamClient := steam.NewClient(cfg.SteamKey, cfg.PublicURL)
	steamLinks := steam.NewService(database.New(pool), steamClient)
	defer steamLinks.Close()
	gameCatalog := games.NewService(pool, steamClient, cfg.SteamGridKey)
	tracks := music.New(cfg.YouTubeKey, fetcher)
	tracks.UseTwitch(cfg.TwitchID, cfg.TwitchKey)
	gateway := realtime.NewGateway(
		chats, friends.NewService(pool), accounts, relay, fetcher, gifs.New(cfg.KlipyKey, fetcher), tracks, history.NewService(pool), links,
		steamLinks, gameCatalog,
		cfg.Origins, cfg.Proxies,
	)
	if err := gateway.Recover(ongoing, calls); err != nil {
		slog.Error("recover calls", "error", err)
	}
	go links.Run(ctx)
	go gateway.WatchStreams(ctx)
	feed := updates.NewFeed(cfg.UpdatesRepo)
	go feed.Run(ctx, gateway.AnnounceUpdate)
	go cleanup(ctx, accounts, chats)

	if cfg.Mail.Host == "" {
		slog.Warn("SMTP is not configured, verification codes will be written to this log")
	}

	sessions, endSessions := context.WithCancel(context.Background())
	defer endSessions()

	server := &http.Server{
		Addr:              cfg.Addr,
		Handler:           api.NewHandler(pool, accounts, chats, feed, steamLinks, gameCatalog, cfg.Proxies, gateway),
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       time.Minute,
		MaxHeaderBytes:    16 << 10,
		BaseContext:       func(net.Listener) context.Context { return sessions },
	}

	errs := make(chan error, 1)
	go func() {
		slog.Info("server listening", "addr", cfg.Addr)
		errs <- server.ListenAndServe()
	}()

	select {
	case err := <-errs:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
	}

	handOver(gateway, database.New(pool), endSessions)

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	err = server.Shutdown(shutdownCtx)

	closeCtx, closeCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer closeCancel()
	gateway.Close(closeCtx)
	return err
}

func handedCalls(ctx context.Context, queries *database.Queries) []byte {
	saved, err := queries.TakeCallHandoff(ctx)
	if err != nil {
		if !errors.Is(err, pgx.ErrNoRows) {
			slog.Error("load calls", "error", err)
		}
		return nil
	}
	if time.Since(saved.SavedAt) > handoffLifetime {
		return nil
	}
	return saved.Data
}

func handOver(gateway *realtime.Gateway, queries *database.Queries, endSessions func()) {
	calls, err := gateway.Suspend()
	endSessions()
	if err == nil && calls != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		err = queries.SaveCallHandoff(ctx, calls)
	}
	if err != nil {
		slog.Error("save calls", "error", err)
	}
}

func cleanup(ctx context.Context, accounts *account.Service, chats *chat.Service) {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()

	for {
		if err := accounts.Cleanup(ctx); err != nil && ctx.Err() == nil {
			slog.Error("cleanup failed", "error", err)
		}
		if _, err := chats.ExpireFiles(ctx); err != nil && ctx.Err() == nil {
			slog.Error("expire files failed", "error", err)
		}

		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
