package steam

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"math"
	"net/url"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"ludra/internal/database"
	"ludra/internal/failure"
)

const (
	uniqueViolation     = "23505"
	foreignKeyViolation = "23503"
	requestTimeout      = 10 * time.Second
	cacheTTL            = 15 * time.Minute
	failedRetryTTL      = 5 * time.Minute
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

type StatsStatus string

const (
	StatusLoading     StatsStatus = "loading"
	StatusOK          StatsStatus = "ok"
	StatusPrivate     StatsStatus = "private"
	StatusNoGame      StatsStatus = "no_game"
	StatusNoStats     StatsStatus = "no_stats"
	StatusUnavailable StatsStatus = "unavailable"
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
	StatsStatus StatsStatus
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

type WeaponStat struct {
	ID              string   `json:"id"`
	Name            string   `json:"name"`
	Kills           uint64   `json:"kills"`
	AccuracyPercent *float64 `json:"accuracy_percent,omitempty"`
}

type MapStat struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	Rounds     uint64  `json:"rounds"`
	Wins       uint64  `json:"wins"`
	WinPercent float64 `json:"win_percent"`
}

type Stats struct {
	Status          StatsStatus
	KD              *float64
	HeadshotPercent *float64
	Matches         *uint64
	WinPercent      *float64
	Hours           *float64
	Kills           *uint64
	Deaths          *uint64
	Headshots       *uint64
	MatchesWon      *uint64
	MatchesLost     *uint64
	Damage          *uint64
	Rounds          *uint64
	RoundsWon       *uint64
	ADR             *float64
	AccuracyPercent *float64
	MVPs            *uint64
	Weapons         []WeaponStat
	Maps            []MapStat
	UpdatedAt       *time.Time
	Stale           bool
}

type Profile struct {
	PersonaName string
	ProfileURL  string
	CS2         Stats
}

type Store interface {
	GetSteamLinkWithStats(ctx context.Context, userID string) (database.GetSteamLinkWithStatsRow, error)
	SaveSteamLink(ctx context.Context, arg database.SaveSteamLinkParams) error
	UpdateSteamLinkProfile(ctx context.Context, arg database.UpdateSteamLinkProfileParams) (int64, error)
	DeleteSteamLink(ctx context.Context, userID string) error
	SaveSteamCS2Stats(ctx context.Context, arg database.SaveSteamCS2StatsParams) error
	MarkSteamCS2StatsFailed(ctx context.Context, arg database.MarkSteamCS2StatsFailedParams) error
}

type Service struct {
	client *Client
	store  Store
	notify func(userID string, state State)
	now    func() time.Time
	base   context.Context
	stop   context.CancelFunc

	mu         sync.Mutex
	byUser     map[string]*pendingFlow
	byToken    map[string]*pendingFlow
	nonces     map[string]time.Time
	refreshing map[string]chan struct{}
}

func NewService(store Store, client *Client) *Service {
	base, stop := context.WithCancel(context.Background())
	return &Service{
		client:     client,
		store:      store,
		notify:     func(string, State) {},
		now:        time.Now,
		base:       base,
		stop:       stop,
		byUser:     make(map[string]*pendingFlow),
		byToken:    make(map[string]*pendingFlow),
		nonces:     make(map[string]time.Time),
		refreshing: make(map[string]chan struct{}),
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

	row, err := s.store.GetSteamLinkWithStats(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return state, nil
	}
	if err != nil {
		return State{}, err
	}
	stats := buildStats(row)
	state.Link = &Link{
		PersonaName: fallbackPersona(row.PersonaName, row.SteamID),
		ProfileURL:  s.client.safeProfileURL(row.ProfileUrl, row.SteamID),
		StatsStatus: stats.Status,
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

	s.refreshStats(verifyCtx, flow.userID, steamID, summary, summaryErr == nil)
	s.pushState(verifyCtx, flow.userID, NoProblem)
	return CallbackLinked
}

func (s *Service) Profile(ctx context.Context, userID string) (*Profile, error) {
	row, err := s.store.GetSteamLinkWithStats(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	if s.client.Available() && s.needsRefresh(row) {
		s.syncRefresh(ctx, row)
		updated, err := s.store.GetSteamLinkWithStats(ctx, userID)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		if err == nil {
			row = updated
		}
	}

	return &Profile{
		PersonaName: fallbackPersona(row.PersonaName, row.SteamID),
		ProfileURL:  s.client.safeProfileURL(row.ProfileUrl, row.SteamID),
		CS2:         buildStats(row),
	}, nil
}

func (s *Service) needsRefresh(row database.GetSteamLinkWithStatsRow) bool {
	if row.StatsCheckedAt == nil || row.StatsStatus == nil {
		return true
	}
	ttl := cacheTTL
	if (row.StatsFailed != nil && *row.StatsFailed) || *row.StatsStatus == string(StatusUnavailable) {
		ttl = failedRetryTTL
	}
	return s.now().Sub(*row.StatsCheckedAt) >= ttl
}

func (s *Service) syncRefresh(ctx context.Context, row database.GetSteamLinkWithStatsRow) {
	s.mu.Lock()
	if wait, busy := s.refreshing[row.UserID]; busy {
		s.mu.Unlock()
		select {
		case <-wait:
		case <-ctx.Done():
		}
		return
	}
	done := make(chan struct{})
	s.refreshing[row.UserID] = done
	s.mu.Unlock()

	defer func() {
		s.mu.Lock()
		delete(s.refreshing, row.UserID)
		close(done)
		s.mu.Unlock()
	}()

	refreshCtx, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()

	s.refreshStats(refreshCtx, row.UserID, row.SteamID, playerSummary{}, false)
}

func (s *Service) refreshStats(
	ctx context.Context,
	userID string,
	steamID string,
	summary playerSummary,
	hasSummary bool,
) {
	now := s.now()
	if !hasSummary {
		fetched, err := s.client.playerSummary(ctx, steamID)
		if err != nil {
			s.recordStatsFailure(ctx, userID, now)
			return
		}
		summary = fetched
		if _, err := s.store.UpdateSteamLinkProfile(ctx, database.UpdateSteamLinkProfileParams{
			UserID:      userID,
			SteamID:     steamID,
			PersonaName: summary.PersonaName,
			ProfileUrl:  summary.ProfileURL,
		}); err != nil {
			slog.Warn("update steam profile", "error", err)
		}
	}

	if !summary.Public {
		s.saveStatsStatus(ctx, userID, StatusPrivate, rawCS2Stats{}, now)
		return
	}

	raw, statsErr := s.client.cs2UserStats(ctx, steamID)
	owned, ownedErr := s.client.ownedCS2(ctx, steamID)

	if statsErr == nil {
		if raw.PlaytimeSeconds == nil && ownedErr == nil && owned.PlaytimeSeconds != nil {
			raw.PlaytimeSeconds = owned.PlaytimeSeconds
		}
		if hasAnyMetric(raw) {
			s.saveStatsStatus(ctx, userID, StatusOK, raw, now)
			return
		}
		if ownedErr == nil && owned.Owned {
			s.saveStatsStatus(ctx, userID, StatusNoStats, rawCS2Stats{}, now)
			return
		}
		s.saveStatsStatus(ctx, userID, StatusNoGame, rawCS2Stats{}, now)
		return
	}

	switch {
	case errors.Is(statsErr, errPrivateProfile):
		if ownedErr == nil && owned.Visible && owned.Owned {
			if owned.PlaytimeSeconds != nil {
				s.saveStatsStatus(ctx, userID, StatusOK, rawCS2Stats{PlaytimeSeconds: owned.PlaytimeSeconds}, now)
				return
			}
			s.saveStatsStatus(ctx, userID, StatusNoStats, rawCS2Stats{}, now)
			return
		}
		s.saveStatsStatus(ctx, userID, StatusPrivate, rawCS2Stats{}, now)
	case errors.Is(statsErr, errNoStats):
		if ownedErr == nil && owned.Owned {
			if owned.PlaytimeSeconds != nil {
				s.saveStatsStatus(ctx, userID, StatusOK, rawCS2Stats{PlaytimeSeconds: owned.PlaytimeSeconds}, now)
				return
			}
			s.saveStatsStatus(ctx, userID, StatusNoStats, rawCS2Stats{}, now)
			return
		}
		if ownedErr == nil && !owned.Visible {
			s.saveStatsStatus(ctx, userID, StatusPrivate, rawCS2Stats{}, now)
			return
		}
		s.saveStatsStatus(ctx, userID, StatusNoGame, rawCS2Stats{}, now)
	case errors.Is(statsErr, errNoGame):
		if ownedErr == nil && owned.Owned {
			if owned.PlaytimeSeconds != nil {
				s.saveStatsStatus(ctx, userID, StatusOK, rawCS2Stats{PlaytimeSeconds: owned.PlaytimeSeconds}, now)
				return
			}
			s.saveStatsStatus(ctx, userID, StatusNoStats, rawCS2Stats{}, now)
			return
		}
		s.saveStatsStatus(ctx, userID, StatusNoGame, rawCS2Stats{}, now)
	default:
		s.recordStatsFailure(ctx, userID, now)
	}
}

func (s *Service) saveStatsStatus(ctx context.Context, userID string, status StatsStatus, raw rawCS2Stats, now time.Time) {
	params := database.SaveSteamCS2StatsParams{
		UserID:    userID,
		Status:    string(status),
		Weapons:   []byte("[]"),
		Maps:      []byte("[]"),
		CheckedAt: now,
	}
	if status == StatusOK {
		updated := now
		params.Kills = raw.Kills
		params.Deaths = raw.Deaths
		params.Headshots = raw.Headshots
		params.MatchesPlayed = raw.MatchesPlayed
		params.MatchesWon = raw.MatchesWon
		params.PlaytimeSeconds = raw.PlaytimeSeconds
		params.Damage = raw.Damage
		params.RoundsPlayed = raw.RoundsPlayed
		params.RoundsWon = raw.RoundsWon
		params.ShotsFired = raw.ShotsFired
		params.ShotsHit = raw.ShotsHit
		params.Mvps = raw.MVPs
		if len(raw.Weapons) > 0 {
			if encoded, err := json.Marshal(raw.Weapons); err == nil {
				params.Weapons = encoded
			}
		}
		if len(raw.Maps) > 0 {
			if encoded, err := json.Marshal(raw.Maps); err == nil {
				params.Maps = encoded
			}
		}
		params.StatsUpdatedAt = &updated
	}
	if err := s.store.SaveSteamCS2Stats(ctx, params); err != nil && !isForeignKeyError(err) {
		slog.Warn("save steam cs2 stats", "error", err)
	}
}

func (s *Service) recordStatsFailure(ctx context.Context, userID string, now time.Time) {
	if err := s.store.MarkSteamCS2StatsFailed(ctx, database.MarkSteamCS2StatsFailedParams{
		UserID:    userID,
		CheckedAt: now,
	}); err != nil && !isForeignKeyError(err) {
		slog.Warn("mark steam cs2 stats failed", "error", err)
	}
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

func buildStats(row database.GetSteamLinkWithStatsRow) Stats {
	if row.StatsStatus == nil {
		return Stats{Status: StatusLoading}
	}

	stale := row.StatsFailed != nil && *row.StatsFailed
	status := StatsStatus(*row.StatsStatus)
	if status != StatusOK {
		return Stats{
			Status:    status,
			UpdatedAt: row.StatsUpdatedAt,
			Stale:     stale,
		}
	}

	stats := Stats{
		Status:    StatusOK,
		UpdatedAt: row.StatsUpdatedAt,
		Stale:     stale,
	}

	if row.Kills != nil && *row.Kills >= 0 {
		kills := uint64(*row.Kills)
		stats.Kills = &kills
	}
	if row.Deaths != nil && *row.Deaths >= 0 {
		deaths := uint64(*row.Deaths)
		stats.Deaths = &deaths
	}
	if row.Headshots != nil && *row.Headshots >= 0 {
		hs := uint64(*row.Headshots)
		stats.Headshots = &hs
	}
	if row.Kills != nil && row.Deaths != nil && *row.Deaths > 0 {
		kd := roundTo(float64(*row.Kills)/float64(*row.Deaths), 2)
		stats.KD = &kd
	}
	if row.Headshots != nil && row.Kills != nil && *row.Kills > 0 && *row.Headshots <= *row.Kills {
		hs := roundTo(float64(*row.Headshots)*100/float64(*row.Kills), 1)
		stats.HeadshotPercent = &hs
	}
	if row.MatchesPlayed != nil && *row.MatchesPlayed > 0 {
		matches := uint64(*row.MatchesPlayed)
		stats.Matches = &matches
		if row.MatchesWon != nil && *row.MatchesWon >= 0 && *row.MatchesWon <= *row.MatchesPlayed {
			won := uint64(*row.MatchesWon)
			lost := uint64(*row.MatchesPlayed - *row.MatchesWon)
			win := roundTo(float64(*row.MatchesWon)*100/float64(*row.MatchesPlayed), 1)
			stats.MatchesWon = &won
			stats.MatchesLost = &lost
			stats.WinPercent = &win
		}
	}
	if row.PlaytimeSeconds != nil && *row.PlaytimeSeconds > 0 {
		hours := roundTo(float64(*row.PlaytimeSeconds)/3600, 1)
		stats.Hours = &hours
	}
	if row.Damage != nil && *row.Damage > 0 {
		damage := uint64(*row.Damage)
		stats.Damage = &damage
	}
	if row.RoundsPlayed != nil && *row.RoundsPlayed > 0 {
		rounds := uint64(*row.RoundsPlayed)
		stats.Rounds = &rounds
		if row.RoundsWon != nil && *row.RoundsWon >= 0 && *row.RoundsWon <= *row.RoundsPlayed {
			roundsWon := uint64(*row.RoundsWon)
			stats.RoundsWon = &roundsWon
		}
		if row.Damage != nil && *row.Damage > 0 {
			adr := roundTo(float64(*row.Damage)/float64(*row.RoundsPlayed), 1)
			stats.ADR = &adr
		}
	}
	if row.ShotsFired != nil && *row.ShotsFired > 0 && row.ShotsHit != nil && *row.ShotsHit >= 0 && *row.ShotsHit <= *row.ShotsFired {
		acc := roundTo(float64(*row.ShotsHit)*100/float64(*row.ShotsFired), 1)
		stats.AccuracyPercent = &acc
	}
	if row.Mvps != nil && *row.Mvps > 0 {
		mvps := uint64(*row.Mvps)
		stats.MVPs = &mvps
	}
	if len(row.Weapons) > 0 {
		var weapons []WeaponStat
		if err := json.Unmarshal(row.Weapons, &weapons); err == nil {
			stats.Weapons = weapons
		}
	}
	if len(row.Maps) > 0 {
		var maps []MapStat
		if err := json.Unmarshal(row.Maps, &maps); err == nil {
			stats.Maps = maps
		}
	}

	if stats.KD == nil && stats.HeadshotPercent == nil && stats.Matches == nil && stats.WinPercent == nil && stats.Hours == nil && stats.ADR == nil {
		stats.Status = StatusNoStats
	}
	return stats
}

func hasAnyMetric(raw rawCS2Stats) bool {
	if raw.Kills != nil && raw.Deaths != nil && *raw.Deaths > 0 {
		return true
	}
	if raw.Headshots != nil && raw.Kills != nil && *raw.Kills > 0 && *raw.Headshots <= *raw.Kills {
		return true
	}
	if raw.MatchesPlayed != nil && *raw.MatchesPlayed > 0 {
		return true
	}
	if raw.PlaytimeSeconds != nil && *raw.PlaytimeSeconds > 0 {
		return true
	}
	return false
}

func roundTo(value float64, decimals int) float64 {
	factor := math.Pow(10, float64(decimals))
	return math.Round(value*factor) / factor
}

func fallbackPersona(name, steamID string) string {
	if name != "" {
		return name
	}
	return steamID
}

func isForeignKeyError(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == foreignKeyViolation
}
