package games

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func fakeJPEG(size int) []byte {
	buf := make([]byte, size)
	copy(buf, []byte{0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 'J', 'F', 'I', 'F', 0x00, 0x01})
	return buf
}

func TestDetailsMergesSteamAndWikidataEndpointsAndCaches(t *testing.T) {
	var browseHits atomic.Int32
	heroBytes := fakeJPEG(6144)
	shotBytes := fakeJPEG(8192)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasPrefix(r.URL.Path, "/IStoreBrowseService/GetItems/v1"):
			browseHits.Add(1)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"response": map[string]any{
					"store_items": []map[string]any{
						{
							"success": 1,
							"name":    "Ready or Not",
							"basic_info": map[string]any{
								"short_description": "Tactical SWAT FPS &amp; co-op.",
								"developers":        []map[string]string{{"name": "VOID Interactive"}},
								"publishers":        []map[string]string{{"name": "VOID Interactive"}},
							},
							"release":   map[string]any{"steam_release_date": 1702490460},
							"platforms": map[string]any{"windows": true, "mac": false, "steamos_linux": false},
							"reviews": map[string]any{
								"summary_filtered": map[string]any{
									"review_count":       271814,
									"percent_positive":   79,
									"review_score":       6,
									"review_score_label": "Bem positivas",
								},
								"summary_language_specific": map[string]any{
									"review_count":       5895,
									"percent_positive":   88,
									"review_score":       8,
									"review_score_label": "Muito positivas",
								},
							},
							"assets": map[string]any{
								"asset_url_format": "steam/apps/1144200/${FILENAME}?t=123",
								"library_hero":     "hash/library_hero.jpg",
							},
							"screenshots": map[string]any{
								"all_ages_screenshots": []map[string]any{
									{"filename": "steam/apps/1144200/abc/ss_one.jpg?t=123"},
									{"filename": "steam/apps/999999/evil/ss_two.jpg?t=123"},
									{"filename": "steam/apps/1144200/../escape.jpg"},
								},
							},
							"tags": []map[string]any{
								{"tagid": 1708},
								{"tagid": 4175},
								{"tagid": 1663},
							},
							"links": []map[string]any{
								{"link_type": 3, "url": "https://x.com/VOIDInteractive?ref=steam"},
								{"link_type": 5, "url": "https://discord.gg/readyornot?proof=abc"},
								{"link_type": 6, "url": ""},
								{"link_type": 9, "url": "javascript:alert(1)"},
							},
						},
					},
				},
			})
		case r.URL.Path == "/api/appdetails":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"1144200": map[string]any{
					"success": true,
					"data": map[string]any{
						"name":           "Ready or Not",
						"about_the_game": "<h2>Command SWAT</h2><p>First paragraph &amp; tactics.</p><img src=\"x\"/><p>Second paragraph.</p>",
						"genres":         []map[string]string{{"description": "Ação"}, {"description": "Indie"}},
						"release_date":   map[string]any{"coming_soon": false, "date": "13/dez./2023"},
						"metacritic":     map[string]int{"score": 82},
						"website":        "http://voidinteractive.net",
						"platforms":      map[string]bool{"windows": true, "mac": false, "linux": true},
					},
				},
			})
		case r.URL.Path == "/wikidata":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"results": map[string]any{
					"bindings": []map[string]any{
						{
							"earliest": map[string]string{"value": "2023-12-13T00:00:00Z"},
							"plats": map[string]string{
								"value": "http://www.wikidata.org/entity/Q1406,http://www.wikidata.org/entity/Q63184502,http://www.wikidata.org/entity/Q98973368",
							},
							"web": map[string]string{"value": "https://voidinteractive.net"},
							"rd":  map[string]string{"value": "ReadyOrNotGame"},
						},
					},
				},
			})
		case strings.HasPrefix(r.URL.Path, "/ISteamUserStats/GetNumberOfCurrentPlayers/v1"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"response": map[string]any{"result": 1, "player_count": 6354},
			})
		case strings.HasPrefix(r.URL.Path, "/IStoreQueryService/Query/v1"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"response": map[string]any{
					"store_items": []map[string]any{
						{"appid": 1144200, "name": "Ready or Not", "visible": true},
						{"appid": 2406770, "name": "Bodycam", "visible": true},
						{"appid": 686810, "name": "Hell Let Loose", "visible": true},
						{"appid": 2807960, "name": "Battlefield™ 6", "visible": true},
					},
				},
			})
		case r.URL.Path == "/assets/steam/apps/1144200/hash/library_hero.jpg":
			w.Header().Set("Content-Type", "image/jpeg")
			_, _ = w.Write(heroBytes)
		case r.URL.Path == "/assets/steam/apps/1144200/abc/ss_one.jpg":
			w.Header().Set("Content-Type", "image/jpeg")
			_, _ = w.Write(shotBytes)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	svc := NewService(nil, nil)
	svc.apiURL = srv.URL
	svc.storeURL = srv.URL
	svc.assetsURL = srv.URL + "/assets"
	svc.wikidataURL = srv.URL + "/wikidata"

	details, err := svc.Details(context.Background(), "1144200", "pt-BR")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if details.Name != "Ready or Not" {
		t.Fatalf("unexpected name %q", details.Name)
	}
	if details.Description != "Tactical SWAT FPS & co-op." {
		t.Fatalf("unexpected description %q", details.Description)
	}
	if details.About != "Command SWAT\n\nFirst paragraph & tactics.\n\nSecond paragraph." {
		t.Fatalf("unexpected about %q", details.About)
	}
	if len(details.Genres) != 4 || details.Genres[0] != "Ação" || details.Genres[2] != "Tático" {
		t.Fatalf("unexpected genres %+v", details.Genres)
	}
	if details.ReleaseDate != "13 de dezembro de 2023" {
		t.Fatalf("unexpected release date %q", details.ReleaseDate)
	}
	if details.CurrentPlayers != 6354 || details.MetacriticScore != 82 {
		t.Fatalf("unexpected stats players=%d metacritic=%d", details.CurrentPlayers, details.MetacriticScore)
	}
	if !details.Windows || !details.Linux || details.Mac || !details.PlayStation || !details.Xbox || details.NintendoSwitch {
		t.Fatalf("unexpected platforms %+v", details)
	}
	if details.Website != "https://voidinteractive.net" {
		t.Fatalf("expected https website preference, got %q", details.Website)
	}
	if len(details.Links) != 5 {
		t.Fatalf("expected 5 sanitized links, got %+v", details.Links)
	}
	if details.Links[2].Kind != "x" || details.Links[2].URL != "https://x.com/VOIDInteractive" {
		t.Fatalf("unexpected x link %+v", details.Links[2])
	}
	if details.Links[3].Kind != "reddit" || details.Links[3].URL != "https://www.reddit.com/r/ReadyOrNotGame/" {
		t.Fatalf("unexpected reddit link %+v", details.Links[3])
	}
	if details.Links[4].Kind != "discord" || details.Links[4].URL != "https://discord.gg/readyornot" {
		t.Fatalf("unexpected discord link %+v", details.Links[4])
	}
	if !details.HasHero || details.ScreenshotCount != 1 {
		t.Fatalf("expected sanitized hero & 1 valid screenshot, got hero=%v shots=%d", details.HasHero, details.ScreenshotCount)
	}
	if len(details.Similar) != 3 || details.Similar[0].ID != "2406770" || details.Similar[2].Name != "Battlefield 6" {
		t.Fatalf("unexpected similar games %+v", details.Similar)
	}

	if _, err := svc.Details(context.Background(), "1144200", "pt"); err != nil {
		t.Fatalf("cached details failed: %v", err)
	}
	if browseHits.Load() != 1 {
		t.Fatalf("expected details cache hit, got %d browse calls", browseHits.Load())
	}

	gotHero, mime, err := svc.Media(context.Background(), "1144200", "hero", 0)
	if err != nil || mime != "image/jpeg" || !bytes.Equal(gotHero, heroBytes) {
		t.Fatalf("unexpected hero media err=%v mime=%q len=%d", err, mime, len(gotHero))
	}
	gotShot, mime, err := svc.Media(context.Background(), "1144200", "shot", 0)
	if err != nil || mime != "image/jpeg" || !bytes.Equal(gotShot, shotBytes) {
		t.Fatalf("unexpected shot media err=%v mime=%q len=%d", err, mime, len(gotShot))
	}
	if _, _, err := svc.Media(context.Background(), "1144200", "shot", 1); !errors.Is(err, ErrMediaNotFound) {
		t.Fatalf("expected missing screenshot index to fail, got %v", err)
	}
}

