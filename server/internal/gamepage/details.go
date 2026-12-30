package gamepage

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/netip"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"ludra/internal/failure"
)

const (
	maxAppDetailsBody   = 2 << 20
	maxQueryBody        = 512 << 10
	maxWikidataBody     = 256 << 10
	maxMediaBytes       = 6 << 20
	detailsCacheTTL     = 1 * time.Hour
	detailsMissTTL      = 5 * time.Minute
	mediaPathsTTL       = 24 * time.Hour
	wikidataTimeout     = 4 * time.Second
	maxDetailsEntries   = 128
	maxMediaEntries     = 180
	maxMediaPathEntries = 256
	maxScreenshots      = 8
	maxSimilarGames     = 6
	maxDescriptionLen   = 1600
	maxAboutLen         = 3600
	maxMetaLabelLen     = 64
	maxMetaItems        = 6
	maxGenres           = 4
	maxWebsiteLen       = 200
)

var (
	ErrGameNotFound  = failure.New(failure.NotFound, "game not found")
	ErrMediaNotFound = errors.New("game media not found")

	htmlDropBlockRe     = regexp.MustCompile(`(?is)<(script|style|video|iframe|noscript)[^>]*>.*?</(script|style|video|iframe|noscript)>`)
	htmlBreakRe         = regexp.MustCompile(`(?i)</?(p|div|h[1-6]|br|hr|ul|ol|li|blockquote)\b[^>]*>`)
	htmlTagRe           = regexp.MustCompile(`<[^>]+>`)
	socialHandlePattern = regexp.MustCompile(`^[A-Za-z0-9._-]{1,80}$`)
	youtubeChanPattern  = regexp.MustCompile(`^UC[A-Za-z0-9_-]{10,40}$`)
	discordCodePattern  = regexp.MustCompile(`^[A-Za-z0-9-]{2,64}$`)

	ptMonths = [...]string{
		"", "janeiro", "fevereiro", "março", "abril", "maio", "junho",
		"julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
	}
	enMonths = [...]string{
		"", "January", "February", "March", "April", "May", "June",
		"July", "August", "September", "October", "November", "December",
	}

	steamGenreTags = map[int][2]string{
		1708: {"Tático", "Tactical"},
		1774: {"Tiro", "Shooter"},
		1663: {"FPS", "FPS"},
		122:  {"RPG", "RPG"},
		1695: {"Mundo aberto", "Open World"},
		1662: {"Sobrevivência", "Survival"},
		599:  {"Simulação", "Simulation"},
		701:  {"Esportes", "Sports"},
		699:  {"Corrida", "Racing"},
		9:    {"Estratégia", "Strategy"},
		1667: {"Terror", "Horror"},
		1742: {"História rica", "Story Rich"},
	}

	socialKindOrder = []string{
		"facebook",
		"x",
		"instagram",
		"youtube",
		"reddit",
		"twitch",
		"discord",
		"tiktok",
	}

	windowsQIDs = map[string]struct{}{
		"Q1406": {}, "Q11248": {}, "Q11230": {},
	}
	macQIDs = map[string]struct{}{
		"Q14116": {}, "Q43627": {},
	}
	linuxQIDs = map[string]struct{}{
		"Q388": {}, "Q14939821": {},
	}
	playstationQIDs = map[string]struct{}{
		"Q10676": {}, "Q10677": {}, "Q10683": {}, "Q5014725": {}, "Q63184502": {},
	}
	xboxQIDs = map[string]struct{}{
		"Q132020": {}, "Q48263": {}, "Q13361286": {}, "Q98973368": {},
	}
	switchQIDs = map[string]struct{}{
		"Q19610114": {}, "Q122761124": {},
	}
)

type ReviewSummary struct {
	Label           string
	Count           uint32
	PercentPositive uint32
	Score           uint32
}

type Link struct {
	Kind string
	URL  string
}

type Details struct {
	ID              string
	Name            string
	Description     string
	About           string
	Genres          []string
	Developers      []string
	Publishers      []string
	ReleaseDate     string
	Windows         bool
	Mac             bool
	Linux           bool
	PlayStation     bool
	Xbox            bool
	NintendoSwitch  bool
	Website         string
	StoreURL        string
	Links           []Link
	CurrentPlayers  uint32
	MetacriticScore uint32
	ReviewsAll      *ReviewSummary
	ReviewsLanguage *ReviewSummary
	ReviewLanguage  string
	HasHero         bool
	ScreenshotCount uint32
	Trailers        []Trailer
	Similar         []Entry
}

type detailsCacheEntry struct {
	details   *Details
	missing   bool
	expiresAt time.Time
}

type mediaAssetPaths struct {
	heroes    []string
	shots     []string
	trailers  []trailerAssetPaths
	expiresAt time.Time
}

type browseDetailsResult struct {
	found           bool
	name            string
	description     string
	developers      []string
	publishers      []string
	windows         bool
	mac             bool
	linux           bool
	releaseUnix     int64
	reviewsAll      *ReviewSummary
	reviewsLanguage *ReviewSummary
	heroPaths       []string
	screenshotPaths []string
	trailers        []Trailer
	trailerAssets   []trailerAssetPaths
	tagIDs          []int
	links           map[string]string
}

type appDetailsResult struct {
	found       bool
	name        string
	description string
	about       string
	genres      []string
	developers  []string
	publishers  []string
	releaseDate string
	comingSoon  bool
	windows     bool
	mac         bool
	linux       bool
	metacritic  uint32
	website     string
}

type wikidataDetailsResult struct {
	found          bool
	releaseDate    time.Time
	windows        bool
	mac            bool
	linux          bool
	playstation    bool
	xbox           bool
	nintendoSwitch bool
	publishers     []string
	developers     []string
	website        string
	links          map[string]string
}

