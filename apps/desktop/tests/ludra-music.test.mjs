import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const SRC_ROOT = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      return nextResolve(new URL(`${specifier.slice(2)}.ts`, SRC_ROOT).href, context);
    }
    try {
      return nextResolve(specifier, context);
    } catch {
      if (specifier.startsWith(".") && !specifier.endsWith(".ts")) {
        return nextResolve(`${specifier}.ts`, context);
      }
      throw new Error(`Cannot resolve ${specifier}`);
    }
  },
});

const { parseMusicCommandInput, parseTimeToMs } = await import("../src/services/ludra-music/command-parser.ts");
const { classifyMusicContent } = await import("../src/services/ludra-music/content-guard.ts");
const { buildProceduralTrackCoverSvg } = await import("../src/services/ludra-music/cover-art.ts");
const { CC0_TWENTY_TRACKS, detectAndRouteProvider, SpotifyEmbedProvider, TestCc0Provider, YouTubeEmbedProvider } =
  await import("../src/services/ludra-music/providers.ts");
const { routeMusicSource } = await import("../src/services/ludra-music/source-router.ts");
const { runSpotifyConnectStorageCleanup } = await import("../src/services/ludra-music/storage-cleanup.ts");
const { MAX_MUSIC_BOTS_PER_COMMUNITY } = await import("../src/services/ludra-music/types.ts");

const p1 = parseMusicCommandInput("m!play https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT --agora --unico", "m!");
assert.ok(p1);
assert.equal(p1.command, "tocar");
assert.equal(p1.flags.agora, true);
assert.equal(p1.flags.unico, true);
assert.equal(p1.targetInstanceIndex, null);

const p2 = parseMusicCommandInput("@Ludra Música (2) tocar Lo-Fi --selecionar --pagina 2", "m!");
assert.ok(p2);
assert.equal(p2.command, "tocar");
assert.equal(p2.targetInstanceIndex, 2);
assert.equal(p2.flags.selecionar, true);
assert.equal(p2.flags.pagina, 2);

const p3 = parseMusicCommandInput("/pular", "m!");
assert.ok(p3);
assert.equal(p3.command, "pular");

assert.equal(parseTimeToMs("1:30"), 90_000);
assert.equal(parseTimeToMs("45"), 45_000);

assert.equal(classifyMusicContent("https://www.youtube.com/watch?v=dQw4w9WgXcQ").ok, true);
assert.equal(classifyMusicContent("https://youtu.be/dQw4w9WgXcQ").ok, true);
assert.equal(classifyMusicContent("https://music.youtube.com/watch?v=dQw4w9WgXcQ").ok, true);
assert.equal(classifyMusicContent("https://www.youtube.com/@canal").ok, false);
const vimeoRes = classifyMusicContent("https://vimeo.com/76979871");
assert.equal(vimeoRes.ok, false);
if (!vimeoRes.ok) assert.equal(vimeoRes.message, "O Ludra Música toca só músicas. Esse link é de vídeo.");
assert.equal(classifyMusicContent("https://www.tiktok.com/@user/video/123456").ok, false);
assert.equal(classifyMusicContent("https://open.spotify.com/episode/4cOdK2wGLETKBW3PvgPWqT").ok, false);
assert.equal(classifyMusicContent("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT").ok, true);
assert.equal(classifyMusicContent("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M").ok, true);

assert.equal(CC0_TWENTY_TRACKS.length, 20);
assert.equal(MAX_MUSIC_BOTS_PER_COMMUNITY, 4);

