package steam

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"
)

const (
	defaultAPIURL    = "https://api.steampowered.com"
	steamProfileBase = "https://steamcommunity.com/profiles/"
	cs2AppID         = 730
	userAgent        = "ludra-server"
	maxAPIResponse   = 4 << 20
	visibilityPublic = 3
	steamHTTPTimeout = 10 * time.Second
	maxDetailEntries = 8
)

var (
	errSteamUnavailable = errors.New("steam api unavailable")
	errPrivateProfile   = errors.New("steam profile is private")
	errNoGame           = errors.New("steam account has no cs2")
	errNoStats          = errors.New("steam account has no cs2 stats")

	weaponCatalog = []struct {
		id   string
		name string
	}{
		{"ak47", "AK-47"},
		{"m4a1", "M4A4 / M4A1-S"},
		{"awp", "AWP"},
		{"deagle", "Desert Eagle"},
		{"hkp2000", "USP-S / P2000"},
		{"glock", "Glock-18"},
		{"famas", "FAMAS"},
		{"galilar", "Galil AR"},
		{"mp9", "MP9"},
		{"mac10", "MAC-10"},
		{"ump45", "UMP-45"},
		{"mp7", "MP7"},
		{"p90", "P90"},
		{"bizon", "PP-Bizon"},
		{"aug", "AUG"},
		{"sg556", "SG 553"},
		{"ssg08", "SSG 08"},
		{"scar20", "SCAR-20"},
		{"g3sg1", "G3SG1"},
		{"p250", "P250"},
		{"fiveseven", "Five-SeveN"},
		{"tec9", "Tec-9"},
		{"elite", "Dual Berettas"},
		{"xm1014", "XM1014"},
		{"mag7", "MAG-7"},
		{"nova", "Nova"},
		{"negev", "Negev"},
		{"m249", "M249"},
		{"knife", "Knife"},
	}

	mapCatalog = []struct {
		id   string
		name string
	}{
		{"de_dust2", "Dust II"},
		{"de_inferno", "Inferno"},
		{"de_nuke", "Nuke"},
		{"de_train", "Train"},
		{"de_vertigo", "Vertigo"},
		{"de_cbble", "Cobblestone"},
		{"cs_office", "Office"},
		{"cs_italy", "Italy"},
		{"de_lake", "Lake"},
	}
)

type Client struct {
	apiKey    string
	publicURL string
	realm     string
	openIDURL string
	apiURL    string
	http      *http.Client
}

type playerSummary struct {
	PersonaName string
	ProfileURL  string
	Public      bool
}

type ownedGame struct {
	Visible         bool
	Owned           bool
	PlaytimeSeconds *int64
}

type OwnedGameEntry struct {
	AppID           string
	Name            string
	PlaytimeMinutes uint64
}

type rawCS2Stats struct {
	Kills           *int64
	Deaths          *int64
	Headshots       *int64
	MatchesPlayed   *int64
	MatchesWon      *int64
	PlaytimeSeconds *int64
	Damage          *int64
	RoundsPlayed    *int64
	RoundsWon       *int64
	ShotsFired      *int64
	ShotsHit        *int64
	MVPs            *int64
	Weapons         []WeaponStat
	Maps            []MapStat
}

func NewClient(apiKey, publicURL string) *Client {
	cleanURL, realm, ok := parsePublicURL(publicURL)
	if !ok {
		cleanURL = ""
		realm = ""
	}
	return &Client{
		apiKey:    strings.TrimSpace(apiKey),
		publicURL: cleanURL,
		realm:     realm,
		openIDURL: defaultOpenIDEndpoint,
		apiURL:    defaultAPIURL,
		http: &http.Client{
			Timeout: steamHTTPTimeout,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
	}
}

func (c *Client) Available() bool {
	return c != nil && c.apiKey != "" && c.publicURL != "" && c.realm != ""
}

func (c *Client) sanitizeError(op string, err error) error {
	if err == nil {
		return nil
	}
	var urlErr *url.Error
	if errors.As(err, &urlErr) && urlErr.Err != nil {
		err = urlErr.Err
	}
	message := err.Error()
	if c.apiKey != "" {
		message = strings.ReplaceAll(message, c.apiKey, "[redacted]")
	}
	return fmt.Errorf("%s: %s", op, message)
}

func (c *Client) defaultProfileURL(steamID string) string {
	return steamProfileBase + steamID
}

func (c *Client) safeProfileURL(raw, steamID string) string {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Scheme != "https" || parsed.Host != "steamcommunity.com" {
		return c.defaultProfileURL(steamID)
	}
	return parsed.String()
}

func (c *Client) doGet(ctx context.Context, path string, params url.Values) (int, []byte, error) {
	params.Set("key", c.apiKey)
	endpoint := c.apiURL + path + "?" + params.Encode()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return 0, nil, c.sanitizeError("steam request", err)
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "application/json")

	resp, err := c.http.Do(req)
	if err != nil {
		return 0, nil, c.sanitizeError("steam request", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxAPIResponse))
	if err != nil {
		return resp.StatusCode, nil, c.sanitizeError("steam response", err)
	}
	return resp.StatusCode, body, nil
}