func TestDetailsValidationAndLinkSanitization(t *testing.T) {
	svc := NewService(nil, nil)
	if _, err := svc.Details(context.Background(), "../730", "pt"); !errors.Is(err, ErrGameNotFound) {
		t.Fatalf("expected ErrGameNotFound for traversal id, got %v", err)
	}
	if _, _, err := svc.Media(context.Background(), "730", "evil", 0); !errors.Is(err, ErrMediaNotFound) {
		t.Fatalf("expected ErrMediaNotFound for invalid kind, got %v", err)
	}
	if _, _, err := svc.Media(context.Background(), "730", "shot", 99); !errors.Is(err, ErrMediaNotFound) {
		t.Fatalf("expected ErrMediaNotFound for out of range index, got %v", err)
	}
	for _, bad := range []string{
		"javascript:alert(1)",
		"file:///etc/passwd",
		"http://127.0.0.1:8080/admin",
		"https://user:pass@example.com",
		"https://localhost/test",
	} {
		if got := cleanWebsiteURL(bad); got != "" {
			t.Fatalf("expected %q to be rejected, got %q", bad, got)
		}
	}
	if _, _, ok := sanitizeSocialLink("https://space.bilibili.com/12345"); ok {
		t.Fatalf("expected unsupported social domain to be skipped")
	}
	if _, _, ok := sanitizeSocialLink("https://x.com/"); ok {
		t.Fatalf("expected bare social homepage to be skipped")
	}
	kind, clean, ok := sanitizeSocialLink("http://twitter.com/RockstarGames?foo=bar")
	if !ok || kind != "x" || clean != "https://x.com/RockstarGames" {
		t.Fatalf("expected normalized x link, got ok=%v kind=%q url=%q", ok, kind, clean)
	}
}