const yt = detectAndRouteProvider("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
assert.equal(yt.ok, true);
if (yt.ok) {
  assert.equal(yt.provider.id, "youtube");
  assert.equal(yt.ref.id, "dQw4w9WgXcQ");
  assert.equal(yt.provider.remoteControl, "automatic");
  assert.equal(yt.provider.supportsVolume, true);
}

const ytShort = detectAndRouteProvider("https://youtu.be/dQw4w9WgXcQ?si=abc123");
assert.equal(ytShort.ok, true);
if (ytShort.ok) {
  assert.equal(ytShort.provider.id, "youtube");
  assert.equal(ytShort.ref.id, "dQw4w9WgXcQ");
}

const ytMusic = detectAndRouteProvider("https://music.youtube.com/watch?v=dQw4w9WgXcQ&feature=share");
assert.equal(ytMusic.ok, true);
if (ytMusic.ok) {
  assert.equal(ytMusic.provider.id, "youtube");
  assert.equal(ytMusic.ref.id, "dQw4w9WgXcQ");
}

const sp = detectAndRouteProvider("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT");
assert.equal(sp.ok, true);
if (sp.ok) {
  assert.equal(sp.provider.id, "spotify");
  assert.equal(sp.provider.remoteControl, "automatic");
  assert.equal(sp.provider.duckingAllowed, false);
}

const am = detectAndRouteProvider("https://music.apple.com/br/album/example/123456789?i=987654321");
assert.equal(am.ok, true);
if (am.ok) {
  assert.equal(am.provider.id, "apple-music");
  assert.equal(am.provider.remoteControl, "per-track");
}

const sc = detectAndRouteProvider("https://soundcloud.com/artist/track-name");
assert.equal(sc.ok, true);
if (sc.ok) assert.equal(sc.provider.id, "soundcloud");

const dz = detectAndRouteProvider("https://www.deezer.com/br/track/3135556");
assert.equal(dz.ok, true);
if (dz.ok) assert.equal(dz.provider.id, "deezer");

const mc = detectAndRouteProvider("https://www.mixcloud.com/djname/summer-mix/");
assert.equal(mc.ok, true);
if (mc.ok) assert.equal(mc.provider.id, "mixcloud");

const tidal = detectAndRouteProvider("https://tidal.com/browse/track/123456");
assert.equal(tidal.ok, false);

const localBlocked = detectAndRouteProvider("https://localhost:3000/track.mp3");
assert.equal(localBlocked.ok, false);

const invalidSpotify = await routeMusicSource("https://open.spotify.com/track/123");
assert.equal(invalidSpotify.ok, false);
if (!invalidSpotify.ok) {
  assert.equal(invalidSpotify.kind, "error");
  assert.equal(invalidSpotify.error, "Não foi possível carregar essa faixa do Spotify");
}

const randomText = detectAndRouteProvider("Flower In A Hurricane");
assert.equal(randomText.ok, false, "Texto livre não deve cair silenciosamente em Sinal da Meia-Noite");

const explicitTest = detectAndRouteProvider("teste");
assert.equal(explicitTest.ok, true);
if (explicitTest.ok) assert.equal(explicitTest.provider.id, "test");

for (const tr of CC0_TWENTY_TRACKS) {
  assert.ok(tr.coverUrl.startsWith("data:image/svg+xml"), `CC0 ${tr.id} deve ter capa procedural SVG`);
  assert.equal(tr.coverUrl, buildProceduralTrackCoverSvg(tr.id, "test"));
}

function createMockStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(i) {
      return Array.from(map.keys())[i] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    clear() {
      map.clear();
    },
  };
}

const mockLocal = createMockStorage({
  "ludra:spotify:token": "{corrompido",
  "ludra:spotify:prefs": '{"connected":true}',
  "ludra:music:spotify-auth": "legacy",
  spotify_access_token: "old_tok_123",
  spotify_code_verifier: "old_ver_456",
  "ludra:music:consent:v1": '{"spotify":true}',
});
const mockSession = createMockStorage({
  spotify_oauth_state: "old_state",
  "ludra:spotify:pkce": "old_pkce",
  keep_me: "ok",
});

const cleanupFirst = runSpotifyConnectStorageCleanup(mockLocal, mockSession);
assert.equal(cleanupFirst.ran, true);
assert.equal(mockLocal.getItem("ludra:spotify:token"), null);
assert.equal(mockLocal.getItem("ludra:spotify:prefs"), null);
assert.equal(mockLocal.getItem("ludra:music:spotify-auth"), null);
assert.equal(mockLocal.getItem("spotify_access_token"), null);
assert.equal(mockLocal.getItem("spotify_code_verifier"), null);
assert.equal(mockSession.getItem("spotify_oauth_state"), null);
assert.equal(mockSession.getItem("ludra:spotify:pkce"), null);
assert.equal(mockLocal.getItem("ludra:music:consent:v1"), '{"spotify":true}', "Chaves válidas devem ser preservadas");
assert.equal(mockSession.getItem("keep_me"), "ok", "Outras chaves de sessão devem ser preservadas");

const cleanupSecond = runSpotifyConnectStorageCleanup(mockLocal, mockSession);
assert.equal(cleanupSecond.ran, false);