func (c *Client) playerSummary(ctx context.Context, steamID string) (playerSummary, error) {
	status, body, err := c.doGet(ctx, "/ISteamUser/GetPlayerSummaries/v2/", url.Values{
		"steamids": {steamID},
	})
	if err != nil {
		return playerSummary{}, errSteamUnavailable
	}
	if status != http.StatusOK {
		return playerSummary{}, errSteamUnavailable
	}

	var payload struct {
		Response struct {
			Players []struct {
				SteamID                  string `json:"steamid"`
				PersonaName              string `json:"personaname"`
				ProfileURL               string `json:"profileurl"`
				CommunityVisibilityState int    `json:"communityvisibilitystate"`
			} `json:"players"`
		} `json:"response"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return playerSummary{}, errSteamUnavailable
	}
	if len(payload.Response.Players) == 0 {
		return playerSummary{}, errSteamUnavailable
	}

	player := payload.Response.Players[0]
	name := strings.TrimSpace(player.PersonaName)
	if name == "" {
		name = steamID
	}
	return playerSummary{
		PersonaName: name,
		ProfileURL:  c.safeProfileURL(player.ProfileURL, steamID),
		Public:      player.CommunityVisibilityState == visibilityPublic,
	}, nil
}

func (c *Client) ownedCS2(ctx context.Context, steamID string) (ownedGame, error) {
	status, body, err := c.doGet(ctx, "/IPlayerService/GetOwnedGames/v1/", url.Values{
		"steamid":                   {steamID},
		"include_played_free_games": {"1"},
		"appids_filter[0]":          {"730"},
	})
	if err != nil {
		return ownedGame{}, errSteamUnavailable
	}
	if status == http.StatusForbidden {
		return ownedGame{Visible: false}, nil
	}
	if status != http.StatusOK {
		return ownedGame{}, errSteamUnavailable
	}

	var payload struct {
		Response struct {
			GameCount *int `json:"game_count"`
			Games     []struct {
				AppID           int   `json:"appid"`
				PlaytimeForever int64 `json:"playtime_forever"`
			} `json:"games"`
		} `json:"response"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return ownedGame{}, errSteamUnavailable
	}
	if payload.Response.GameCount == nil {
		return ownedGame{Visible: false}, nil
	}

	result := ownedGame{Visible: true}
	for _, game := range payload.Response.Games {
		if game.AppID != cs2AppID {
			continue
		}
		result.Owned = true
		if game.PlaytimeForever > 0 {
			seconds := game.PlaytimeForever * 60
			result.PlaytimeSeconds = &seconds
		}
		break
	}
	return result, nil
}