func TestTrailerDashManifestAndSegments(t *testing.T) {
	thumbBytes := fakeJPEG(5120)
	initVideo := []byte("init-video-bytes")
	chunkVideo := []byte("chunk-video-1")
	initAudio := []byte("init-audio-bytes")
	chunkAudio := []byte("chunk-audio-1")

	var video1Hits atomic.Int32
	var mpdHits atomic.Int32
	chunkVideo2 := []byte("chunk-video-2")
	chunkAudio2 := []byte("chunk-audio-2")

	mpd := `<?xml version="1.0" encoding="utf-8"?>
<MPD mediaPresentationDuration="PT1M30.0S">
  <Period id="0">
    <AdaptationSet id="0" contentType="video">
      <Representation id="0" mimeType="video/mp4" codecs="avc1.640029" width="1920" height="1080">
        <SegmentTemplate timescale="1000000" duration="3000000" initialization="dash_h264/init-stream$RepresentationID$.m4s" media="dash_h264/chunk-stream$RepresentationID$-$Number%05d$.m4s" startNumber="1" />
      </Representation>
      <Representation id="1" mimeType="video/mp4" codecs="avc1.640029" width="1280" height="720">
        <SegmentTemplate timescale="1000000" duration="3000000" initialization="dash_h264/init-stream$RepresentationID$.m4s" media="dash_h264/chunk-stream$RepresentationID$-$Number%05d$.m4s" startNumber="1" />
      </Representation>
    </AdaptationSet>
    <AdaptationSet id="1" contentType="audio">
      <Representation id="4" mimeType="audio/mp4" codecs="mp4a.40.2">
        <SegmentTemplate timescale="1000000" duration="3000000" initialization="dash_h264/init-stream$RepresentationID$.m4s" media="dash_h264/chunk-stream$RepresentationID$-$Number%05d$.m4s" startNumber="1" />
      </Representation>
    </AdaptationSet>
  </Period>
</MPD>`

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasPrefix(r.URL.Path, "/IStoreBrowseService/GetItems/v1"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"response": map[string]any{
					"store_items": []map[string]any{
						{
							"success": 1,
							"name":    "Ready or Not",
							"trailers": map[string]any{
								"highlights": []map[string]any{
									{
										"trailer_name":       "Are you Ready?",
										"trailer_url_format": "steam/apps/${FILENAME}?t=123",
										"all_ages":           true,
										"screenshot_medium":  "256987629/movie.293x165.jpg",
										"adaptive_trailers": []map[string]any{
											{"cdn_path": "1144200/638244/hash/dash_h264.mpd", "encoding": "dash_h264"},
										},
										"microtrailer": []map[string]any{
											{"filename": "1144200/638244/hash/microtrailer.mp4", "type": "video/mp4"},
										},
									},
								},
							},
						},
					},
				},
			})
		case r.URL.Path == "/assets/steam/apps/256987629/movie.293x165.jpg":
			w.Header().Set("Content-Type", "image/jpeg")
			_, _ = w.Write(thumbBytes)
		case r.URL.Path == "/video/1144200/638244/hash/dash_h264.mpd":
			mpdHits.Add(1)
			w.Header().Set("Content-Type", "application/dash+xml")
			_, _ = w.Write([]byte(mpd))
		case r.URL.Path == "/video/1144200/638244/hash/dash_h264/init-stream1.m4s":
			_, _ = w.Write(initVideo)
		case r.URL.Path == "/video/1144200/638244/hash/dash_h264/chunk-stream1-00001.m4s":
			video1Hits.Add(1)
			_, _ = w.Write(chunkVideo)
		case r.URL.Path == "/video/1144200/638244/hash/dash_h264/chunk-stream1-00002.m4s":
			_, _ = w.Write(chunkVideo2)
		case r.URL.Path == "/video/1144200/638244/hash/dash_h264/init-stream4.m4s":
			_, _ = w.Write(initAudio)
		case r.URL.Path == "/video/1144200/638244/hash/dash_h264/chunk-stream4-00001.m4s":
			_, _ = w.Write(chunkAudio)
		case r.URL.Path == "/video/1144200/638244/hash/dash_h264/chunk-stream4-00002.m4s":
			_, _ = w.Write(chunkAudio2)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	svc := NewService(nil, nil)
	svc.apiURL = srv.URL
	svc.storeURL = srv.URL
	svc.assetsURL = srv.URL + "/assets"
	svc.videoURL = srv.URL + "/video"
	svc.wikidataURL = ""

	details, err := svc.Details(context.Background(), "1144200", "pt")
	if err != nil {
		t.Fatalf("unexpected details error: %v", err)
	}
	if len(details.Trailers) != 1 || details.Trailers[0].Name != "Are you Ready?" {
		t.Fatalf("unexpected trailers %+v", details.Trailers)
	}

	thumb, mime, err := svc.Media(context.Background(), "1144200", "trailer", 0)
	if err != nil || mime != "image/jpeg" || !bytes.Equal(thumb, thumbBytes) {
		t.Fatalf("unexpected trailer thumb err=%v mime=%q len=%d", err, mime, len(thumb))
	}

	meta, err := svc.TrailerMeta(context.Background(), "1144200", 0)
	if err != nil {
		t.Fatalf("unexpected trailer meta error: %v", err)
	}
	if meta.FallbackMP4 || meta.DurationMS != 90000 || meta.SegmentMS != 3000 || meta.SegmentCount != 30 {
		t.Fatalf("unexpected trailer meta %+v", meta)
	}
	if meta.VideoMime != `video/mp4; codecs="avc1.640029"` || meta.AudioMime != `audio/mp4; codecs="mp4a.40.2"` {
		t.Fatalf("unexpected trailer codecs %+v", meta)
	}

	got, err := svc.TrailerSegment(context.Background(), "1144200", 0, "video", 0)
	if err != nil || !bytes.Equal(got, initVideo) {
		t.Fatalf("unexpected video init err=%v len=%d", err, len(got))
	}
	got, err = svc.TrailerSegment(context.Background(), "1144200", 0, "video", 1)
	if err != nil || !bytes.Equal(got, chunkVideo) {
		t.Fatalf("unexpected video chunk err=%v len=%d", err, len(got))
	}
	got, err = svc.TrailerSegment(context.Background(), "1144200", 0, "video", 1)
	if err != nil || !bytes.Equal(got, chunkVideo) {
		t.Fatalf("unexpected cached video chunk err=%v len=%d", err, len(got))
	}
	if video1Hits.Load() != 1 {
		t.Fatalf("expected segment cache hit, got %d upstream hits", video1Hits.Load())
	}
	if mpdHits.Load() != 1 {
		t.Fatalf("expected manifest cache hit, got %d upstream hits", mpdHits.Load())
	}
	got, err = svc.TrailerSegment(context.Background(), "1144200", 0, "audio", 0)
	if err != nil || !bytes.Equal(got, initAudio) {
		t.Fatalf("unexpected audio init err=%v len=%d", err, len(got))
	}
	got, err = svc.TrailerSegment(context.Background(), "1144200", 0, "audio", 1)
	if err != nil || !bytes.Equal(got, chunkAudio) {
		t.Fatalf("unexpected audio chunk err=%v len=%d", err, len(got))
	}

	if _, err := svc.TrailerSegment(context.Background(), "1144200", 0, "video", 99); !errors.Is(err, ErrTrailerNotFound) {
		t.Fatalf("expected out-of-range segment error, got %v", err)
	}
	if _, err := svc.TrailerSegment(context.Background(), "1144200", 0, "bad", 0); !errors.Is(err, ErrTrailerNotFound) {
		t.Fatalf("expected invalid track error, got %v", err)
	}
}
