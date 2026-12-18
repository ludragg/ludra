package steam

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"ludra/internal/database"
)

type memStore struct {
	mu      sync.Mutex
	links   map[string]database.SteamLink
	bySteam map[string]string
	stats   map[string]database.SteamCs2Stat
	reads   int
}

func newMemStore() *memStore {
	return &memStore{
		links:   make(map[string]database.SteamLink),
		bySteam: make(map[string]string),
		stats:   make(map[string]database.SteamCs2Stat),
	}
}

func (m *memStore) GetSteamLinkWithStats(_ context.Context, userID string) (database.GetSteamLinkWithStatsRow, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.reads++
	link, ok := m.links[userID]
	if !ok {
		return database.GetSteamLinkWithStatsRow{}, pgx.ErrNoRows
	}
	row := database.GetSteamLinkWithStatsRow{
		UserID:      link.UserID,
		SteamID:     link.SteamID,
		PersonaName: link.PersonaName,
		ProfileUrl:  link.ProfileUrl,
		LinkedAt:    link.LinkedAt,
	}
	if stat, ok := m.stats[userID]; ok {
		status := stat.Status
		failed := stat.Failed
		checked := stat.CheckedAt
		row.StatsStatus = &status
		row.StatsFailed = &failed
		row.Kills = stat.Kills
		row.Deaths = stat.Deaths
		row.Headshots = stat.Headshots
		row.MatchesPlayed = stat.MatchesPlayed
		row.MatchesWon = stat.MatchesWon
		row.PlaytimeSeconds = stat.PlaytimeSeconds
		row.Damage = stat.Damage
		row.RoundsPlayed = stat.RoundsPlayed
		row.RoundsWon = stat.RoundsWon
		row.ShotsFired = stat.ShotsFired
		row.ShotsHit = stat.ShotsHit
		row.Mvps = stat.Mvps
		row.Weapons = stat.Weapons
		row.Maps = stat.Maps
		row.StatsUpdatedAt = stat.StatsUpdatedAt
		row.StatsCheckedAt = &checked
	}
	return row, nil
}

func (m *memStore) SaveSteamLink(_ context.Context, arg database.SaveSteamLinkParams) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if owner, exists := m.bySteam[arg.SteamID]; exists && owner != arg.UserID {
		return &pgconn.PgError{Code: uniqueViolation}
	}
	if prev, exists := m.links[arg.UserID]; exists {
		delete(m.bySteam, prev.SteamID)
	}
	m.links[arg.UserID] = database.SteamLink{
		UserID:      arg.UserID,
		SteamID:     arg.SteamID,
		PersonaName: arg.PersonaName,
		ProfileUrl:  arg.ProfileUrl,
		LinkedAt:    time.Now(),
	}
	m.bySteam[arg.SteamID] = arg.UserID
	return nil
}

func (m *memStore) UpdateSteamLinkProfile(_ context.Context, arg database.UpdateSteamLinkProfileParams) (int64, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	link, ok := m.links[arg.UserID]
	if !ok || link.SteamID != arg.SteamID {
		return 0, nil
	}
	link.PersonaName = arg.PersonaName
	link.ProfileUrl = arg.ProfileUrl
	m.links[arg.UserID] = link
	return 1, nil
}

func (m *memStore) DeleteSteamLink(_ context.Context, userID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if link, ok := m.links[userID]; ok {
		delete(m.bySteam, link.SteamID)
		delete(m.links, userID)
	}
	delete(m.stats, userID)
	return nil
}

func (m *memStore) SaveSteamCS2Stats(_ context.Context, arg database.SaveSteamCS2StatsParams) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.links[arg.UserID]; !ok {
		return &pgconn.PgError{Code: foreignKeyViolation}
	}
	m.stats[arg.UserID] = database.SteamCs2Stat{
		UserID:          arg.UserID,
		Status:          arg.Status,
		Failed:          false,
		Kills:           arg.Kills,
		Deaths:          arg.Deaths,
		Headshots:       arg.Headshots,
		MatchesPlayed:   arg.MatchesPlayed,
		MatchesWon:      arg.MatchesWon,
		PlaytimeSeconds: arg.PlaytimeSeconds,
		Damage:          arg.Damage,
		RoundsPlayed:    arg.RoundsPlayed,
		RoundsWon:       arg.RoundsWon,
		ShotsFired:      arg.ShotsFired,
		ShotsHit:        arg.ShotsHit,
		Mvps:            arg.Mvps,
		Weapons:         arg.Weapons,
		Maps:            arg.Maps,
		StatsUpdatedAt:  arg.StatsUpdatedAt,
		CheckedAt:       arg.CheckedAt,
	}
	return nil
}

