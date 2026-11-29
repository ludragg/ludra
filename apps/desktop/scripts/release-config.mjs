import { writeFileSync } from "node:fs";

const server = process.env.LUDRA_SERVER;
if (!server) {
  console.error("Set LUDRA_SERVER (e.g. wss://ludra.example.com/ws)");
  process.exit(1);
}

const socket = new URL(server);
const web = `${socket.protocol === "wss:" ? "https:" : "http:"}//${socket.host}`;
const ws = `${socket.protocol}//${socket.host}`;

const csp = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://www.youtube.com https://s.ytimg.com https://open.spotify.com",
  `connect-src 'self' ipc: http://ipc.localhost ${ws} https://www.youtube.com https://open.spotify.com https://soundcloud.com`,
  "style-src 'self'",
  "font-src 'self'",
  `img-src 'self' data: blob: http://asset.localhost ${web} https://i.ytimg.com https://i.scdn.co https://mosaic.scdn.co https://*.spotifycdn.com https://*.mzstatic.com https://e-cdns-images.dzcdn.net https://cdn-images.dzcdn.net https://i1.sndcdn.com https://thumbnailer.mixcloud.com https://f4.bcbits.com`,
  "media-src 'self' blob: http://asset.localhost",
  "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://open.spotify.com https://embed.music.apple.com https://w.soundcloud.com https://widget.deezer.com https://www.mixcloud.com https://bandcamp.com",
].join("; ");

writeFileSync(
  new URL("../src-tauri/tauri.release.conf.json", import.meta.url),
  JSON.stringify({
    app: { security: { csp } },
    bundle: { createUpdaterArtifacts: false },
    plugins: { updater: { endpoints: [`${web}/update`] } },
  }),
);