func (s *Service) Details(ctx context.Context, rawID, locale string) (*Details, error) {
	gameID := strings.TrimSpace(rawID)
	if !numericIDPattern.MatchString(gameID) {
		return nil, ErrGameNotFound
	}

	steamLang, country, reviewLang := normalizeLocale(locale)
	cacheKey := gameID + ":" + reviewLang
	now := s.now()

	s.mu.Lock()
	if cached, found := s.details[cacheKey]; found && now.Before(cached.expiresAt) {
		s.mu.Unlock()
		if cached.missing || cached.details == nil {
			return nil, ErrGameNotFound
		}
		if len(cached.details.Trailers) > 0 {
			s.prewarmTrailer(gameID, 0)
		}
		return cloneDetails(cached.details), nil
	}
	s.mu.Unlock()

	details, assets, ok := s.fetchDetails(ctx, gameID, steamLang, country, reviewLang)
	s.mu.Lock()
	if len(s.details) >= maxDetailsEntries {
		for k, v := range s.details {
			if now.After(v.expiresAt) || len(s.details) >= maxDetailsEntries {
				delete(s.details, k)
			}
		}
	}
	if !ok || details == nil {
		s.details[cacheKey] = detailsCacheEntry{
			missing:   true,
			expiresAt: now.Add(detailsMissTTL),
		}
		s.mu.Unlock()
		return nil, ErrGameNotFound
	}
	s.details[cacheKey] = detailsCacheEntry{
		details:   cloneDetails(details),
		expiresAt: now.Add(detailsCacheTTL),
	}
	if len(s.mediaPaths) >= maxMediaPathEntries {
		for k, v := range s.mediaPaths {
			if now.After(v.expiresAt) || len(s.mediaPaths) >= maxMediaPathEntries {
				delete(s.mediaPaths, k)
			}
		}
	}
	s.mediaPaths[gameID] = mediaAssetPaths{
		heroes:    slices.Clone(assets.heroes),
		shots:     slices.Clone(assets.shots),
		trailers:  slices.Clone(assets.trailers),
		expiresAt: now.Add(mediaPathsTTL),
	}
	s.mu.Unlock()
	if len(assets.trailers) > 0 {
		s.prewarmTrailer(gameID, 0)
	}
	return details, nil
}

func (s *Service) Media(ctx context.Context, rawID, kind string, index int) ([]byte, string, error) {
	gameID := strings.TrimSpace(rawID)
	if !numericIDPattern.MatchString(gameID) {
		return nil, "", ErrMediaNotFound
	}
	switch kind {
	case "hero":
		if index != 0 {
			return nil, "", ErrMediaNotFound
		}
	case "shot":
		if index < 0 || index >= maxScreenshots {
			return nil, "", ErrMediaNotFound
		}
	case "trailer":
		if index < 0 || index >= maxTrailers {
			return nil, "", ErrMediaNotFound
		}
	default:
		return nil, "", ErrMediaNotFound
	}

	mediaKey := fmt.Sprintf("%s:%s:%d", gameID, kind, index)
	now := s.now()
	s.mu.Lock()
	if cached, found := s.media[mediaKey]; found && now.Before(cached.expiresAt) {
		s.mu.Unlock()
		if cached.missing {
			return nil, "", ErrMediaNotFound
		}
		return cached.data, cached.mime, nil
	}
	s.mu.Unlock()

	paths, found := s.cachedMediaPaths(gameID, now)
	if !found {
		if _, err := s.Details(ctx, gameID, "en"); err == nil {
			paths, _ = s.cachedMediaPaths(gameID, s.now())
		}
	}

	var candidates []string
	prefix := "steam/apps/" + gameID + "/"
	allowTrailerThumb := false
	switch kind {
	case "hero":
		candidates = append(candidates, paths.heroes...)
		candidates = append(candidates,
			prefix+"library_hero_2x.jpg",
			prefix+"library_hero.jpg",
			prefix+"page_bg_raw.jpg",
			prefix+"page_bg_generated_v6b.jpg",
		)
	case "shot":
		if index < len(paths.shots) && paths.shots[index] != "" {
			candidates = append(candidates, paths.shots[index])
		}
	case "trailer":
		allowTrailerThumb = true
		if index < len(paths.trailers) {
			candidates = append(candidates, paths.trailers[index].thumbs...)
		}
	}

	data, mime, ok := s.fetchSteamMedia(ctx, gameID, candidates, allowTrailerThumb)
	s.mu.Lock()
	if len(s.media) >= maxMediaEntries {
		for k, v := range s.media {
			if now.After(v.expiresAt) || len(s.media) >= maxMediaEntries {
				delete(s.media, k)
			}
		}
	}
	if !ok {
		s.media[mediaKey] = coverCacheEntry{
			missing:   true,
			expiresAt: now.Add(coverMissTTL),
		}
		s.mu.Unlock()
		return nil, "", ErrMediaNotFound
	}
	s.media[mediaKey] = coverCacheEntry{
		data:      data,
		mime:      mime,
		expiresAt: now.Add(coverCacheTTL),
	}
	s.mu.Unlock()
	return data, mime, nil
}

func (s *Service) cachedMediaPaths(gameID string, now time.Time) (mediaAssetPaths, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	paths, found := s.mediaPaths[gameID]
	if !found || now.After(paths.expiresAt) {
		return mediaAssetPaths{}, false
	}
	return mediaAssetPaths{
		heroes:    slices.Clone(paths.heroes),
		shots:     slices.Clone(paths.shots),
		trailers:  slices.Clone(paths.trailers),
		expiresAt: paths.expiresAt,
	}, true
}

