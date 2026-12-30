package gamepage

import (
	"context"
	"encoding/xml"
	"fmt"
	"math"
	"net/http"
	"path"
	"regexp"
	"strconv"
	"strings"
	"time"

	"ludra/internal/failure"
)

const (
	maxTrailers                 = 4
	maxManifestBytes            = 128 << 10
	maxTrailerSegmentBytes      = 4 << 20
	maxAudioSegmentBytes        = 1 << 20
	maxTrailerSegments          = 120
	maxTrailerEntries           = 96
	maxTrailerSegmentCacheBytes = 48 << 20
	trailerCacheTTL             = 1 * time.Hour
	trailerMissTTL              = 5 * time.Minute
	trailerSegmentCacheTTL      = 15 * time.Minute
	trailerPrewarmTimeout       = 8 * time.Second
)

var (
	ErrTrailerNotFound  = failure.New(failure.NotFound, "game trailer not found")
	trailerThumbPattern = regexp.MustCompile(`^steam/apps/[1-9][0-9]{0,11}/[a-zA-Z0-9._/-]+$`)
	isoDurationPattern  = regexp.MustCompile(`^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$`)
)

type Trailer struct {
	Name string
}

type TrailerMeta struct {
	VideoMime    string
	AudioMime    string
	DurationMS   uint32
	SegmentMS    uint32
	SegmentCount uint32
	FallbackMP4  bool
}

type trailerAssetPaths struct {
	thumbs    []string
	dashPath  string
	microPath string
}

type trailerManifest struct {
	meta               TrailerMeta
	baseDir            string
	videoInitPath      string
	videoMediaTemplate string
	videoRepID         string
	audioInitPath      string
	audioMediaTemplate string
	audioRepID         string
	startNumber        int
	microPath          string
}

type trailerManifestCacheEntry struct {
	manifest  *trailerManifest
	missing   bool
	expiresAt time.Time
}

type trailerSegmentCacheEntry struct {
	data      []byte
	storedAt  time.Time
	expiresAt time.Time
}

type inflightBytes struct {
	done chan struct{}
	data []byte
	err  error
}

type inflightManifest struct {
	done     chan struct{}
	manifest *trailerManifest
	err      error
}

func (s *Service) TrailerMeta(ctx context.Context, rawID string, index int) (*TrailerMeta, error) {
	manifest, err := s.loadTrailerManifest(ctx, rawID, index)
	if err != nil {
		return nil, err
	}
	s.prewarmTrailerStart(strings.TrimSpace(rawID), manifest)
	meta := manifest.meta
	return &meta, nil
}

func (s *Service) TrailerSegment(ctx context.Context, rawID string, index int, track string, segment int) ([]byte, error) {
	manifest, err := s.loadTrailerManifest(ctx, rawID, index)
	if err != nil {
		return nil, err
	}
	gameID := strings.TrimSpace(rawID)
	relPath, limit, err := resolveTrailerRequest(gameID, manifest, track, segment)
	if err != nil {
		return nil, err
	}

	body, err := s.fetchTrailerBytes(ctx, relPath, limit)
	if err != nil {
		return nil, err
	}
	if track == "video" && segment >= 1 && segment < int(manifest.meta.SegmentCount) {
		s.prefetchTrailerSegmentPair(gameID, manifest, segment+1)
	}
	return body, nil
}

func resolveTrailerRequest(gameID string, manifest *trailerManifest, track string, segment int) (string, int64, error) {
	prefix := gameID + "/"
	var relPath string
	var limit int64 = maxTrailerSegmentBytes
	var err error

	switch track {
	case "micro":
		if !manifest.meta.FallbackMP4 || manifest.microPath == "" || segment != 0 {
			return "", 0, ErrTrailerNotFound
		}
		relPath = manifest.microPath
	case "video":
		if manifest.meta.FallbackMP4 || manifest.videoInitPath == "" {
			return "", 0, ErrTrailerNotFound
		}
		relPath, err = resolveSegmentPath(manifest.baseDir, manifest.videoInitPath, manifest.videoMediaTemplate, manifest.videoRepID, manifest.startNumber, int(manifest.meta.SegmentCount), segment)
		if err != nil {
			return "", 0, err
		}
	case "audio":
		if manifest.meta.FallbackMP4 || manifest.audioInitPath == "" {
			return "", 0, ErrTrailerNotFound
		}
		limit = maxAudioSegmentBytes
		relPath, err = resolveSegmentPath(manifest.baseDir, manifest.audioInitPath, manifest.audioMediaTemplate, manifest.audioRepID, manifest.startNumber, int(manifest.meta.SegmentCount), segment)
		if err != nil {
			return "", 0, err
		}
	default:
		return "", 0, ErrTrailerNotFound
	}

	if !isValidTrailerRelPath(prefix, relPath) {
		return "", 0, ErrTrailerNotFound
	}
	return relPath, limit, nil
}