{
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  try {
    const listeners = new Map();
    const calls = { play: 0, pause: 0, resume: 0, togglePlay: 0, seeks: [], loadUris: [] };
    const mockController = {
      loadUri(uri) {
        calls.loadUris.push(uri);
      },
      play() {
        calls.play += 1;
      },
      pause() {
        calls.pause += 1;
      },
      resume() {
        calls.resume += 1;
      },
      togglePlay() {
        calls.togglePlay += 1;
      },
      seek(sec) {
        calls.seeks.push(sec);
      },
      destroy() {},
      addListener(ev, cb) {
        listeners.set(ev, cb);
      },
    };
    const emit = (ev, data) => listeners.get(ev)?.({ data });

    globalThis.window = {
      __ludraSpotifyApi: {
        createController(_el, _opts, cb) {
          cb(mockController);
        },
      },
      setTimeout,
      clearTimeout,
    };
    globalThis.document = {
      createElement() {
        return { style: {}, setAttribute() {} };
      },
    };
    const fakeContainer = {
      innerHTML: "",
      appendChild() {},
      querySelector() {
        return null;
      },
    };

    const progressLog = [];
    const adapter = SpotifyEmbedProvider.createPlayer(fakeContainer, {
      onProgress(info) {
        progressLog.push(info);
      },
    });

    adapter.load("https://open.spotify.com/embed/track/4cOdK2wGLETKBW3PvgPWqT?theme=0", 0);
    adapter.play();
    await Promise.resolve();
    await Promise.resolve();

    emit("ready", {});
    assert.equal(calls.play, 1, "Primeiro play deve iniciar a faixa com controller.play()");
    assert.equal(calls.resume, 0);

    emit("playback_update", { isPaused: false, isBuffering: false, position: 24500, duration: 210000 });
    assert.equal(adapter.getPositionMs(), 24500);

    adapter.pause();
    assert.equal(calls.pause, 1);
    emit("playback_update", { isPaused: true, isBuffering: false, position: 24500, duration: 210000 });

    adapter.play();
    assert.equal(calls.resume, 1, "Retomar após pausa deve chamar controller.resume()");
    assert.equal(calls.play, 1, "Retomar após pausa não pode chamar controller.play() e reiniciar do 00:00");

    emit("playback_update", { isPaused: false, isBuffering: false, position: 24900, duration: 210000 });
    assert.equal(calls.seeks.length, 0);
    assert.equal(adapter.getPositionMs(), 24900);

    emit("playback_update", { isPaused: false, isBuffering: false, position: 32400, duration: 210000 });
    adapter.pause();

    emit("playback_update", { isPaused: false, isBuffering: false, position: 32600, duration: 210000 });
    adapter.play();
    assert.equal(calls.resume, 2, "Retomada rápida após pause() deve continuar usando resume()");
    assert.equal(calls.play, 1);

    progressLog.length = 0;
    emit("playback_update", { isPaused: false, isBuffering: false, position: 0, duration: 210000 });
    assert.deepEqual(calls.seeks, [32], "Salvaguarda deve restaurar o segundo pausado (32 s) se o embed zerar");
    assert.equal(progressLog.length, 0, "Não deve publicar 00:00 na UI durante restauração do seek");

    emit("playback_update", { isPaused: false, isBuffering: false, position: 32700, duration: 210000 });
    assert.equal(adapter.getPositionMs(), 32700);

    adapter.loadTrack("https://open.spotify.com/embed/track/0VjIjW4GlUZAMYd2vXMi3b?theme=0", 0);
    assert.deepEqual(calls.loadUris, ["spotify:track:0VjIjW4GlUZAMYd2vXMi3b"]);
    assert.equal(calls.play, 2, "Nova faixa via loadTrack deve chamar controller.play()");

    adapter.destroy();
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
}

{
  const cc0Adapter = TestCc0Provider.createPlayer({}, {});
  cc0Adapter.load("cc0-01", 12_000);
  await new Promise((r) => setTimeout(r, 40));
  cc0Adapter.pause();
  const pausedPos = cc0Adapter.getPositionMs();
  assert.ok(pausedPos >= 12_000, `Posição pausada CC0 deve ser >= 12000ms (obtido ${pausedPos})`);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(cc0Adapter.getPositionMs(), pausedPos, "Posição CC0 deve permanecer congelada durante a pausa");
  cc0Adapter.play();
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(cc0Adapter.getPositionMs() >= pausedPos, "Retomar CC0 deve continuar do ponto pausado");
  cc0Adapter.destroy();
}

{
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  try {
    const calls = { play: 0, pause: 0, seeks: [], volumes: [], loaded: [] };
    let currentTimeSec = 0;
    let playerState = -1;
    let ytCallbacks = null;
    const mockYtPlayer = {
      loadVideoById(opts) {
        calls.loaded.push(opts);
        currentTimeSec = opts.startSeconds || 0;
      },
      playVideo() {
        calls.play += 1;
        playerState = 1;
        ytCallbacks?.onStateChange?.({ data: 1 });
      },
      pauseVideo() {
        calls.pause += 1;
        playerState = 2;
        ytCallbacks?.onStateChange?.({ data: 2 });
      },
      seekTo(sec) {
        calls.seeks.push(sec);
        currentTimeSec = sec;
      },
      getCurrentTime() {
        return currentTimeSec;
      },
      getDuration() {
        return 213;
      },
      getPlayerState() {
        return playerState;
      },
      setVolume(v) {
        calls.volumes.push(v);
      },
      unMute() {},
      getIframe() {
        return { setAttribute() {} };
      },
      destroy() {},
    };

    globalThis.window = {
      __ludraYouTubeApi: {
        Player: function (_el, opts) {
          ytCallbacks = opts.events;
          return mockYtPlayer;
        },
      },
      location: { origin: "http://localhost:6767" },
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    };
    globalThis.document = {
      createElement() {
        return { style: {}, setAttribute() {} };
      },
    };
    const fakeContainer = {
      innerHTML: "",
      appendChild() {},
    };

    const states = [];
    let endedCount = 0;
    const adapter = YouTubeEmbedProvider.createPlayer(fakeContainer, {
      onStateChange(st) {
        states.push(st);
      },
      onEnded() {
        endedCount += 1;
      },
    });

    adapter.setVolume(80);
    adapter.load("https://www.youtube.com/embed/dQw4w9WgXcQ?enablejsapi=1", 0);
    adapter.play();
    await Promise.resolve();
    await Promise.resolve();

    ytCallbacks.onReady();
    assert.equal(calls.play, 1, "Primeiro play no YouTube deve chamar playVideo()");
    assert.deepEqual(calls.volumes, [80]);

    currentTimeSec = 42.5;
    adapter.pause();
    assert.equal(calls.pause, 1);
    assert.equal(adapter.getPositionMs(), 42500);

    adapter.play();
    assert.equal(calls.play, 2);
    assert.equal(adapter.getPositionMs(), 42500, "Retomar no YouTube deve manter a posição pausada");

    adapter.seek(90_000);
    assert.deepEqual(calls.seeks, [90]);
    assert.equal(adapter.getPositionMs(), 90_000);

    playerState = 0;
    ytCallbacks.onStateChange({ data: 0 });
    assert.equal(endedCount, 1, "Fim da faixa no YouTube deve disparar onEnded()");

    adapter.loadTrack("https://www.youtube.com/embed/dQw4w9WgXcQ?enablejsapi=1", 0);
    assert.equal(
      calls.loaded.length,
      0,
      "Repetir o mesmo vídeo deve reiniciar com seekTo(0)+playVideo sem recriar loadVideoById",
    );
    assert.equal(calls.seeks[calls.seeks.length - 1], 0, "Repetir o mesmo vídeo deve voltar para 0s");
    assert.equal(calls.play, 3, "Repetir o mesmo vídeo deve chamar playVideo()");
    assert.equal(adapter.getPositionMs(), 0);

    playerState = 0;
    ytCallbacks.onStateChange({ data: 0 });
    assert.equal(endedCount, 2, "Repetição subsequente deve continuar disparando onEnded()");

    adapter.loadTrack("https://www.youtube.com/watch?v=9bZkp7q19f0", 0);
    assert.equal(calls.loaded.length, 1);
    assert.equal(calls.loaded[0].videoId, "9bZkp7q19f0");

    adapter.destroy();
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
}

console.log(
  "Todos os testes do Ludra Música (YouTube, contentGuard, parser, provedores, capas, roteamento, pausa/retomada e limpeza de storage) passaram com sucesso!",
);