func (s *Service) fetchDetails(ctx context.Context, gameID, steamLang, country, reviewLang string) (*Details, mediaAssetPaths, bool) {
	var (
		wg      sync.WaitGroup
		browse  browseDetailsResult
		appInfo appDetailsResult
		players uint32
		wiki    wikidataDetailsResult
	)

	wg.Add(4)
	go func() {
		defer wg.Done()
		browse = s.fetchBrowseDetails(ctx, gameID, steamLang, country)
	}()
	go func() {
		defer wg.Done()
		appInfo = s.fetchAppDetails(ctx, gameID, steamLang, country)
	}()
	go func() {
		defer wg.Done()
		players = s.fetchCurrentPlayers(ctx, gameID)
	}()
	go func() {
		defer wg.Done()
		wikiCtx, cancel := context.WithTimeout(ctx, wikidataTimeout)
		defer cancel()
		wiki = s.fetchWikidataDetails(wikiCtx, gameID)
	}()
	wg.Wait()

	if !browse.found && !appInfo.found {
		return nil, mediaAssetPaths{}, false
	}

	name := browse.name
	if name == "" {
		name = appInfo.name
	}
	if name == "" {
		return nil, mediaAssetPaths{}, false
	}

	description := browse.description
	if description == "" {
		description = appInfo.description
	}
	about := appInfo.about
	if about != "" && description != "" && strings.EqualFold(about, description) {
		about = ""
	}

	developers := browse.developers
	if len(developers) == 0 {
		developers = appInfo.developers
	}
	if len(developers) == 0 {
		developers = wiki.developers
	}

	publishers := browse.publishers
	if len(publishers) == 0 {
		publishers = appInfo.publishers
	}
	if len(publishers) == 0 {
		publishers = wiki.publishers
	}

	releaseDate := resolveReleaseDate(reviewLang, appInfo, browse.releaseUnix, wiki.releaseDate)
	genres := mergeGenres(appInfo.genres, browse.tagIDs, reviewLang)
	website := pickWebsite(appInfo.website, wiki.website)
	storeURL := fmt.Sprintf("https://store.steampowered.com/app/%s/", gameID)
	links := mergeLinks(website, storeURL, browse.links, wiki.links)

	var similar []Entry
	if len(browse.tagIDs) > 0 {
		similar = s.fetchSimilarGames(ctx, gameID, browse.tagIDs, steamLang, country)
	}

	details := &Details{
		ID:              gameID,
		Name:            name,
		Description:     description,
		About:           about,
		Genres:          genres,
		Developers:      developers,
		Publishers:      publishers,
		ReleaseDate:     releaseDate,
		Windows:         browse.windows || appInfo.windows || wiki.windows,
		Mac:             browse.mac || appInfo.mac || wiki.mac,
		Linux:           browse.linux || appInfo.linux || wiki.linux,
		PlayStation:     wiki.playstation,
		Xbox:            wiki.xbox,
		NintendoSwitch:  wiki.nintendoSwitch,
		Website:         website,
		StoreURL:        storeURL,
		Links:           links,
		CurrentPlayers:  players,
		MetacriticScore: appInfo.metacritic,
		ReviewsAll:      browse.reviewsAll,
		ReviewsLanguage: browse.reviewsLanguage,
		ReviewLanguage:  reviewLang,
		HasHero:         len(browse.heroPaths) > 0,
		ScreenshotCount: uint32(len(browse.screenshotPaths)),
		Trailers:        browse.trailers,
		Similar:         similar,
	}
	assets := mediaAssetPaths{
		heroes:   browse.heroPaths,
		shots:    browse.screenshotPaths,
		trailers: browse.trailerAssets,
	}
	return details, assets, true
}