func (c *Client) OwnedLibrary(ctx context.Context, steamID string) (bool, []OwnedGameEntry, error) {
	status, body, err := c.doGet(ctx, "/IPlayerService/GetOwnedGames/v1/", url.Values{
		"steamid":                   {steamID},
		"include_appinfo":           {"1"},
		"include_played_free_games": {"1"},
	})
	if err != nil {
		return false, nil, errSteamUnavailable
	}
	if status == http.StatusForbidden {
		return false, nil, nil
	}
	if status != http.StatusOK {
		return false, nil, errSteamUnavailable
	}

	var payload struct {
		Response struct {
			GameCount *int `json:"game_count"`
			Games     []struct {
				AppID           int64  `json:"appid"`
				Name            string `json:"name"`
				PlaytimeForever int64  `json:"playtime_forever"`
			} `json:"games"`
		} `json:"response"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return false, nil, errSteamUnavailable
	}
	if payload.Response.GameCount == nil {
		return false, nil, nil
	}

	out := make([]OwnedGameEntry, 0, len(payload.Response.Games))
	for _, game := range payload.Response.Games {
		if game.AppID <= 0 {
			continue
		}
		name := strings.TrimSpace(strings.NewReplacer("™", "", "®", "").Replace(game.Name))
		if name == "" {
			continue
		}
		var playtime uint64
		if game.PlaytimeForever > 0 {
			playtime = uint64(game.PlaytimeForever)
		}
		out = append(out, OwnedGameEntry{
			AppID:           strconv.FormatInt(game.AppID, 10),
			Name:            name,
			PlaytimeMinutes: playtime,
		})
	}
	slices.SortFunc(out, func(a, b OwnedGameEntry) int {
		if a.PlaytimeMinutes > b.PlaytimeMinutes {
			return -1
		}
		if a.PlaytimeMinutes < b.PlaytimeMinutes {
			return 1
		}
		return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	})
	return true, out, nil
}

func (c *Client) cs2UserStats(ctx context.Context, steamID string) (rawCS2Stats, error) {
	status, body, err := c.doGet(ctx, "/ISteamUserStats/GetUserStatsForGame/v2/", url.Values{
		"appid":   {"730"},
		"steamid": {steamID},
	})
	if err != nil {
		return rawCS2Stats{}, errSteamUnavailable
	}

	switch status {
	case http.StatusOK:
		return parseCS2StatsPayload(body)
	case http.StatusForbidden:
		return rawCS2Stats{}, errPrivateProfile
	case http.StatusBadRequest:
		return rawCS2Stats{}, classifySteamErrorBody(body, errNoGame)
	case http.StatusInternalServerError:
		return rawCS2Stats{}, classifySteamErrorBody(body, errPrivateProfile)
	default:
		return rawCS2Stats{}, errSteamUnavailable
	}
}

func classifySteamErrorBody(body []byte, fallback error) error {
	lower := strings.ToLower(string(body))
	switch {
	case strings.Contains(lower, "not public"), strings.Contains(lower, "private"):
		return errPrivateProfile
	case strings.Contains(lower, "no stats"), strings.Contains(lower, "does not own"):
		return errNoGame
	default:
		return fallback
	}
}

func parseCS2StatsPayload(body []byte) (rawCS2Stats, error) {
	var payload struct {
		PlayerStats *struct {
			Stats []struct {
				Name  string `json:"name"`
				Value int64  `json:"value"`
			} `json:"stats"`
		} `json:"playerstats"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return rawCS2Stats{}, errSteamUnavailable
	}
	if payload.PlayerStats == nil || len(payload.PlayerStats.Stats) == 0 {
		return rawCS2Stats{}, errNoStats
	}

	values := make(map[string]int64, len(payload.PlayerStats.Stats))
	var result rawCS2Stats
	for _, entry := range payload.PlayerStats.Stats {
		if entry.Value < 0 {
			continue
		}
		values[entry.Name] = entry.Value
		value := entry.Value
		switch entry.Name {
		case "total_kills":
			result.Kills = &value
		case "total_deaths":
			result.Deaths = &value
		case "total_kills_headshot":
			result.Headshots = &value
		case "total_matches_played":
			result.MatchesPlayed = &value
		case "total_matches_won":
			result.MatchesWon = &value
		case "total_time_played":
			if value > 0 {
				result.PlaytimeSeconds = &value
			}
		case "total_damage_done":
			if value > 0 {
				result.Damage = &value
			}
		case "total_rounds_played":
			if value > 0 {
				result.RoundsPlayed = &value
			}
		case "total_wins":
			result.RoundsWon = &value
		case "total_shots_fired":
			if value > 0 {
				result.ShotsFired = &value
			}
		case "total_shots_hit":
			result.ShotsHit = &value
		case "total_mvps":
			result.MVPs = &value
		}
	}

	result.Weapons = extractWeapons(values)
	result.Maps = extractMaps(values)
	return result, nil
}

func extractWeapons(values map[string]int64) []WeaponStat {
	var weapons []WeaponStat
	for _, spec := range weaponCatalog {
		kills, ok := values["total_kills_"+spec.id]
		if !ok || kills <= 0 {
			continue
		}
		item := WeaponStat{
			ID:    spec.id,
			Name:  spec.name,
			Kills: uint64(kills),
		}
		shots, hasShots := values["total_shots_"+spec.id]
		hits, hasHits := values["total_hits_"+spec.id]
		if hasShots && hasHits && shots > 0 && hits <= shots {
			acc := roundTo(float64(hits)*100/float64(shots), 1)
			item.AccuracyPercent = &acc
		}
		weapons = append(weapons, item)
	}
	slices.SortFunc(weapons, func(a, b WeaponStat) int {
		if a.Kills > b.Kills {
			return -1
		}
		if a.Kills < b.Kills {
			return 1
		}
		return strings.Compare(a.Name, b.Name)
	})
	if len(weapons) > maxDetailEntries {
		weapons = weapons[:maxDetailEntries]
	}
	return weapons
}

func extractMaps(values map[string]int64) []MapStat {
	var maps []MapStat
	for _, spec := range mapCatalog {
		rounds, ok := values["total_rounds_map_"+spec.id]
		if !ok || rounds <= 0 {
			continue
		}
		wins := values["total_wins_map_"+spec.id]
		if wins < 0 {
			wins = 0
		}
		if wins > rounds {
			wins = rounds
		}
		maps = append(maps, MapStat{
			ID:         spec.id,
			Name:       spec.name,
			Rounds:     uint64(rounds),
			Wins:       uint64(wins),
			WinPercent: roundTo(float64(wins)*100/float64(rounds), 1),
		})
	}
	slices.SortFunc(maps, func(a, b MapStat) int {
		if a.Rounds > b.Rounds {
			return -1
		}
		if a.Rounds < b.Rounds {
			return 1
		}
		return strings.Compare(a.Name, b.Name)
	})
	if len(maps) > maxDetailEntries {
		maps = maps[:maxDetailEntries]
	}
	return maps
}
