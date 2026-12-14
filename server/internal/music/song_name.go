package music

import (
	"regexp"
	"slices"
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

var (
	bracketed    = regexp.MustCompile(`\[[^\]]*\]|\{[^}]*\}|@\S+`)
	noiseParens  = regexp.MustCompile(`(?i)\([^)]*(official|oficial|video|vídeo|clipe|audio|áudio|lyric|letra|4k|\bhd\b|visualizer|remaster|dvd|ao vivo|\blive\b|feat|\bft\b|\bpart\b)[^)]*\)`)
	trailingShow = regexp.MustCompile(`(?i)\s[-–—]\s(dvd|ao vivo)\b.*$`)
	noiseWords   = regexp.MustCompile(`(?i)\b(official|oficial)\s+(music\s+)?(video|vídeo|audio|áudio)\b|\bclipe\s+oficial\b|\bv[ií]deo\s+oficial\b`)
	featured     = regexp.MustCompile(`(?i)\s(feat\.?|ft\.?|part\.)\s.*$`)
	titleCut     = regexp.MustCompile(`\s[|｜]\s|\s//\s`)
	titleDash    = regexp.MustCompile(`\s[-–—]\s`)
	channelNoise = regexp.MustCompile(`(?i)\s*-\s*topic$|vevo$|\s+(oficial|official)$`)
)

type songName struct {
	artist string
	track  string
}

func songNames(title, author string) []songName {
	channel := strings.TrimSpace(channelNoise.ReplaceAllString(author, ""))
	title = bracketed.ReplaceAllString(title, " ")
	title = noiseParens.ReplaceAllString(title, " ")
	title = titleCut.Split(title, 2)[0]
	title = trailingShow.ReplaceAllString(title, " ")
	title = noiseWords.ReplaceAllString(title, " ")

	parts := titleDash.Split(title, 3)
	if len(parts) < 2 {
		return []songName{{artist: channel, track: tidy(title)}}
	}
	left, right := tidy(parts[0]), tidy(parts[1])
	straight := songName{artist: left, track: right}
	swapped := songName{artist: right, track: left}
	if fold(right) == fold(channel) {
		return []songName{swapped, straight}
	}
	return []songName{straight, swapped}
}

func tidy(value string) string {
	value = featured.ReplaceAllString(value, "")
	value = strings.Map(func(r rune) rune {
		if unicode.IsSymbol(r) && r != '+' && r != '$' {
			return ' '
		}
		return r
	}, value)
	return strings.Trim(strings.Join(strings.Fields(value), " "), ` "'-–—`)
}

func fold(value string) string {
	var out strings.Builder
	for _, r := range norm.NFD.String(strings.ToLower(value)) {
		switch {
		case unicode.Is(unicode.Mn, r), r == '\'', r == '’':
		case unicode.IsLetter(r), unicode.IsNumber(r):
			out.WriteRune(r)
		default:
			out.WriteByte(' ')
		}
	}
	return strings.Join(strings.Fields(out.String()), " ")
}

func matches(entry lyricsEntry, attempts []songName) (title bool, artist bool) {
	name := " " + fold(entry.TrackName) + " "
	singers := strings.Fields(fold(entry.ArtistName))
	for _, attempt := range attempts {
		track := fold(attempt.track)
		if track == "" || !strings.Contains(name, " "+track+" ") {
			continue
		}
		title = true
		for _, word := range strings.Fields(fold(attempt.artist)) {
			if len(word) >= 3 && slices.Contains(singers, word) {
				return true, true
			}
		}
	}
	return title, false
}
