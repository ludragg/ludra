package github

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgconn"

	"ludra/internal/database"
)

const uniqueViolation = "23505"

var (
	slowDownStep = 5 * time.Second
	intervalUnit = time.Second
)

type flow struct {
	code   Code
	device string
	every  time.Duration
	cancel context.CancelFunc
}

func (s *Service) Connect(ctx context.Context, userID string) (State, error) {
	if s.client.clientID == "" {
		return State{}, ErrUnavailable
	}
	if s.pendingCode(userID) != nil {
		return s.State(ctx, userID)
	}

	device, err := s.client.requestCode(ctx)
	if err != nil {
		slog.Warn("github device code failed", "error", err)
		return State{}, ErrUnavailable
	}

	flowCtx, cancel := context.WithTimeout(s.base, time.Duration(device.ExpiresIn)*time.Second)
	started := &flow{
		code:   Code{UserCode: device.UserCode, URL: device.VerificationURI},
		device: device.DeviceCode,
		every:  time.Duration(max(device.Interval, 5)) * intervalUnit,
		cancel: cancel,
	}

	s.mu.Lock()
	if s.flows[userID] == nil {
		s.flows[userID] = started
		go s.wait(flowCtx, userID, started)
	} else {
		cancel()
	}
	s.mu.Unlock()

	return s.State(ctx, userID)
}

func (s *Service) Cancel(ctx context.Context, userID string) (State, error) {
	s.mu.Lock()
	s.drop(userID)
	s.mu.Unlock()
	return s.State(ctx, userID)
}

func (s *Service) pendingCode(userID string) *Code {
	s.mu.Lock()
	defer s.mu.Unlock()

	pending := s.flows[userID]
	if pending == nil {
		return nil
	}
	code := pending.code
	return &code
}

func (s *Service) drop(userID string) {
	if pending := s.flows[userID]; pending != nil {
		pending.cancel()
		delete(s.flows, userID)
	}
}

func (s *Service) wait(ctx context.Context, userID string, pending *flow) {
	defer pending.cancel()

	every := pending.every
	for {
		select {
		case <-ctx.Done():
			if errors.Is(ctx.Err(), context.DeadlineExceeded) {
				s.finish(userID, pending, Expired)
			}
			return
		case <-time.After(every):
		}

		result, err := s.client.requestGrant(ctx, pending.device)
		if err != nil {
			continue
		}
		switch {
		case result.AccessToken != "":
			s.link(ctx, userID, pending, result.AccessToken)
			return
		case result.Error == "authorization_pending":
		case result.Error == "slow_down":
			every = max(every+slowDownStep, time.Duration(result.Interval)*intervalUnit)
		case result.Error == "expired_token":
			s.finish(userID, pending, Expired)
			return
		case result.Error == "access_denied":
			s.finish(userID, pending, Denied)
			return
		default:
			slog.Warn("github authorization failed", "error", result.Error)
			s.finish(userID, pending, Failed)
			return
		}
	}
}

func (s *Service) link(ctx context.Context, userID string, pending *flow, token string) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), requestTimeout)
	defer cancel()

	owner, err := s.client.authorizedAccount(ctx, token)
	if err != nil {
		slog.Warn("github account lookup failed", "error", err)
		s.finish(userID, pending, Failed)
		return
	}

	row := database.SaveGitHubLinkParams{UserID: userID, GithubID: owner.ID, Login: owner.Login, CheckedAt: time.Now()}
	found, err := s.client.contributions(ctx, owner)
	row.Developer, row.BugHunter = found.developer, found.bugHunter
	row.Pioneer, row.Stargazer = found.pioneer, found.stargazer
	if err != nil {
		slog.Warn("github check failed", "error", err)
		row.CheckedAt = time.Unix(0, 0)
	}

	s.mu.Lock()
	if s.flows[userID] != pending {
		s.mu.Unlock()
		return
	}
	err = s.queries.SaveGitHubLink(ctx, row)
	delete(s.flows, userID)
	s.mu.Unlock()

	var constraint *pgconn.PgError
	switch {
	case errors.As(err, &constraint) && constraint.Code == uniqueViolation:
		s.push(userID, AlreadyLinked)
	case err != nil:
		slog.Error("save github link", "error", err)
		s.push(userID, Failed)
	default:
		s.push(userID, NoProblem)
	}
}

func (s *Service) finish(userID string, pending *flow, problem Problem) {
	s.mu.Lock()
	current := s.flows[userID] == pending
	if current {
		delete(s.flows, userID)
	}
	s.mu.Unlock()

	if current {
		s.push(userID, problem)
	}
}