func (s *Service) fetchTrailerBytes(ctx context.Context, relPath string, limit int64) ([]byte, error) {
	now := s.now()
	s.mu.Lock()
	if cached, found := s.trailerSegs[relPath]; found && now.Before(cached.expiresAt) {
		s.mu.Unlock()
		return cached.data, nil
	}
	if existing, busy := s.trailerInflight[relPath]; busy {
		s.mu.Unlock()
		select {
		case <-existing.done:
			return existing.data, existing.err
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	call := &inflightBytes{done: make(chan struct{})}
	s.trailerInflight[relPath] = call
	s.mu.Unlock()

	fetchCtx, cancel := context.WithTimeout(context.Background(), httpTimeout)
	defer cancel()

	status, body, err := s.doGet(fetchCtx, fmt.Sprintf("%s/%s", s.videoURL, relPath), limit)
	if err != nil || status != http.StatusOK || len(body) == 0 {
		call.err = ErrTrailerNotFound
		s.mu.Lock()
		delete(s.trailerInflight, relPath)
		s.mu.Unlock()
		close(call.done)
		return nil, ErrTrailerNotFound
	}

	call.data = body
	storedAt := s.now()
	s.mu.Lock()
	delete(s.trailerInflight, relPath)
	s.storeTrailerSegmentLocked(relPath, body, storedAt)
	s.mu.Unlock()
	close(call.done)
	return body, nil
}

func (s *Service) storeTrailerSegmentLocked(relPath string, data []byte, now time.Time) {
	size := int64(len(data))
	if size > maxTrailerSegmentCacheBytes/2 {
		return
	}
	if prev, exists := s.trailerSegs[relPath]; exists {
		s.trailerSegBytes -= int64(len(prev.data))
		delete(s.trailerSegs, relPath)
	}
	for k, v := range s.trailerSegs {
		if now.After(v.expiresAt) {
			s.trailerSegBytes -= int64(len(v.data))
			delete(s.trailerSegs, k)
		}
	}
	for s.trailerSegBytes+size > maxTrailerSegmentCacheBytes && len(s.trailerSegs) > 0 {
		var oldestKey string
		var oldestAt time.Time
		for k, v := range s.trailerSegs {
			if oldestKey == "" || v.storedAt.Before(oldestAt) {
				oldestKey = k
				oldestAt = v.storedAt
			}
		}
		if oldestKey == "" {
			break
		}
		s.trailerSegBytes -= int64(len(s.trailerSegs[oldestKey].data))
		delete(s.trailerSegs, oldestKey)
	}
	s.trailerSegs[relPath] = trailerSegmentCacheEntry{
		data:      data,
		storedAt:  now,
		expiresAt: now.Add(trailerSegmentCacheTTL),
	}
	s.trailerSegBytes += size
}

func (s *Service) isTrailerSegmentWarm(relPath string) bool {
	now := s.now()
	s.mu.Lock()
	defer s.mu.Unlock()
	if cached, found := s.trailerSegs[relPath]; found && now.Before(cached.expiresAt) {
		return true
	}
	_, busy := s.trailerInflight[relPath]
	return busy
}

func (s *Service) prefetchTrailerRelPath(relPath string, limit int64) {
	if relPath == "" || s.isTrailerSegmentWarm(relPath) {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), trailerPrewarmTimeout)
		defer cancel()
		_, _ = s.fetchTrailerBytes(ctx, relPath, limit)
	}()
}

func (s *Service) prewarmTrailer(gameID string, index int) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), trailerPrewarmTimeout)
		defer cancel()
		manifest, err := s.loadTrailerManifest(ctx, gameID, index)
		if err != nil || manifest == nil {
			return
		}
		s.prewarmTrailerStart(gameID, manifest)
	}()
}

