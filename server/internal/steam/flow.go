package steam

import (
	"context"
	"net/url"
	"time"
)

type pendingFlow struct {
	token     string
	userID    string
	authURL   string
	returnTo  string
	expiresAt time.Time
	timer     *time.Timer
}

func (s *Service) Connect(ctx context.Context, userID string) (State, error) {
	if !s.client.Available() {
		return State{}, ErrUnavailable
	}
	state, err := s.State(ctx, userID)
	if err != nil || state.Link != nil || state.Pending != nil {
		return state, err
	}

	token, err := randomToken()
	if err != nil {
		return State{}, err
	}
	loginURL, returnTo := s.client.authURL(token)
	now := s.now()
	flow := &pendingFlow{
		token:     token,
		userID:    userID,
		authURL:   loginURL,
		returnTo:  returnTo,
		expiresAt: now.Add(stateTTL),
	}

	s.mu.Lock()
	if existing := s.byUser[userID]; existing != nil {
		s.mu.Unlock()
		return s.State(ctx, userID)
	}
	flow.timer = time.AfterFunc(stateTTL, func() {
		s.expire(userID, token)
	})
	s.byUser[userID] = flow
	s.byToken[token] = flow
	s.mu.Unlock()

	return s.State(ctx, userID)
}

func (s *Service) Cancel(ctx context.Context, userID string) (State, error) {
	s.mu.Lock()
	s.dropUserLocked(userID)
	s.mu.Unlock()
	return s.State(ctx, userID)
}

func (s *Service) pendingOf(userID string) *Pending {
	s.mu.Lock()
	defer s.mu.Unlock()

	flow := s.byUser[userID]
	if flow == nil {
		return nil
	}
	if !s.now().Before(flow.expiresAt) {
		s.dropUserLocked(userID)
		return nil
	}
	return &Pending{AuthURL: flow.authURL}
}

func (s *Service) dropUserLocked(userID string) {
	flow := s.byUser[userID]
	if flow == nil {
		return
	}
	if flow.timer != nil {
		flow.timer.Stop()
	}
	delete(s.byUser, userID)
	delete(s.byToken, flow.token)
}

func (s *Service) consumeToken(token string) (*pendingFlow, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	flow := s.byToken[token]
	if flow == nil {
		return nil, false
	}
	if flow.timer != nil {
		flow.timer.Stop()
	}
	delete(s.byToken, token)
	if s.byUser[flow.userID] == flow {
		delete(s.byUser, flow.userID)
	}
	if !s.now().Before(flow.expiresAt) {
		return nil, false
	}
	return flow, true
}

func (s *Service) expire(userID, token string) {
	s.mu.Lock()
	flow := s.byUser[userID]
	if flow == nil || flow.token != token {
		s.mu.Unlock()
		return
	}
	s.dropUserLocked(userID)
	s.mu.Unlock()

	s.pushProblem(userID, Expired)
}

func (s *Service) nonceSeen(nonce string, now time.Time) bool {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.pruneNoncesLocked(now)
	_, exists := s.nonces[nonce]
	return exists
}

func (s *Service) claimNonce(nonce string, now time.Time) bool {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.pruneNoncesLocked(now)
	if _, exists := s.nonces[nonce]; exists {
		return false
	}
	s.nonces[nonce] = now.Add(nonceRetention)
	return true
}

func (s *Service) pruneNoncesLocked(now time.Time) {
	for nonce, expiry := range s.nonces {
		if !now.Before(expiry) {
			delete(s.nonces, nonce)
		}
	}
}

func (s *Service) verifyOpenID(ctx context.Context, query url.Values, expectedReturnTo string) (string, error) {
	if query.Get("openid.ns") != openIDNamespace {
		return "", errInvalidOpenID
	}
	if query.Get("openid.mode") != "id_res" {
		return "", errInvalidOpenID
	}
	if query.Get("openid.op_endpoint") != s.client.openIDURL {
		return "", errInvalidOpenID
	}
	if query.Get("openid.return_to") != expectedReturnTo {
		return "", errInvalidOpenID
	}
	steamID, ok := parseClaimedSteamID(query.Get("openid.claimed_id"), query.Get("openid.identity"))
	if !ok {
		return "", errInvalidOpenID
	}
	if query.Get("openid.sig") == "" || query.Get("openid.assoc_handle") == "" {
		return "", errInvalidOpenID
	}
	if !validateSignedFields(query.Get("openid.signed")) {
		return "", errInvalidOpenID
	}
	nonce := query.Get("openid.response_nonce")
	now := s.now()
	if !validateNonceFormat(nonce, now) {
		return "", errInvalidOpenID
	}
	if s.nonceSeen(nonce, now) {
		return "", errReplayedNonce
	}

	valid, err := s.client.checkAuthentication(ctx, query)
	if err != nil {
		return "", err
	}
	if !valid {
		return "", errInvalidOpenID
	}
	if !s.claimNonce(nonce, s.now()) {
		return "", errReplayedNonce
	}
	return steamID, nil
}