func (s *Service) fetchBrowseDetails(ctx context.Context, gameID, steamLang, country string) browseDetailsResult {
	appID, err := strconv.ParseInt(gameID, 10, 64)
	if err != nil || appID <= 0 {
		return browseDetailsResult{}
	}
	input, err := json.Marshal(map[string]any{
		"ids":     []map[string]int64{{"appid": appID}},
		"context": map[string]string{"language": steamLang, "country_code": country},
		"data_request": map[string]any{
			"include_assets":      true,
			"include_release":     true,
			"include_platforms":   true,
			"include_basic_info":  true,
			"include_reviews":     true,
			"include_screenshots": true,
			"include_trailers":    true,
			"include_links":       true,
			"include_tag_count":   10,
		},
	})
	if err != nil {
		return browseDetailsResult{}
	}

	endpoint := s.apiURL + "/IStoreBrowseService/GetItems/v1/?input_json=" + url.QueryEscape(string(input))
	status, body, err := s.doGet(ctx, endpoint, maxBrowseBody)
	if err != nil || status != http.StatusOK {
		return browseDetailsResult{}
	}

	var payload struct {
		Response struct {
			StoreItems []struct {
				Success   int    `json:"success"`
				Name      string `json:"name"`
				BasicInfo struct {
					ShortDescription string `json:"short_description"`
					Developers       []struct {
						Name string `json:"name"`
					} `json:"developers"`
					Publishers []struct {
						Name string `json:"name"`
					} `json:"publishers"`
				} `json:"basic_info"`
				Release struct {
					SteamReleaseDate int64 `json:"steam_release_date"`
				} `json:"release"`
				Platforms struct {
					Windows      bool `json:"windows"`
					Mac          bool `json:"mac"`
					SteamOSLinux bool `json:"steamos_linux"`
				} `json:"platforms"`
				Reviews struct {
					SummaryFiltered struct {
						ReviewCount      uint32 `json:"review_count"`
						PercentPositive  uint32 `json:"percent_positive"`
						ReviewScore      uint32 `json:"review_score"`
						ReviewScoreLabel string `json:"review_score_label"`
					} `json:"summary_filtered"`
					SummaryLanguageSpecific struct {
						ReviewCount      uint32 `json:"review_count"`
						PercentPositive  uint32 `json:"percent_positive"`
						ReviewScore      uint32 `json:"review_score"`
						ReviewScoreLabel string `json:"review_score_label"`
					} `json:"summary_language_specific"`
				} `json:"reviews"`
				Assets struct {
					Format            string `json:"asset_url_format"`
					Hero              string `json:"library_hero"`
					Hero2x            string `json:"library_hero_2x"`
					RawPageBackground string `json:"raw_page_background"`
					PageBackground    string `json:"page_background"`
				} `json:"assets"`
				Screenshots struct {
					AllAges []struct {
						Filename string `json:"filename"`
					} `json:"all_ages_screenshots"`
					Mature []struct {
						Filename string `json:"filename"`
					} `json:"mature_content_screenshots"`
				} `json:"screenshots"`
				Tags []struct {
					TagID int `json:"tagid"`
				} `json:"tags"`
				Links []struct {
					LinkType int    `json:"link_type"`
					URL      string `json:"url"`
				} `json:"links"`
				Trailers struct {
					Highlights []struct {
						Name             string `json:"trailer_name"`
						URLFormat        string `json:"trailer_url_format"`
						AllAges          bool   `json:"all_ages"`
						ScreenshotFull   string `json:"screenshot_full"`
						ScreenshotMedium string `json:"screenshot_medium"`
						ScreenshotSmall  string `json:"screenshot_small"`
						AdaptiveTrailers []struct {
							CDNPath  string `json:"cdn_path"`
							Encoding string `json:"encoding"`
						} `json:"adaptive_trailers"`
						Microtrailer []struct {
							Filename string `json:"filename"`
							Type     string `json:"type"`
						} `json:"microtrailer"`
					} `json:"highlights"`
				} `json:"trailers"`
			} `json:"store_items"`
		} `json:"response"`
	}
	if err := json.Unmarshal(body, &payload); err != nil || len(payload.Response.StoreItems) == 0 {
		return browseDetailsResult{}
	}

	item := payload.Response.StoreItems[0]
	if item.Success != 1 && item.Name == "" {
		return browseDetailsResult{}
	}

	res := browseDetailsResult{
		found:       true,
		name:        cleanGameName(item.Name),
		description: cleanDescription(item.BasicInfo.ShortDescription),
		windows:     item.Platforms.Windows,
		mac:         item.Platforms.Mac,
		linux:       item.Platforms.SteamOSLinux,
		releaseUnix: item.Release.SteamReleaseDate,
		links:       make(map[string]string),
	}

	for _, dev := range item.BasicInfo.Developers {
		if label := cleanMetaLabel(dev.Name); label != "" && !slices.Contains(res.developers, label) && len(res.developers) < maxMetaItems {
			res.developers = append(res.developers, label)
		}
	}
	for _, pub := range item.BasicInfo.Publishers {
		if label := cleanMetaLabel(pub.Name); label != "" && !slices.Contains(res.publishers, label) && len(res.publishers) < maxMetaItems {
			res.publishers = append(res.publishers, label)
		}
	}

	allRev := item.Reviews.SummaryFiltered
	if allRev.ReviewCount > 0 && strings.TrimSpace(allRev.ReviewScoreLabel) != "" {
		if label := cleanMetaLabel(allRev.ReviewScoreLabel); label != "" {
			res.reviewsAll = &ReviewSummary{
				Label:           label,
				Count:           allRev.ReviewCount,
				PercentPositive: min(allRev.PercentPositive, 100),
				Score:           allRev.ReviewScore,
			}
		}
	}
	langRev := item.Reviews.SummaryLanguageSpecific
	if langRev.ReviewCount > 0 && strings.TrimSpace(langRev.ReviewScoreLabel) != "" {
		if res.reviewsAll == nil || langRev.ReviewCount != res.reviewsAll.Count {
			if label := cleanMetaLabel(langRev.ReviewScoreLabel); label != "" {
				res.reviewsLanguage = &ReviewSummary{
					Label:           label,
					Count:           langRev.ReviewCount,
					PercentPositive: min(langRev.PercentPositive, 100),
					Score:           langRev.ReviewScore,
				}
			}
		}
	}

	res.heroPaths = resolveSteamAssetPaths(gameID, item.Assets.Format, []string{
		item.Assets.Hero2x,
		item.Assets.Hero,
		item.Assets.RawPageBackground,
		item.Assets.PageBackground,
	})

	rawShots := item.Screenshots.AllAges
	if len(rawShots) == 0 {
		rawShots = item.Screenshots.Mature
	}
	prefix := "steam/apps/" + gameID + "/"
	for _, shot := range rawShots {
		if len(res.screenshotPaths) >= maxScreenshots {
			break
		}
		path, _, _ := strings.Cut(strings.TrimSpace(shot.Filename), "?")
		if isValidSteamAssetPath(prefix, path) && !slices.Contains(res.screenshotPaths, path) {
			res.screenshotPaths = append(res.screenshotPaths, path)
		}
	}

	for _, tag := range item.Tags {
		if tag.TagID > 0 && !slices.Contains(res.tagIDs, tag.TagID) && len(res.tagIDs) < 10 {
			res.tagIDs = append(res.tagIDs, tag.TagID)
		}
	}

	for _, link := range item.Links {
		if kind, cleanURL, ok := sanitizeSocialLink(link.URL); ok {
			if _, exists := res.links[kind]; !exists {
				res.links[kind] = cleanURL
			}
		}
	}

	trailerPrefix := gameID + "/"
	addTrailer := func(allAgesOnly bool) {
		for _, tr := range item.Trailers.Highlights {
			if len(res.trailers) >= maxTrailers {
				return
			}
			if allAgesOnly && !tr.AllAges {
				continue
			}
			if !allAgesOnly && tr.AllAges {
				continue
			}
			var dashPath string
			for _, adapt := range tr.AdaptiveTrailers {
				if adapt.Encoding != "dash_h264" {
					continue
				}
				candidate, _, _ := strings.Cut(strings.TrimSpace(adapt.CDNPath), "?")
				if strings.HasSuffix(candidate, "/dash_h264.mpd") && isValidTrailerRelPath(trailerPrefix, candidate) {
					dashPath = candidate
					break
				}
			}
			var microPath string
			for _, micro := range tr.Microtrailer {
				if micro.Type != "video/mp4" {
					continue
				}
				candidate, _, _ := strings.Cut(strings.TrimSpace(micro.Filename), "?")
				if strings.HasSuffix(candidate, "/microtrailer.mp4") && isValidTrailerRelPath(trailerPrefix, candidate) {
					microPath = candidate
					break
				}
			}
			if dashPath == "" && microPath == "" {
				continue
			}
			thumbs := resolveTrailerThumbPaths(tr.URLFormat, []string{
				tr.ScreenshotFull,
				tr.ScreenshotMedium,
				tr.ScreenshotSmall,
			})
			name := cleanMetaLabel(tr.Name)
			if name == "" {
				name = "Trailer"
			}
			res.trailers = append(res.trailers, Trailer{Name: name})
			res.trailerAssets = append(res.trailerAssets, trailerAssetPaths{
				thumbs:    thumbs,
				dashPath:  dashPath,
				microPath: microPath,
			})
		}
	}
	addTrailer(true)
	addTrailer(false)
	return res
}

