package music

import (
	"context"
	"testing"
	"time"
)

func TestParseCategory(t *testing.T) {
	cases := map[string]struct {
		body string
		want string
		fail bool
	}{
		"music":   {`{"microformat":{"playerMicroformatRenderer":{"category":"Music"}}}`, "Music", false},
		"cooking": {`{"microformat":{"playerMicroformatRenderer":{"category":"Howto & Style"}}}`, "Howto & Style", false},
		"missing": {`{"microformat":{}}`, "", true},
		"invalid": {`not json`, "", true},
	}
	for name, tc := range cases {
		got, err := parseCategory([]byte(tc.body))
		if (err != nil) != tc.fail || got != tc.want {
			t.Errorf("%s: got %q, %v", name, got, err)
		}
	}
}

func TestCatalogMusic(t *testing.T) {
	cases := map[string]bool{
		`{"musicVideoType": "MUSIC_VIDEO_TYPE_ATV"}`:                   true,
		`{"musicVideoType":"MUSIC_VIDEO_TYPE_OMV"}`:                    true,
		`{"musicVideoType": "MUSIC_VIDEO_TYPE_OFFICIAL_SOURCE_MUSIC"}`: true,
		`{"musicVideoType": "MUSIC_VIDEO_TYPE_PODCAST_EPISODE"}`:       true,
		`{"musicVideoType": "MUSIC_VIDEO_TYPE_UGC"}`:                   false,
		`{}`: false,
	}
	for body, want := range cases {
		if got := catalogMusic([]byte(body)); got != want {
			t.Errorf("%s: got %v, want %v", body, got, want)
		}
	}
}

func TestOnlyMusicUsesVerdicts(t *testing.T) {
	client := New("", nil)
	client.storeKind("song", true)
	client.storeKind("recipe", false)
	tracks := []TrackInfo{{VideoID: "song"}, {VideoID: "recipe"}, {VideoID: "song"}}
	kept := client.OnlyMusic(context.Background(), tracks)
	if len(kept) != 2 || kept[0].VideoID != "song" || kept[1].VideoID != "song" {
		t.Fatalf("kept %+v", kept)
	}
	if client.IsMusic(context.Background(), TrackInfo{VideoID: "recipe"}) {
		t.Fatal("recipe accepted")
	}
}

func TestMusicVerdictExpires(t *testing.T) {
	client := New("", nil)
	client.mu.Lock()
	client.kinds["old"] = cachedKind{music: false, expires: time.Now().Add(-time.Minute)}
	client.mu.Unlock()
	if !client.IsMusic(context.Background(), TrackInfo{VideoID: "old"}) {
		t.Fatal("expired verdict still used")
	}
}
