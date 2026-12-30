package github

import (
	"context"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"ludra/internal/database"
	"ludra/internal/failure"
	"ludra/internal/limit"
)

const (
	requestTimeout = 15 * time.Second
	staleAfter     = 10 * time.Minute
	checkEvery     = 24 * time.Hour
	retryAfter     = time.Hour
	sweepEvery     = 10 * time.Minute
	sweepSize      = 2
)

var ErrUnavailable = failure.New(failure.Unavailable, "github is not available")

type Link struct {
	Login     string
	Developer bool
	BugHunter bool
	Pioneer   bool
	Stargazer bool
}

type Code struct {
	UserCode string
	URL      string
}

type Problem int

const (
	NoProblem Problem = iota
	Expired
	Denied
	AlreadyLinked
	Failed
)

type State struct {
	Available bool
	Link      *Link
	Code      *Code
	Problem   Problem
}

type Service struct {
	client   *Client
	queries  *database.Queries
	attempts *limit.Limiter
	notify   func(userID string, state State)
	base     context.Context
	stop     context.CancelFunc

	mu    sync.Mutex
	flows map[string]*flow
}

func NewService(queries *database.Queries, client *Client) *Service {
	base, stop := context.WithCancel(context.Background())
	return &Service{
		client:   client,
		queries:  queries,
		attempts: limit.New(1, staleAfter),
		notify:   func(string, State) {},
		base:     base,
		stop:     stop,
		flows:    make(map[string]*flow),
	}
}

func (s *Service) Notify(notify func(userID string, state State)) {
	s.notify = notify
}

func (s *Service) State(ctx context.Context, userID string) (State, error) {
	state := State{Available: s.client.clientID != "", Code: s.pendingCode(userID)}

	row, err := s.queries.GetGitHubLink(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return state, nil
	}
	if err != nil {
		return State{}, err
	}
	state.Link = &Link{
		Login:     row.Login,
		Developer: row.Developer,
		BugHunter: row.BugHunter,
		Pioneer:   row.Pioneer,
		Stargazer: row.Stargazer,
	}
	if state.Available && time.Since(row.CheckedAt) > staleAfter && s.attempts.Allow(userID) {
		go s.refresh(s.base, row)
	}
	return state, nil
}

func (s *Service) Disconnect(ctx context.Context, userID string) (State, error) {
	s.mu.Lock()
	s.drop(userID)
	err := s.queries.DeleteGitHubLink(ctx, userID)
	s.mu.Unlock()
	if err != nil {
		return State{}, err
	}
	return s.State(ctx, userID)
}

func (s *Service) Run(ctx context.Context) {
	defer s.stop()

	ticker := time.NewTicker(sweepEvery)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if s.client.clientID != "" {
				s.sweep(ctx)
			}
		}
	}
}

func (s *Service) sweep(ctx context.Context) {
	rows, err := s.queries.ListStaleGitHubLinks(ctx, database.ListStaleGitHubLinksParams{
		CheckedAt: time.Now().Add(-checkEvery),
		Limit:     sweepSize,
	})
	if err != nil {
		if ctx.Err() == nil {
			slog.Error("list github links", "error", err)
		}
		return
	}
	for _, row := range rows {
		if errors.Is(s.refresh(ctx, row), errRateLimited) {
			return
		}
	}
}

func (s *Service) refresh(ctx context.Context, row database.GithubLink) error {
	ctx, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()

	updated, err := s.check(ctx, row)
	if err != nil {
		slog.Warn("github check failed", "error", err)
		postponed := database.PostponeGitHubCheckParams{
			UserID:    row.UserID,
			CheckedAt: time.Now().Add(retryAfter - checkEvery),
		}
		if err := s.queries.PostponeGitHubCheck(ctx, postponed); err != nil {
			slog.Error("postpone github check", "error", err)
		}
		return err
	}

	changed := updated.Login != row.Login || updated.Developer != row.Developer ||
		updated.BugHunter != row.BugHunter || updated.Pioneer != row.Pioneer ||
		updated.Stargazer != row.Stargazer
	saved, err := s.queries.UpdateGitHubLink(ctx, updated)
	if err != nil {
		slog.Error("save github check", "error", err)
		return err
	}
	if saved > 0 && changed {
		s.push(row.UserID, NoProblem)
	}
	return nil
}

func (s *Service) check(ctx context.Context, row database.GithubLink) (database.UpdateGitHubLinkParams, error) {
	result := database.UpdateGitHubLinkParams{UserID: row.UserID, GithubID: row.GithubID}

	current, err := s.client.account(ctx, row.GithubID)
	if err != nil {
		return result, err
	}
	result.Login = current.Login
	found, err := s.client.contributions(ctx, current)
	result.Developer, result.BugHunter = found.developer, found.bugHunter
	result.Pioneer, result.Stargazer = found.pioneer, found.stargazer
	return result, err
}

func (s *Service) push(userID string, problem Problem) {
	ctx, cancel := context.WithTimeout(s.base, requestTimeout)
	defer cancel()

	state, err := s.State(ctx, userID)
	if err != nil {
		slog.Error("load github state", "error", err)
		return
	}
	state.Problem = problem
	s.notify(userID, state)
}