func (m *memStore) MarkSteamCS2StatsFailed(_ context.Context, arg database.MarkSteamCS2StatsFailedParams) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.links[arg.UserID]; !ok {
		return &pgconn.PgError{Code: foreignKeyViolation}
	}
	existing, ok := m.stats[arg.UserID]
	if !ok {
		m.stats[arg.UserID] = database.SteamCs2Stat{
			UserID:    arg.UserID,
			Status:    string(StatusUnavailable),
			Failed:    true,
			CheckedAt: arg.CheckedAt,
		}
		return nil
	}
	existing.Failed = true
	existing.CheckedAt = arg.CheckedAt
	m.stats[arg.UserID] = existing
	return nil
}

type fakeSteam struct {
	mu           sync.Mutex
	validAuth    bool
	summaryBody  string
	summaryCode  int
	statsBody    string
	statsCode    int
	ownedBody    string
	ownedCode    int
	lastAuthForm url.Values
}

func newFakeSteam(t *testing.T) (*fakeSteam, *httptest.Server) {
	t.Helper()
	fake := &fakeSteam{
		validAuth:   true,
		summaryCode: http.StatusOK,
		summaryBody: `{"response":{"players":[{"steamid":"76561198000000001","personaname":"S1mpleTest","profileurl":"https://steamcommunity.com/id/s1mpletest/","communityvisibilitystate":3}]}}`,
		statsCode:   http.StatusOK,
		statsBody:   `{"playerstats":{"steamID":"76561198000000001","gameName":"Counter-Strike: Global Offensive","stats":[{"name":"total_kills","value":1200},{"name":"total_deaths","value":800},{"name":"total_kills_headshot","value":540},{"name":"total_matches_played","value":100},{"name":"total_matches_won","value":55},{"name":"total_time_played","value":72000},{"name":"total_damage_done","value":178800},{"name":"total_rounds_played","value":2000},{"name":"total_wins","value":1080},{"name":"total_shots_fired","value":20000},{"name":"total_shots_hit","value":4400},{"name":"total_mvps","value":180},{"name":"total_kills_ak47","value":520},{"name":"total_shots_ak47","value":5000},{"name":"total_hits_ak47","value":1150},{"name":"total_kills_awp","value":310},{"name":"total_rounds_map_de_dust2","value":900},{"name":"total_wins_map_de_dust2","value":522}]}}`,
		ownedCode:   http.StatusOK,
		ownedBody:   `{"response":{"game_count":1,"games":[{"appid":730,"playtime_forever":1500}]}}`,
	}

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fake.mu.Lock()
		defer fake.mu.Unlock()

		switch r.URL.Path {
		case "/openid/login":
			_ = r.ParseForm()
			fake.lastAuthForm = r.PostForm
			w.WriteHeader(http.StatusOK)
			if fake.validAuth {
				_, _ = w.Write([]byte("ns:http://specs.openid.net/auth/2.0\nis_valid:true\n"))
			} else {
				_, _ = w.Write([]byte("ns:http://specs.openid.net/auth/2.0\nis_valid:false\n"))
			}
		case "/ISteamUser/GetPlayerSummaries/v2/":
			w.WriteHeader(fake.summaryCode)
			_, _ = w.Write([]byte(fake.summaryBody))
		case "/ISteamUserStats/GetUserStatsForGame/v2/":
			w.WriteHeader(fake.statsCode)
			_, _ = w.Write([]byte(fake.statsBody))
		case "/IPlayerService/GetOwnedGames/v1/":
			w.WriteHeader(fake.ownedCode)
			_, _ = w.Write([]byte(fake.ownedBody))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(server.Close)
	return fake, server
}

func newTestService(t *testing.T, server *httptest.Server, store *memStore, now *time.Time) *Service {
	t.Helper()
	client := NewClient("test-steam-api-key", "https://ludra.example")
	client.openIDURL = server.URL + "/openid/login"
	client.apiURL = server.URL
	service := NewService(store, client)
	service.now = func() time.Time { return *now }
	t.Cleanup(service.Close)
	return service
}

func validCallbackQuery(openIDURL, returnTo, state, steamID string, now time.Time, suffix string) url.Values {
	claimed := "https://steamcommunity.com/openid/id/" + steamID
	nonce := now.UTC().Format(time.RFC3339) + suffix
	return url.Values{
		"state":                 {state},
		"openid.ns":             {openIDNamespace},
		"openid.mode":           {"id_res"},
		"openid.op_endpoint":    {openIDURL},
		"openid.claimed_id":     {claimed},
		"openid.identity":       {claimed},
		"openid.return_to":      {returnTo},
		"openid.response_nonce": {nonce},
		"openid.assoc_handle":   {"1234567890"},
		"openid.signed":         {"signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle"},
		"openid.sig":            {"dGVzdHNpZw=="},
	}
}

func extractStateAndReturnTo(t *testing.T, authURL string) (string, string) {
	t.Helper()
	parsed, err := url.Parse(authURL)
	if err != nil {
		t.Fatalf("parse auth url: %v", err)
	}
	returnTo := parsed.Query().Get("openid.return_to")
	rtParsed, err := url.Parse(returnTo)
	if err != nil {
		t.Fatalf("parse return_to: %v", err)
	}
	state := rtParsed.Query().Get("state")
	if state == "" {
		t.Fatalf("missing state in return_to: %s", returnTo)
	}
	return state, returnTo
}

func TestOpenIDConnectAndCallbackSuccess(t *testing.T) {
	now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	store := newMemStore()
	fake, server := newFakeSteam(t)
	service := newTestService(t, server, store, &now)

	var notifiedUser string
	var notifiedState State
	service.Notify(func(userID string, state State) {
		notifiedUser = userID
		notifiedState = state
	})

	state, err := service.Connect(context.Background(), "user-1")
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	if !state.Available || state.Pending == nil || state.Pending.AuthURL == "" {
		t.Fatalf("unexpected pending state: %+v", state)
	}

	token, returnTo := extractStateAndReturnTo(t, state.Pending.AuthURL)
	query := validCallbackQuery(server.URL+"/openid/login", returnTo, token, "76561198000000001", now, "abc123")

	outcome := service.CompleteCallback(context.Background(), query)
	if outcome != CallbackLinked {
		t.Fatalf("outcome = %v, want CallbackLinked", outcome)
	}
	if fake.lastAuthForm.Get("openid.mode") != "check_authentication" {
		t.Fatalf("check_authentication mode = %q", fake.lastAuthForm.Get("openid.mode"))
	}
	if notifiedUser != "user-1" || notifiedState.Link == nil || notifiedState.Link.PersonaName != "S1mpleTest" {
		t.Fatalf("notify got user=%q state=%+v", notifiedUser, notifiedState)
	}

	profile, err := service.Profile(context.Background(), "user-1")
	if err != nil || profile == nil {
		t.Fatalf("profile err=%v profile=%+v", err, profile)
	}
	if profile.CS2.Status != StatusOK || profile.CS2.KD == nil || *profile.CS2.KD != 1.5 {
		t.Fatalf("unexpected cs2 stats: %+v", profile.CS2)
	}
	if profile.CS2.HeadshotPercent == nil || *profile.CS2.HeadshotPercent != 45 {
		t.Fatalf("unexpected headshot percent: %+v", profile.CS2)
	}
	if profile.CS2.Matches == nil || *profile.CS2.Matches != 100 {
		t.Fatalf("unexpected matches: %+v", profile.CS2)
	}
	if profile.CS2.WinPercent == nil || *profile.CS2.WinPercent != 55 {
		t.Fatalf("unexpected win percent: %+v", profile.CS2)
	}
	if profile.CS2.Hours == nil || *profile.CS2.Hours != 20 {
		t.Fatalf("unexpected hours: %+v", profile.CS2)
	}
	if profile.CS2.ADR == nil || *profile.CS2.ADR != 89.4 {
		t.Fatalf("unexpected adr: %+v", profile.CS2)
	}
	if profile.CS2.AccuracyPercent == nil || *profile.CS2.AccuracyPercent != 22 {
		t.Fatalf("unexpected accuracy: %+v", profile.CS2)
	}
	if len(profile.CS2.Weapons) != 2 || profile.CS2.Weapons[0].ID != "ak47" || profile.CS2.Weapons[0].Kills != 520 {
		t.Fatalf("unexpected weapons: %+v", profile.CS2.Weapons)
	}
	if len(profile.CS2.Maps) != 1 || profile.CS2.Maps[0].ID != "de_dust2" || profile.CS2.Maps[0].WinPercent != 58 {
		t.Fatalf("unexpected maps: %+v", profile.CS2.Maps)
	}
}

func TestOpenIDForgedLoginRejected(t *testing.T) {
	cases := []struct {
		name      string
		validAuth bool
		mutate    func(q url.Values)
		want      CallbackKind
	}{
		{
			name:      "wrong op_endpoint",
			validAuth: true,
			mutate:    func(q url.Values) { q.Set("openid.op_endpoint", "https://evil.example/openid/login") },
			want:      CallbackInvalid,
		},
		{
			name:      "wrong return_to",
			validAuth: true,
			mutate:    func(q url.Values) { q.Set("openid.return_to", "https://evil.example/auth/steam/callback?state=other") },
			want:      CallbackInvalid,
		},
		{
			name:      "http claimed_id",
			validAuth: true,
			mutate: func(q url.Values) {
				q.Set("openid.claimed_id", "http://steamcommunity.com/openid/id/76561198000000001")
				q.Set("openid.identity", "http://steamcommunity.com/openid/id/76561198000000001")
			},
			want: CallbackInvalid,
		},
		{
			name:      "invalid claimed_id format",
			validAuth: true,
			mutate: func(q url.Values) {
				q.Set("openid.claimed_id", "https://steamcommunity.com/openid/id/not-a-steam-id")
				q.Set("openid.identity", "https://steamcommunity.com/openid/id/not-a-steam-id")
			},
			want: CallbackInvalid,
		},
		{
			name:      "mismatched identity and claimed_id",
			validAuth: true,
			mutate: func(q url.Values) {
				q.Set("openid.identity", "https://steamcommunity.com/openid/id/76561198000000002")
			},
			want: CallbackInvalid,
		},
		{
			name:      "missing required signed field",
			validAuth: true,
			mutate:    func(q url.Values) { q.Set("openid.signed", "op_endpoint,return_to") },
			want:      CallbackInvalid,
		},
		{
			name:      "malformed nonce",
			validAuth: true,
			mutate:    func(q url.Values) { q.Set("openid.response_nonce", "not-a-timestamp") },
			want:      CallbackInvalid,
		},
		{
			name:      "expired nonce",
			validAuth: true,
			mutate:    func(q url.Values) { q.Set("openid.response_nonce", "2026-06-01T11:30:00Zoldnonce") },
			want:      CallbackInvalid,
		},
		{
			name:      "check_authentication false",
			validAuth: false,
			mutate:    func(url.Values) {},
			want:      CallbackInvalid,
		},
		{
			name:      "duplicate openid parameter",
			validAuth: true,
			mutate: func(q url.Values) {
				q.Add("openid.claimed_id", "https://steamcommunity.com/openid/id/76561198000000099")
			},
			want: CallbackInvalid,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
			store := newMemStore()
			fake, server := newFakeSteam(t)
			fake.validAuth = tc.validAuth
			service := newTestService(t, server, store, &now)

			state, err := service.Connect(context.Background(), "user-1")
			if err != nil {
				t.Fatalf("connect: %v", err)
			}
			token, returnTo := extractStateAndReturnTo(t, state.Pending.AuthURL)
			query := validCallbackQuery(server.URL+"/openid/login", returnTo, token, "76561198000000001", now, "xyz123")
			tc.mutate(query)

			outcome := service.CompleteCallback(context.Background(), query)
			if outcome != tc.want {
				t.Fatalf("outcome = %v, want %v", outcome, tc.want)
			}
			if _, ok := store.links["user-1"]; ok {
				t.Fatalf("forged login should not link steam account")
			}
		})
	}
}