func (s *Service) fetchAppDetails(ctx context.Context, gameID, steamLang, country string) appDetailsResult {
	endpoint := fmt.Sprintf(
		"%s/api/appdetails?appids=%s&l=%s&cc=%s",
		s.storeURL,
		gameID,
		url.QueryEscape(steamLang),
		url.QueryEscape(country),
	)
	status, body, err := s.doGet(ctx, endpoint, maxAppDetailsBody)
	if err != nil || status != http.StatusOK {
		return appDetailsResult{}
	}

	var raw map[string]struct {
		Success bool `json:"success"`
		Data    struct {
			Name                string   `json:"name"`
			ShortDescription    string   `json:"short_description"`
			AboutTheGame        string   `json:"about_the_game"`
			DetailedDescription string   `json:"detailed_description"`
			Developers          []string `json:"developers"`
			Publishers          []string `json:"publishers"`
			Website             string   `json:"website"`
			Platforms           struct {
				Windows bool `json:"windows"`
				Mac     bool `json:"mac"`
				Linux   bool `json:"linux"`
			} `json:"platforms"`
			Metacritic struct {
				Score uint32 `json:"score"`
			} `json:"metacritic"`
			Genres []struct {
				Description string `json:"description"`
			} `json:"genres"`
			ReleaseDate struct {
				ComingSoon bool   `json:"coming_soon"`
				Date       string `json:"date"`
			} `json:"release_date"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &raw); err != nil {
		return appDetailsResult{}
	}

	entry, ok := raw[gameID]
	if !ok || !entry.Success {
		return appDetailsResult{}
	}

	data := entry.Data
	aboutRaw := data.AboutTheGame
	if strings.TrimSpace(aboutRaw) == "" {
		aboutRaw = data.DetailedDescription
	}
	res := appDetailsResult{
		found:       true,
		name:        cleanGameName(data.Name),
		description: cleanDescription(data.ShortDescription),
		about:       cleanAboutHTML(aboutRaw),
		releaseDate: cleanMetaLabel(data.ReleaseDate.Date),
		comingSoon:  data.ReleaseDate.ComingSoon,
		windows:     data.Platforms.Windows,
		mac:         data.Platforms.Mac,
		linux:       data.Platforms.Linux,
		website:     cleanWebsiteURL(data.Website),
	}
	if data.Metacritic.Score > 0 && data.Metacritic.Score <= 100 {
		res.metacritic = data.Metacritic.Score
	}
	for _, g := range data.Genres {
		if label := cleanMetaLabel(g.Description); label != "" && !slices.Contains(res.genres, label) && len(res.genres) < maxMetaItems {
			res.genres = append(res.genres, label)
		}
	}
	for _, dev := range data.Developers {
		if label := cleanMetaLabel(dev); label != "" && !slices.Contains(res.developers, label) && len(res.developers) < maxMetaItems {
			res.developers = append(res.developers, label)
		}
	}
	for _, pub := range data.Publishers {
		if label := cleanMetaLabel(pub); label != "" && !slices.Contains(res.publishers, label) && len(res.publishers) < maxMetaItems {
			res.publishers = append(res.publishers, label)
		}
	}
	return res
}

func (s *Service) fetchWikidataDetails(ctx context.Context, gameID string) wikidataDetailsResult {
	if s.wikidataURL == "" || !numericIDPattern.MatchString(gameID) {
		return wikidataDetailsResult{}
	}
	query := fmt.Sprintf(
		`SELECT (MIN(?pubDate) AS ?earliest) `+
			`(GROUP_CONCAT(DISTINCT ?plat; separator=",") AS ?plats) `+
			`(GROUP_CONCAT(DISTINCT ?pubLabel; separator="|") AS ?pubs) `+
			`(GROUP_CONCAT(DISTINCT ?devLabel; separator="|") AS ?devs) `+
			`(SAMPLE(?web) AS ?web) (SAMPLE(?tw) AS ?tw) (SAMPLE(?fb) AS ?fb) `+
			`(SAMPLE(?ig) AS ?ig) (SAMPLE(?yt) AS ?yt) (SAMPLE(?rd) AS ?rd) `+
			`(SAMPLE(?tc) AS ?tc) (SAMPLE(?dc) AS ?dc) WHERE { `+
			`?item wdt:P1733 "%s" . `+
			`OPTIONAL { ?item wdt:P577 ?pubDate } `+
			`OPTIONAL { ?item wdt:P400 ?plat } `+
			`OPTIONAL { ?item wdt:P123 ?pub } `+
			`OPTIONAL { ?item wdt:P178 ?dev } `+
			`OPTIONAL { ?item wdt:P856 ?web } `+
			`OPTIONAL { ?item wdt:P2002 ?tw } `+
			`OPTIONAL { ?item wdt:P2013 ?fb } `+
			`OPTIONAL { ?item wdt:P2003 ?ig } `+
			`OPTIONAL { ?item wdt:P2397 ?yt } `+
			`OPTIONAL { ?item wdt:P3984 ?rd } `+
			`OPTIONAL { ?item wdt:P5797 ?tc } `+
			`OPTIONAL { ?item wdt:P9101 ?dc } `+
			`SERVICE wikibase:label { bd:serviceParam wikibase:language "pt-br,pt,en,mul" . ?pub rdfs:label ?pubLabel . ?dev rdfs:label ?devLabel } }`,
		gameID,
	)

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.wikidataURL+"?query="+url.QueryEscape(query), nil)
	if err != nil {
		return wikidataDetailsResult{}
	}
	req.Header.Set("Accept", "application/sparql-results+json")
	req.Header.Set("User-Agent", userAgent+"/0.8 (+https://github.com/ludragg/ludra)")

	resp, err := s.http.Do(req)
	if err != nil {
		return wikidataDetailsResult{}
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return wikidataDetailsResult{}
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxWikidataBody+1))
	if err != nil || int64(len(body)) > maxWikidataBody {
		return wikidataDetailsResult{}
	}

	var payload struct {
		Results struct {
			Bindings []map[string]struct {
				Value string `json:"value"`
			} `json:"bindings"`
		} `json:"results"`
	}
	if err := json.Unmarshal(body, &payload); err != nil || len(payload.Results.Bindings) == 0 {
		return wikidataDetailsResult{}
	}

	row := payload.Results.Bindings[0]
	val := func(key string) string {
		if cell, ok := row[key]; ok {
			return strings.TrimSpace(cell.Value)
		}
		return ""
	}

	res := wikidataDetailsResult{
		links: make(map[string]string),
	}

	if rawDate := val("earliest"); len(rawDate) >= 10 {
		if parsed, err := time.Parse("2006-01-02", rawDate[:10]); err == nil && parsed.Year() >= 1970 && parsed.Year() <= 2100 {
			res.releaseDate = parsed
			res.found = true
		}
	}

	if plats := val("plats"); plats != "" {
		res.found = true
		for _, uri := range strings.Split(plats, ",") {
			qid := uri[strings.LastIndex(uri, "/")+1:]
			if _, ok := windowsQIDs[qid]; ok {
				res.windows = true
			}
			if _, ok := macQIDs[qid]; ok {
				res.mac = true
			}
			if _, ok := linuxQIDs[qid]; ok {
				res.linux = true
			}
			if _, ok := playstationQIDs[qid]; ok {
				res.playstation = true
			}
			if _, ok := xboxQIDs[qid]; ok {
				res.xbox = true
			}
			if _, ok := switchQIDs[qid]; ok {
				res.nintendoSwitch = true
			}
		}
	}

	for _, pub := range strings.Split(val("pubs"), "|") {
		if label := cleanMetaLabel(pub); label != "" && !strings.HasPrefix(label, "Q") && !slices.Contains(res.publishers, label) && len(res.publishers) < maxMetaItems {
			res.publishers = append(res.publishers, label)
		}
	}
	for _, dev := range strings.Split(val("devs"), "|") {
		if label := cleanMetaLabel(dev); label != "" && !strings.HasPrefix(label, "Q") && !slices.Contains(res.developers, label) && len(res.developers) < maxMetaItems {
			res.developers = append(res.developers, label)
		}
	}

	if web := cleanWebsiteURL(val("web")); web != "" {
		res.website = web
		res.found = true
	}
	if handle := val("tw"); socialHandlePattern.MatchString(handle) {
		res.links["x"] = "https://x.com/" + handle
		res.found = true
	}
	if handle := val("fb"); socialHandlePattern.MatchString(handle) {
		res.links["facebook"] = "https://www.facebook.com/" + handle
		res.found = true
	}
	if handle := val("ig"); socialHandlePattern.MatchString(handle) {
		res.links["instagram"] = "https://www.instagram.com/" + handle + "/"
		res.found = true
	}
	if chanID := val("yt"); youtubeChanPattern.MatchString(chanID) {
		res.links["youtube"] = "https://www.youtube.com/channel/" + chanID
		res.found = true
	}
	if sub := val("rd"); socialHandlePattern.MatchString(sub) {
		res.links["reddit"] = "https://www.reddit.com/r/" + sub + "/"
		res.found = true
	}
	if handle := val("tc"); socialHandlePattern.MatchString(handle) {
		res.links["twitch"] = "https://www.twitch.tv/" + handle
		res.found = true
	}
	if code := val("dc"); discordCodePattern.MatchString(code) {
		res.links["discord"] = "https://discord.gg/" + code
		res.found = true
	}

	return res
}

func (s *Service) fetchCurrentPlayers(ctx context.Context, gameID string) uint32 {
	endpoint := fmt.Sprintf("%s/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=%s", s.apiURL, gameID)
	status, body, err := s.doGet(ctx, endpoint, 64<<10)
	if err != nil || status != http.StatusOK {
		return 0
	}
	var payload struct {
		Response struct {
			Result      int    `json:"result"`
			PlayerCount uint32 `json:"player_count"`
		} `json:"response"`
	}
	if err := json.Unmarshal(body, &payload); err != nil || payload.Response.Result != 1 {
		return 0
	}
	return payload.Response.PlayerCount
}

func (s *Service) fetchSimilarGames(ctx context.Context, gameID string, tagIDs []int, steamLang, country string) []Entry {
	take := min(3, len(tagIDs))
	results := s.querySimilarByTags(ctx, gameID, tagIDs[:take], steamLang, country)
	if len(results) < 3 && take > 2 {
		fallback := s.querySimilarByTags(ctx, gameID, tagIDs[:2], steamLang, country)
		if len(fallback) > len(results) {
			results = fallback
		}
	}
	return results
}

func (s *Service) querySimilarByTags(ctx context.Context, excludeID string, tagIDs []int, steamLang, country string) []Entry {
	mustMatch := make([]map[string][]int, len(tagIDs))
	for i, tag := range tagIDs {
		mustMatch[i] = map[string][]int{"tagids": {tag}}
	}
	input, err := json.Marshal(map[string]any{
		"query_name": "similar",
		"query": map[string]any{
			"start": 0,
			"count": maxSimilarGames + 4,
			"sort":  10,
			"filters": map[string]any{
				"released_only":                true,
				"content_descriptors_excluded": []int{3, 4},
				"tagids_must_match":            mustMatch,
				"type_filters":                 map[string]bool{"include_games": true},
			},
		},
		"context":      map[string]string{"language": steamLang, "country_code": country},
		"data_request": map[string]bool{"include_basic_info": false},
	})
	if err != nil {
		return nil
	}

	endpoint := s.apiURL + "/IStoreQueryService/Query/v1/?input_json=" + url.QueryEscape(string(input))
	status, body, err := s.doGet(ctx, endpoint, maxQueryBody)
	if err != nil || status != http.StatusOK {
		return nil
	}

	var payload struct {
		Response struct {
			StoreItems []struct {
				AppID   int64  `json:"appid"`
				Name    string `json:"name"`
				Visible bool   `json:"visible"`
			} `json:"store_items"`
		} `json:"response"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil
	}

	seen := map[string]struct{}{excludeID: {}}
	out := make([]Entry, 0, maxSimilarGames)
	for _, item := range payload.Response.StoreItems {
		if item.AppID <= 0 {
			continue
		}
		id := strconv.FormatInt(item.AppID, 10)
		if !numericIDPattern.MatchString(id) {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		name := cleanGameName(item.Name)
		if name == "" {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, Entry{ID: id, Name: name})
		if len(out) >= maxSimilarGames {
			break
		}
	}
	return out
}

func (s *Service) fetchSteamMedia(ctx context.Context, gameID string, relPaths []string, allowTrailerThumb bool) ([]byte, string, bool) {
	prefix := "steam/apps/" + gameID + "/"
	seen := make(map[string]struct{}, len(relPaths))
	for _, rel := range relPaths {
		valid := isValidSteamAssetPath(prefix, rel)
		if allowTrailerThumb {
			valid = isValidTrailerThumbPath(rel)
		}
		if !valid {
			continue
		}
		if _, dup := seen[rel]; dup {
			continue
		}
		seen[rel] = struct{}{}
		target := fmt.Sprintf("%s/%s", s.assetsURL, rel)
		minBytes := minCoverBytes
		if allowTrailerThumb {
			minBytes = 1024
		}
		status, body, err := s.doGet(ctx, target, maxMediaBytes)
		if err != nil || status != http.StatusOK || len(body) < minBytes {
			continue
		}
		mime := http.DetectContentType(body)
		if mime != "image/jpeg" && mime != "image/png" && mime != "image/webp" {
			continue
		}
		return body, mime, true
	}
	return nil, "", false
}

func resolveReleaseDate(reviewLang string, appInfo appDetailsResult, steamReleaseUnix int64, wikiDate time.Time) string {
	if appInfo.comingSoon && appInfo.releaseDate != "" {
		return appInfo.releaseDate
	}
	if !wikiDate.IsZero() {
		return formatLocalizedDate(wikiDate, reviewLang)
	}
	if steamReleaseUnix > 0 {
		return formatLocalizedDate(time.Unix(steamReleaseUnix, 0).UTC(), reviewLang)
	}
	return appInfo.releaseDate
}

func formatLocalizedDate(date time.Time, reviewLang string) string {
	m := int(date.Month())
	if m < 1 || m > 12 {
		return date.Format("2006-01-02")
	}
	if reviewLang == "pt" {
		return fmt.Sprintf("%d de %s de %d", date.Day(), ptMonths[m], date.Year())
	}
	return fmt.Sprintf("%s %d, %d", enMonths[m], date.Day(), date.Year())
}

func mergeGenres(steamGenres []string, tagIDs []int, reviewLang string) []string {
	langIdx := 1
	if reviewLang == "pt" {
		langIdx = 0
	}
	out := make([]string, 0, maxGenres)
	seen := make(map[string]struct{}, maxGenres)
	add := func(label string) {
		if len(out) >= maxGenres {
			return
		}
		key := strings.ToLower(strings.TrimSpace(label))
		if key == "" {
			return
		}
		if _, dup := seen[key]; dup {
			return
		}
		seen[key] = struct{}{}
		out = append(out, label)
	}

	var deferred []string
	for _, g := range steamGenres {
		lower := strings.ToLower(g)
		if lower == "gratuitos para jogar" || lower == "free to play" || lower == "acesso antecipado" || lower == "early access" {
			deferred = append(deferred, g)
			continue
		}
		add(g)
	}
	for _, tagID := range tagIDs {
		if pair, ok := steamGenreTags[tagID]; ok {
			add(pair[langIdx])
		}
	}
	for _, g := range deferred {
		add(g)
	}
	return out
}

func pickWebsite(steamWeb, wikiWeb string) string {
	if strings.HasPrefix(steamWeb, "https://") {
		return steamWeb
	}
	if strings.HasPrefix(wikiWeb, "https://") {
		return wikiWeb
	}
	if steamWeb != "" {
		return steamWeb
	}
	return wikiWeb
}

func mergeLinks(website, storeURL string, steamLinks, wikiLinks map[string]string) []Link {
	out := make([]Link, 0, 10)
	if website != "" {
		out = append(out, Link{Kind: "website", URL: website})
	}
	if storeURL != "" {
		out = append(out, Link{Kind: "steam", URL: storeURL})
	}
	for _, kind := range socialKindOrder {
		if target := steamLinks[kind]; target != "" {
			out = append(out, Link{Kind: kind, URL: target})
		} else if target := wikiLinks[kind]; target != "" {
			out = append(out, Link{Kind: kind, URL: target})
		}
	}
	return out
}

func sanitizeSocialLink(raw string) (string, string, bool) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || utf8.RuneCountInString(trimmed) > maxWebsiteLen {
		return "", "", false
	}
	if strings.ContainsFunc(trimmed, func(r rune) bool {
		return unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r)
	}) {
		return "", "", false
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.User != nil {
		return "", "", false
	}
	if parsed.Scheme != "https" && parsed.Scheme != "http" {
		return "", "", false
	}
	host := strings.ToLower(strings.TrimPrefix(parsed.Hostname(), "www."))
	path := strings.TrimRight(parsed.EscapedPath(), "/")
	if path == "" {
		return "", "", false
	}

	var kind string
	canonicalHost := host
	switch host {
	case "facebook.com", "fb.com":
		kind = "facebook"
		canonicalHost = "www.facebook.com"
	case "x.com", "twitter.com":
		kind = "x"
		canonicalHost = "x.com"
	case "instagram.com":
		kind = "instagram"
		canonicalHost = "www.instagram.com"
	case "youtube.com":
		kind = "youtube"
		canonicalHost = "www.youtube.com"
	case "reddit.com":
		kind = "reddit"
		canonicalHost = "www.reddit.com"
	case "twitch.tv":
		kind = "twitch"
		canonicalHost = "www.twitch.tv"
	case "discord.gg":
		code := strings.TrimPrefix(path, "/")
		if !discordCodePattern.MatchString(code) {
			return "", "", false
		}
		return "discord", "https://discord.gg/" + code, true
	case "discord.com":
		if !strings.HasPrefix(path, "/invite/") {
			return "", "", false
		}
		code := strings.TrimPrefix(path, "/invite/")
		if !discordCodePattern.MatchString(code) {
			return "", "", false
		}
		return "discord", "https://discord.com/invite/" + code, true
	case "tiktok.com":
		kind = "tiktok"
		canonicalHost = "www.tiktok.com"
	default:
		return "", "", false
	}

	clean := &url.URL{
		Scheme: "https",
		Host:   canonicalHost,
		Path:   parsed.Path,
	}
	return kind, clean.String(), true
}

func cleanAboutHTML(raw string) string {
	if strings.TrimSpace(raw) == "" {
		return ""
	}
	text := htmlDropBlockRe.ReplaceAllString(raw, "\n")
	text = htmlBreakRe.ReplaceAllString(text, "\n")
	text = htmlTagRe.ReplaceAllString(text, " ")
	text = html.UnescapeString(text)
	text = strings.Map(func(r rune) rune {
		if r == '\n' {
			return r
		}
		if (unicode.IsControl(r) && !unicode.IsSpace(r)) || unicode.Is(unicode.Bidi_Control, r) {
			return -1
		}
		return r
	}, text)

	lines := strings.Split(text, "\n")
	paragraphs := make([]string, 0, len(lines))
	totalRunes := 0
	for _, rawLine := range lines {
		line := strings.Join(strings.Fields(rawLine), " ")
		if line == "" {
			continue
		}
		if len(paragraphs) > 0 && paragraphs[len(paragraphs)-1] == line {
			continue
		}
		lineRunes := utf8.RuneCountInString(line)
		sep := 0
		if len(paragraphs) > 0 {
			sep = 2
		}
		if totalRunes+sep+lineRunes > maxAboutLen {
			remaining := maxAboutLen - totalRunes - sep
			if remaining > 60 {
				runes := []rune(line)
				trimmed := strings.TrimSpace(string(runes[:remaining]))
				if cut := strings.LastIndex(trimmed, " "); cut > 40 {
					trimmed = trimmed[:cut]
				}
				paragraphs = append(paragraphs, trimmed+"…")
			}
			break
		}
		paragraphs = append(paragraphs, line)
		totalRunes += sep + lineRunes
	}
	return strings.Join(paragraphs, "\n\n")
}

func resolveSteamAssetPaths(gameID, format string, files []string) []string {
	prefix := "steam/apps/" + gameID + "/"
	if !strings.HasPrefix(format, prefix) || !strings.Contains(format, "${FILENAME}") {
		return nil
	}
	baseFormat, _, _ := strings.Cut(format, "?")
	out := make([]string, 0, len(files))
	for _, file := range files {
		cleanFile, _, _ := strings.Cut(strings.TrimSpace(file), "?")
		if cleanFile == "" || strings.Contains(cleanFile, "..") || strings.HasPrefix(cleanFile, "/") || !assetFilePattern.MatchString(cleanFile) {
			continue
		}
		resolved := strings.Replace(baseFormat, "${FILENAME}", cleanFile, 1)
		if isValidSteamAssetPath(prefix, resolved) && !slices.Contains(out, resolved) {
			out = append(out, resolved)
		}
	}
	return out
}

func isValidSteamAssetPath(prefix, path string) bool {
	return path != "" &&
		strings.HasPrefix(path, prefix) &&
		!strings.Contains(path, "..") &&
		!strings.HasPrefix(path, "/") &&
		assetFilePattern.MatchString(path)
}

func normalizeLocale(locale string) (steamLang, country, reviewLang string) {
	if strings.HasPrefix(strings.ToLower(strings.TrimSpace(locale)), "pt") {
		return "brazilian", "BR", "pt"
	}
	return "english", "US", "en"
}

func cleanDescription(raw string) string {
	unescaped := html.UnescapeString(raw)
	filtered := strings.Map(func(r rune) rune {
		if (unicode.IsControl(r) && !unicode.IsSpace(r)) || unicode.Is(unicode.Bidi_Control, r) {
			return -1
		}
		return r
	}, unescaped)
	cleaned := strings.Join(strings.Fields(filtered), " ")
	if utf8.RuneCountInString(cleaned) > maxDescriptionLen {
		runes := []rune(cleaned)
		return string(runes[:maxDescriptionLen])
	}
	return cleaned
}

func cleanMetaLabel(raw string) string {
	unescaped := html.UnescapeString(raw)
	cleaned, ok := cleanText(unescaped, maxMetaLabelLen)
	if !ok {
		return ""
	}
	return cleaned
}

func cleanWebsiteURL(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || utf8.RuneCountInString(trimmed) > maxWebsiteLen {
		return ""
	}
	if strings.ContainsFunc(trimmed, func(r rune) bool {
		return unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r)
	}) {
		return ""
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.User != nil {
		return ""
	}
	if parsed.Scheme != "https" && parsed.Scheme != "http" {
		return ""
	}
	host := parsed.Hostname()
	if host == "" || !strings.Contains(host, ".") {
		return ""
	}
	if _, err := netip.ParseAddr(host); err == nil {
		return ""
	}
	return parsed.String()
}

func cloneDetails(d *Details) *Details {
	if d == nil {
		return nil
	}
	cp := *d
	cp.Genres = slices.Clone(d.Genres)
	cp.Developers = slices.Clone(d.Developers)
	cp.Publishers = slices.Clone(d.Publishers)
	cp.Links = slices.Clone(d.Links)
	cp.Trailers = slices.Clone(d.Trailers)
	cp.Similar = slices.Clone(d.Similar)
	if d.ReviewsAll != nil {
		r := *d.ReviewsAll
		cp.ReviewsAll = &r
	}
	if d.ReviewsLanguage != nil {
		r := *d.ReviewsLanguage
		cp.ReviewsLanguage = &r
	}
	return &cp
}
