package steam

import (
	"context"
	"errors"
	"log/slog"
	"net/url"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"ludra/internal/database"
	"ludra/internal/failure"
)

const (
	uniqueViolation = "23505"
	requestTimeout  = 10 * time.Second
)

var ErrUnavailable = failure.New(failure.Unavailable, "steam is not available")

type Problem int

const (
	NoProblem Problem = iota
	Expired
	Denied
	AlreadyLinked
	Failed
)

type CallbackKind int

const (
	CallbackLinked CallbackKind = iota
	CallbackExpired
	CallbackDenied
	CallbackAlreadyLinked
	CallbackInvalid
	CallbackFailed
	CallbackUnavailable
)

type Link struct {
	PersonaName string
	ProfileURL  string
}

type Pending struct {
	AuthURL string
}

type State struct {
	Available bool
	Link      *Link
	Pending   *Pending
	Problem   Problem
}

type Profile struct {
	PersonaName string
	ProfileURL  string
}

type Store interface {
	GetSteamLink(ctx context.Context, userID string) (database.SteamLink, error)
	SaveSteamLink(ctx context.Context, arg database.SaveSteamLinkParams) error
	DeleteSteamLink(ctx context.Context, userID string) error
}

type Service struct {
	client *Client
	store  Store
	notify func(userID string, state State)
	now    func() time.Time
	base   context.Context
	stop   context.CancelFunc

	mu      sync.Mutex
	byUser  map[string]*pendingFlow
	byToken map[string]*pendingFlow
	nonces  map[string]time.Time
}

func NewService(store Store, client *Client) *Service {
	base, stop := context.WithCancel(context.Background())
	return &Service{
		client:  client,
		store:   store,
		notify:  func(string, State) {},
		now:     time.Now,
		base:    base,
		stop:    stop,
		byUser:  make(map[string]*pendingFlow),
		byToken: make(map[string]*pendingFlow),
		nonces:  make(map[string]time.Time),
	}
}

func (s *Service) Notify(notify func(userID string, state State)) {
	s.notify = notify
}

func (s *Service) Close() {
	s.stop()
	s.mu.Lock()
	for userID := range s.byUser {
		s.dropUserLocked(userID)
	}
	s.mu.Unlock()
}

func (s *Service) Available() bool {
	return s.client.Available()
}

func (s *Service) State(ctx context.Context, userID string) (State, error) {
	state := State{
		Available: s.client.Available(),
		Pending:   s.pendingOf(userID),
	}

	link, err := s.Profile(ctx, userID)
	if err != nil {
		return State{}, err
	}
	if link != nil {
		state.Link = &Link{PersonaName: link.PersonaName, ProfileURL: link.ProfileURL}
	}
	return state, nil
}

func (s *Service) Disconnect(ctx context.Context, userID string) (State, error) {
	s.mu.Lock()
	s.dropUserLocked(userID)
	s.mu.Unlock()

	if err := s.store.DeleteSteamLink(ctx, userID); err != nil {
		return State{}, err
	}
	return s.State(ctx, userID)
}

func (s *Service) CompleteCallback(ctx context.Context, query url.Values) CallbackKind {
	if !s.client.Available() {
		return CallbackUnavailable
	}

	states := query["state"]
	if len(states) != 1 || states[0] == "" {
		return CallbackExpired
	}
	flow, ok := s.consumeToken(states[0])
	if !ok {
		return CallbackExpired
	}

	if query.Get("openid.mode") == "cancel" {
		s.pushProblem(flow.userID, Denied)
		return CallbackDenied
	}

	verifyCtx, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()

	steamID, err := s.verifyOpenID(verifyCtx, query, flow.returnTo)
	if err != nil {
		if errors.Is(err, errInvalidOpenID) || errors.Is(err, errReplayedNonce) {
			s.pushProblem(flow.userID, Failed)
			return CallbackInvalid
		}
		slog.Warn("steam openid verification failed", "error", err)
		s.pushProblem(flow.userID, Failed)
		return CallbackFailed
	}

	persona := steamID
	profileURL := s.client.defaultProfileURL(steamID)
	summary, summaryErr := s.client.playerSummary(verifyCtx, steamID)
	if summaryErr == nil {
		persona = summary.PersonaName
		profileURL = summary.ProfileURL
	}

	err = s.store.SaveSteamLink(verifyCtx, database.SaveSteamLinkParams{
		UserID:      flow.userID,
		SteamID:     steamID,
		PersonaName: persona,
		ProfileUrl:  profileURL,
	})
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == uniqueViolation {
			s.pushProblem(flow.userID, AlreadyLinked)
			return CallbackAlreadyLinked
		}
		slog.Error("save steam link", "error", err)
		s.pushProblem(flow.userID, Failed)
		return CallbackFailed
	}

	s.pushState(verifyCtx, flow.userID, NoProblem)
	return CallbackLinked
}

func (s *Service) RefuseCallback(query url.Values) {
	if flow, ok := s.consumeToken(query.Get("state")); ok {
		s.pushProblem(flow.userID, Failed)
	}
}

func (s *Service) Profile(ctx context.Context, userID string) (*Profile, error) {
	row, err := s.store.GetSteamLink(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &Profile{
		PersonaName: fallbackPersona(row.PersonaName, row.SteamID),
		ProfileURL:  s.client.safeProfileURL(row.ProfileUrl, row.SteamID),
	}, nil
}

func (s *Service) pushProblem(userID string, problem Problem) {
	ctx, cancel := context.WithTimeout(s.base, requestTimeout)
	defer cancel()
	s.pushState(ctx, userID, problem)
}

func (s *Service) pushState(ctx context.Context, userID string, problem Problem) {
	state, err := s.State(ctx, userID)
	if err != nil {
		state = State{Available: s.client.Available(), Pending: s.pendingOf(userID)}
	}
	state.Problem = problem
	s.notify(userID, state)
}

func fallbackPersona(name, steamID string) string {
	if name != "" {
		return name
	}
	return steamID
}
