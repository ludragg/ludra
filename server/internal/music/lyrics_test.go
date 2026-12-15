package music

import (
	"slices"
	"testing"
)

func TestSongNames(t *testing.T) {
	cases := []struct {
		title, author, artist, track string
	}{
		{"Shakira - Hips Don't Lie (featuring Wyclef Jean) (Official 4K Video) ft. Wyclef Jean", "Shakira", "Shakira", "Hips Don't Lie"},
		{"Numb (Official Music Video) [4K UPGRADE] – Linkin Park", "Linkin Park", "Linkin Park", "Numb"},
		{"Henrique e Juliano - LIBERDADE PROVISÓRIA - DVD Ao Vivo No Ibirapuera", "Henrique e Juliano", "Henrique e Juliano", "LIBERDADE PROVISÓRIA"},
		{"Jorge & Mateus - Os Anjos Cantam (LyricVideo) [Álbum Os Anjos Cantam]", "Jorge & Mateus Oficial", "Jorge & Mateus", "Os Anjos Cantam"},
		{"MATUÊ - QUER VOAR 🩸", "30PRAUM", "MATUÊ", "QUER VOAR"},
		{"Oceano", "Djavan - Topic", "Djavan", "Oceano"},
	}
	for _, c := range cases {
		got := songNames(c.title, c.author)[0]
		if got.artist != c.artist || got.track != c.track {
			t.Errorf("%q: got %q / %q", c.title, got.artist, got.track)
		}
	}
}

func TestPickLyrics(t *testing.T) {
	attempts := songNames("Djavan - Oceano", "DjavanOficial")
	entries := []lyricsEntry{
		{TrackName: "Oceano", ArtistName: "Someone Else", Duration: 200, PlainLyrics: "wrong"},
		{TrackName: "Oceano", ArtistName: "Djavan", Duration: 320, SyncedLyrics: "[00:01.00]live"},
		{TrackName: "Oceano", ArtistName: "Djavan", Duration: 299, SyncedLyrics: "[00:02.50]second\n[00:01.00]first", PlainLyrics: "first\nsecond"},
	}

	synced := pickLyrics(entries, attempts, 298)
	want := []LyricsLine{{StartMs: 1000, Text: "first"}, {StartMs: 2500, Text: "second"}}
	if !synced.Synced || !slices.Equal(synced.Lines, want) {
		t.Fatalf("synced: %+v", synced)
	}

	plain := pickLyrics(entries, attempts, 260)
	if plain.Synced || len(plain.Lines) == 0 || plain.Lines[len(plain.Lines)-1].StartMs == 0 {
		t.Fatalf("plain: %+v", plain)
	}

	timed := func(id int, duration float64, stamp string) lyricsEntry {
		return lyricsEntry{ID: id, TrackName: "Oceano", ArtistName: "Djavan", Duration: duration, SyncedLyrics: stamp + "line"}
	}
	voted := pickLyrics([]lyricsEntry{timed(1, 298, "[00:19.80]"), timed(2, 299, "[00:16.20]"), timed(3, 298, "[00:16.10]")}, attempts, 298)
	if voted.Lines[0].StartMs > 16200 {
		t.Fatalf("voted: %+v", voted)
	}

	copied := pickLyrics([]lyricsEntry{timed(1, 192, "[00:16.40]"), timed(2, 366, "[00:16.40]")}, attempts, 366)
	if copied.Synced || len(copied.Lines) == 0 {
		t.Fatalf("copied: %+v", copied)
	}

	if none := pickLyrics(entries[:1], attempts, 298); len(none.Lines) != 0 {
		t.Fatalf("none: %+v", none)
	}
}