func (s *Service) prewarmTrailerStart(gameID string, manifest *trailerManifest) {
	if manifest == nil {
		return
	}
	if manifest.meta.FallbackMP4 {
		if rel, limit, err := resolveTrailerRequest(gameID, manifest, "micro", 0); err == nil {
			s.prefetchTrailerRelPath(rel, limit)
		}
		return
	}
	for _, seg := range []int{0, 1} {
		if rel, limit, err := resolveTrailerRequest(gameID, manifest, "video", seg); err == nil {
			s.prefetchTrailerRelPath(rel, limit)
		}
		if manifest.audioInitPath != "" {
			if rel, limit, err := resolveTrailerRequest(gameID, manifest, "audio", seg); err == nil {
				s.prefetchTrailerRelPath(rel, limit)
			}
		}
	}
}

func (s *Service) prefetchTrailerSegmentPair(gameID string, manifest *trailerManifest, segment int) {
	if manifest == nil || manifest.meta.FallbackMP4 || segment < 1 || segment > int(manifest.meta.SegmentCount) {
		return
	}
	if rel, limit, err := resolveTrailerRequest(gameID, manifest, "video", segment); err == nil {
		s.prefetchTrailerRelPath(rel, limit)
	}
	if manifest.audioInitPath != "" {
		if rel, limit, err := resolveTrailerRequest(gameID, manifest, "audio", segment); err == nil {
			s.prefetchTrailerRelPath(rel, limit)
		}
	}
}