func TestOpenIDStateExpiredReusedAndCancelled(t *testing.T) {
	now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	store := newMemStore()
	_, server := newFakeSteam(t)
	service := newTestService(t, server, store, &now)

	state, err := service.Connect(context.Background(), "user-expired")
	if err != nil {
		t.Fatalf("connect expired: %v", err)
	}
	token, returnTo := extractStateAndReturnTo(t, state.Pending.AuthURL)
	now = now.Add(stateTTL + time.Second)
	query := validCallbackQuery(server.URL+"/openid/login", returnTo, token, "76561198000000001", now, "exp1")
	if outcome := service.CompleteCallback(context.Background(), query); outcome != CallbackExpired {
		t.Fatalf("expired outcome = %v, want CallbackExpired", outcome)
	}

	state, err = service.Connect(context.Background(), "user-reuse")
	if err != nil {
		t.Fatalf("connect reuse: %v", err)
	}
	token, returnTo = extractStateAndReturnTo(t, state.Pending.AuthURL)
	query = validCallbackQuery(server.URL+"/openid/login", returnTo, token, "76561198000000001", now, "reuse1")
	if outcome := service.CompleteCallback(context.Background(), query); outcome != CallbackLinked {
		t.Fatalf("first callback = %v, want CallbackLinked", outcome)
	}
	if outcome := service.CompleteCallback(context.Background(), query); outcome != CallbackExpired {
		t.Fatalf("reused state = %v, want CallbackExpired", outcome)
	}

	state, err = service.Connect(context.Background(), "user-cancel")
	if err != nil {
		t.Fatalf("connect cancel: %v", err)
	}
	token, returnTo = extractStateAndReturnTo(t, state.Pending.AuthURL)
	if _, err := service.Cancel(context.Background(), "user-cancel"); err != nil {
		t.Fatalf("cancel: %v", err)
	}
	query = validCallbackQuery(server.URL+"/openid/login", returnTo, token, "76561198000000002", now, "can1")
	if outcome := service.CompleteCallback(context.Background(), query); outcome != CallbackExpired {
		t.Fatalf("cancelled state = %v, want CallbackExpired", outcome)
	}

	var deniedProblem Problem
	service.Notify(func(_ string, st State) { deniedProblem = st.Problem })
	state, err = service.Connect(context.Background(), "user-denied")
	if err != nil {
		t.Fatalf("connect denied: %v", err)
	}
	token, _ = extractStateAndReturnTo(t, state.Pending.AuthURL)
	deniedQuery := url.Values{
		"state":       {token},
		"openid.ns":   {openIDNamespace},
		"openid.mode": {"cancel"},
	}
	if outcome := service.CompleteCallback(context.Background(), deniedQuery); outcome != CallbackDenied {
		t.Fatalf("denied outcome = %v, want CallbackDenied", outcome)
	}
	if deniedProblem != Denied {
		t.Fatalf("notified problem = %v, want Denied", deniedProblem)
	}
}