func (s *Service) loadTrailerManifest(ctx context.Context, rawID string, index int) (*trailerManifest, error) {
	gameID := strings.TrimSpace(rawID)
	if !numericIDPattern.MatchString(gameID) || index < 0 || index >= maxTrailers {
		return nil, ErrTrailerNotFound
	}

	cacheKey := fmt.Sprintf("%s:%d", gameID, index)
	now := s.now()

	s.mu.Lock()
	if cached, found := s.trailers[cacheKey]; found && now.Before(cached.expiresAt) {
		s.mu.Unlock()
		if cached.missing || cached.manifest == nil {
			return nil, ErrTrailerNotFound
		}
		return cached.manifest, nil
	}
	if existing, busy := s.manifestInflight[cacheKey]; busy {
		s.mu.Unlock()
		select {
		case <-existing.done:
			return existing.manifest, existing.err
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	call := &inflightManifest{done: make(chan struct{})}
	s.manifestInflight[cacheKey] = call
	s.mu.Unlock()

	fetchCtx, cancel := context.WithTimeout(context.Background(), httpTimeout)
	defer cancel()

	paths, found := s.cachedMediaPaths(gameID, now)
	if !found {
		if _, err := s.Details(fetchCtx, gameID, "en"); err == nil {
			paths, _ = s.cachedMediaPaths(gameID, s.now())
		}
	}

	var manifest *trailerManifest
	if index < len(paths.trailers) {
		manifest = s.resolveTrailerManifest(fetchCtx, gameID, paths.trailers[index])
	}

	storedAt := s.now()
	s.mu.Lock()
	delete(s.manifestInflight, cacheKey)
	if len(s.trailers) >= maxTrailerEntries {
		for k, v := range s.trailers {
			if storedAt.After(v.expiresAt) || len(s.trailers) >= maxTrailerEntries {
				delete(s.trailers, k)
			}
		}
	}
	if manifest == nil {
		s.trailers[cacheKey] = trailerManifestCacheEntry{
			missing:   true,
			expiresAt: storedAt.Add(trailerMissTTL),
		}
		call.err = ErrTrailerNotFound
		s.mu.Unlock()
		close(call.done)
		return nil, ErrTrailerNotFound
	}
	s.trailers[cacheKey] = trailerManifestCacheEntry{
		manifest:  manifest,
		expiresAt: storedAt.Add(trailerCacheTTL),
	}
	call.manifest = manifest
	s.mu.Unlock()
	close(call.done)
	return manifest, nil
}

func (s *Service) resolveTrailerManifest(ctx context.Context, gameID string, asset trailerAssetPaths) *trailerManifest {
	prefix := gameID + "/"
	if isValidTrailerRelPath(prefix, asset.dashPath) {
		status, body, err := s.doGet(ctx, fmt.Sprintf("%s/%s", s.videoURL, asset.dashPath), maxManifestBytes)
		if err == nil && status == http.StatusOK {
			if parsed := parseDashManifest(gameID, asset.dashPath, body); parsed != nil {
				parsed.microPath = asset.microPath
				return parsed
			}
		}
	}
	if isValidTrailerRelPath(prefix, asset.microPath) {
		return &trailerManifest{
			meta: TrailerMeta{
				VideoMime:   "video/mp4",
				FallbackMP4: true,
			},
			microPath: asset.microPath,
		}
	}
	return nil
}

func parseDashManifest(gameID, dashPath string, raw []byte) *trailerManifest {
	type segmentTemplateXML struct {
		Timescale      uint64 `xml:"timescale,attr"`
		Duration       uint64 `xml:"duration,attr"`
		Initialization string `xml:"initialization,attr"`
		Media          string `xml:"media,attr"`
		StartNumber    int    `xml:"startNumber,attr"`
	}
	type representationXML struct {
		ID              string              `xml:"id,attr"`
		MimeType        string              `xml:"mimeType,attr"`
		Codecs          string              `xml:"codecs,attr"`
		Height          int                 `xml:"height,attr"`
		SegmentTemplate *segmentTemplateXML `xml:"SegmentTemplate"`
	}
	type adaptationSetXML struct {
		ContentType     string              `xml:"contentType,attr"`
		MimeType        string              `xml:"mimeType,attr"`
		SegmentTemplate *segmentTemplateXML `xml:"SegmentTemplate"`
		Representations []representationXML `xml:"Representation"`
	}
	type mpdXML struct {
		Duration string `xml:"mediaPresentationDuration,attr"`
		Periods  []struct {
			AdaptationSets []adaptationSetXML `xml:"AdaptationSet"`
		} `xml:"Period"`
	}

	var doc mpdXML
	if err := xml.Unmarshal(raw, &doc); err != nil || len(doc.Periods) == 0 {
		return nil
	}
	durationMS := parseISODurationMS(doc.Duration)
	if durationMS == 0 {
		return nil
	}

	var bestVideo *representationXML
	var bestVideoTmpl *segmentTemplateXML
	var bestAudio *representationXML
	var bestAudioTmpl *segmentTemplateXML

	for _, set := range doc.Periods[0].AdaptationSets {
		kind := strings.ToLower(strings.TrimSpace(set.ContentType))
		if kind == "" {
			if strings.HasPrefix(set.MimeType, "video/") {
				kind = "video"
			} else if strings.HasPrefix(set.MimeType, "audio/") {
				kind = "audio"
			}
		}
		for i := range set.Representations {
			rep := &set.Representations[i]
			tmpl := rep.SegmentTemplate
			if tmpl == nil {
				tmpl = set.SegmentTemplate
			}
			if tmpl == nil || tmpl.Timescale == 0 || tmpl.Duration == 0 || tmpl.Initialization == "" || tmpl.Media == "" {
				continue
			}
			if rep.ID == "" || rep.Codecs == "" {
				continue
			}
			switch kind {
			case "video":
				if !strings.HasPrefix(rep.MimeType, "video/mp4") {
					continue
				}
				if bestVideo == nil || isBetterVideoRep(rep.Height, bestVideo.Height) {
					bestVideo = rep
					bestVideoTmpl = tmpl
				}
			case "audio":
				if !strings.HasPrefix(rep.MimeType, "audio/mp4") {
					continue
				}
				if bestAudio == nil {
					bestAudio = rep
					bestAudioTmpl = tmpl
				}
			}
		}
	}

	if bestVideo == nil || bestVideoTmpl == nil {
		return nil
	}

	segmentMS := uint32((bestVideoTmpl.Duration * 1000) / bestVideoTmpl.Timescale)
	if segmentMS == 0 {
		return nil
	}
	segmentCount := uint32(math.Ceil(float64(durationMS) / float64(segmentMS)))
	if segmentCount == 0 {
		segmentCount = 1
	}
	if segmentCount > maxTrailerSegments {
		segmentCount = maxTrailerSegments
	}

	startNumber := bestVideoTmpl.StartNumber
	if startNumber <= 0 {
		startNumber = 1
	}

	baseDir := path.Dir(dashPath)
	prefix := gameID + "/"
	if !isValidTrailerRelPath(prefix, baseDir+"/x") {
		return nil
	}

	result := &trailerManifest{
		meta: TrailerMeta{
			VideoMime:    fmt.Sprintf(`%s; codecs="%s"`, bestVideo.MimeType, bestVideo.Codecs),
			DurationMS:   durationMS,
			SegmentMS:    segmentMS,
			SegmentCount: segmentCount,
		},
		baseDir:            baseDir,
		videoInitPath:      bestVideoTmpl.Initialization,
		videoMediaTemplate: bestVideoTmpl.Media,
		videoRepID:         bestVideo.ID,
		startNumber:        startNumber,
	}

	if bestAudio != nil && bestAudioTmpl != nil {
		result.meta.AudioMime = fmt.Sprintf(`%s; codecs="%s"`, bestAudio.MimeType, bestAudio.Codecs)
		result.audioInitPath = bestAudioTmpl.Initialization
		result.audioMediaTemplate = bestAudioTmpl.Media
		result.audioRepID = bestAudio.ID
	}

	if _, err := resolveSegmentPath(result.baseDir, result.videoInitPath, result.videoMediaTemplate, result.videoRepID, result.startNumber, int(segmentCount), 0); err != nil {
		return nil
	}
	return result
}

func isBetterVideoRep(candidateHeight, currentHeight int) bool {
	if candidateHeight <= 720 && currentHeight > 720 {
		return true
	}
	if candidateHeight > 720 && currentHeight <= 720 {
		return false
	}
	if candidateHeight <= 720 {
		return candidateHeight > currentHeight
	}
	return candidateHeight < currentHeight
}

func resolveSegmentPath(baseDir, initTmpl, mediaTmpl, repID string, startNumber, segmentCount, segment int) (string, error) {
	if segment < 0 || segment > segmentCount {
		return "", ErrTrailerNotFound
	}
	var raw string
	if segment == 0 {
		raw = strings.ReplaceAll(initTmpl, "$RepresentationID$", repID)
	} else {
		num := startNumber + segment - 1
		raw = strings.ReplaceAll(mediaTmpl, "$RepresentationID$", repID)
		raw = replaceDashNumber(raw, num)
	}
	if raw == "" || strings.Contains(raw, "$") || strings.Contains(raw, "..") || strings.HasPrefix(raw, "/") {
		return "", ErrTrailerNotFound
	}
	joined := path.Clean(baseDir + "/" + raw)
	if !strings.HasPrefix(joined, baseDir+"/") || !assetFilePattern.MatchString(joined) {
		return "", ErrTrailerNotFound
	}
	return joined, nil
}

func replaceDashNumber(template string, number int) string {
	if strings.Contains(template, "$Number$") {
		return strings.ReplaceAll(template, "$Number$", strconv.Itoa(number))
	}
	start := strings.Index(template, "$Number%0")
	if start < 0 {
		return template
	}
	end := strings.Index(template[start+1:], "$")
	if end < 0 {
		return template
	}
	token := template[start : start+end+2]
	widthStr := strings.TrimSuffix(strings.TrimPrefix(token, "$Number%0"), "d$")
	width, err := strconv.Atoi(widthStr)
	if err != nil || width < 1 || width > 10 {
		return template
	}
	formatted := fmt.Sprintf("%0*d", width, number)
	return strings.ReplaceAll(template, token, formatted)
}

func parseISODurationMS(raw string) uint32 {
	matches := isoDurationPattern.FindStringSubmatch(strings.TrimSpace(raw))
	if len(matches) != 4 {
		return 0
	}
	var totalSeconds float64
	if matches[1] != "" {
		h, _ := strconv.Atoi(matches[1])
		totalSeconds += float64(h) * 3600
	}
	if matches[2] != "" {
		m, _ := strconv.Atoi(matches[2])
		totalSeconds += float64(m) * 60
	}
	if matches[3] != "" {
		s, _ := strconv.ParseFloat(matches[3], 64)
		totalSeconds += s
	}
	if totalSeconds <= 0 || totalSeconds > 3600 {
		return 0
	}
	return uint32(math.Round(totalSeconds * 1000))
}

func resolveTrailerThumbPaths(format string, files []string) []string {
	if !strings.HasPrefix(format, "steam/apps/") || !strings.Contains(format, "${FILENAME}") {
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
		if isValidTrailerThumbPath(resolved) {
			out = append(out, resolved)
		}
	}
	return out
}

func isValidTrailerThumbPath(pathStr string) bool {
	return pathStr != "" &&
		!strings.Contains(pathStr, "..") &&
		trailerThumbPattern.MatchString(pathStr)
}

func isValidTrailerRelPath(prefix, pathStr string) bool {
	return pathStr != "" &&
		strings.HasPrefix(pathStr, prefix) &&
		!strings.Contains(pathStr, "..") &&
		!strings.HasPrefix(pathStr, "/") &&
		assetFilePattern.MatchString(pathStr)
}