func TestOpenIDReplayedNonceRejected(t *testing.T) {
	now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	store := newMemStore()
	_, server := newFakeSteam(t)
	service := newTestService(t, server, store, &now)

	s1, err := service.Connect(context.Background(), "user-1")
	if err != nil {
		t.Fatalf("connect user-1: %v", err)
	}
	t1, rt1 := extractStateAndReturnTo(t, s1.Pending.AuthURL)
	q1 := validCallbackQuery(server.URL+"/openid/login", rt1, t1, "76561198000000001", now, "same-nonce")
	if outcome := service.CompleteCallback(context.Background(), q1); outcome != CallbackLinked {
		t.Fatalf("first callback = %v, want CallbackLinked", outcome)
	}

	s2, err := service.Connect(context.Background(), "user-2")
	if err != nil {
		t.Fatalf("connect user-2: %v", err)
	}
	t2, rt2 := extractStateAndReturnTo(t, s2.Pending.AuthURL)
	q2 := validCallbackQuery(server.URL+"/openid/login", rt2, t2, "76561198000000002", now, "same-nonce")
	if outcome := service.CompleteCallback(context.Background(), q2); outcome != CallbackInvalid {
		t.Fatalf("replayed nonce outcome = %v, want CallbackInvalid", outcome)
	}
	if _, ok := store.links["user-2"]; ok {
		t.Fatalf("replayed nonce should not link user-2")
	}
}

func TestSteamKeyRedactedInErrors(t *testing.T) {
	secret := "super-secret-steam-key-999"
	client := NewClient(secret, "https://ludra.example")
	client.apiURL = "http://127.0.0.1:1"
	_, _, err := client.doGet(context.Background(), "/ISteamUser/GetPlayerSummaries/v2/", url.Values{"steamids": {"76561198000000001"}})
	if err == nil {
		t.Fatalf("expected request error")
	}
	if strings.Contains(err.Error(), secret) {
		t.Fatalf("steam api key leaked in error: %s", err.Error())
	}
}
