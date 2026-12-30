<div align="center">
  <img src="apps/desktop/src-tauri/icons/icon.png" width="144" alt="Ludra logo" />

  <h1>Ludra</h1>

  <p>
    <strong>
      Ludra is an open-source app for chatting and playing with friends: messages, groups, voice and video calls and
      screen sharing, with remote play coming next. The server is written in Go and the desktop app in Tauri and Svelte.
    </strong>
  </p>

  <a href="https://github.com/ludragg/ludra/actions/workflows/build.yml"><img src="https://github.com/ludragg/ludra/actions/workflows/build.yml/badge.svg" alt="Build status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="License: AGPL-3.0" /></a>
  <img src="https://img.shields.io/badge/status-early%20development-orange" alt="Status: early development" />
  <img src="https://img.shields.io/badge/platform-Windows-0078D6" alt="Platform: Windows" />

  <br />
  <br />

  <img src="docs/screenshot.png" alt="Ludra screenshot" />
</div>

## Features

- [x] Direct messages and groups of up to 10 people, with message editing and deleting
- [x] Files of any type up to 2 GB, sent straight from your PC (nothing stored on the server), with drag and drop and
      photos and videos playing inside the chat
- [x] GIFs, link previews (YouTube videos play inside the chat) and mentions
- [x] Friends, blocking, and Online, Away, Busy and Invisible status, with the game you are playing shown to friends
      if you want
- [x] Profiles with a banner, animated photos, a bio and badges earned by contributing to Ludra
- [x] Voice and video calls in direct messages and groups that anyone can join or leave at any time, with noise
      suppression and keyboard shortcuts to mute and deafen
- [x] Screen sharing up to 1440p at 120 FPS with system audio, encoded on the GPU, and capture of games in exclusive
      fullscreen through a bundled copy of OBS Studio
- [x] Music and YouTube videos played together in calls, with a shared queue, playlists and synced lyrics
- [x] Call verification with signed signaling and a safety code
- [x] Optional direct connection between friends for lower latency
- [x] Automatic updates
- [x] Portuguese and English
- [ ] Communities with channels
- [ ] Remote play

## Download

Ludra runs on Windows. Builds are published as pre-releases on the
[Releases](https://github.com/ludragg/ludra/releases) page while the app is in early development. Download
`ludra-setup.exe` from the newest release: it fetches the latest version, checks its signature and installs it for your
Windows account, without administrator rights.

## Running locally

You need Go, Node.js, Rust and Docker.

Start the database and the server:

```sh
docker compose up -d
cd server
go run ./cmd/ludra
```

On Windows you can skip the commands below: double-click `ludradev.bat` in the repository root to open the Ludra Dev
panel, which starts the database, the server and the app, and opens test accounts already signed in. See
[`CONTRIBUTING.md`](CONTRIBUTING.md#ludra-dev-panel-windows).

Then the app, in another terminal:

```sh
cd apps/desktop
npm install
npm run tauri dev
```

The server runs on `127.0.0.1:8080` and runs the database migrations on startup. You can change it with
`LUDRA_ADDR`, `LUDRA_DATABASE_URL` and `LUDRA_ORIGINS`. The app connects to `ws://127.0.0.1:8080/ws`, or to
`VITE_LUDRA_SERVER` if set.

Calls go through the TURN relay built into the server. It listens on UDP `3478` and works locally without any setup. You
can change it with `LUDRA_TURN_LISTEN`, `LUDRA_TURN_HOST`, `LUDRA_TURN_PORTS` and `LUDRA_TURN_SECRET`.

Without SMTP settings, the server prints verification and password reset codes to its log instead of sending
emails. To send real emails, set the variables listed in [`.env.example`](.env.example). With Gmail, use an
[app password](https://myaccount.google.com/apppasswords).

The GIF picker uses [KLIPY](https://klipy.com/developers). Create a free key in their partner dashboard and set
`LUDRA_KLIPY_KEY`; without it, the picker says GIFs are not available on that server.

Linking a GitHub account in the settings gives the developer badge for a commit of yours on the `main` branch, the
pioneer badge if you are one of the first five people to author a commit on it (bots and AI assistants do not count),
the bug hunter badge for an issue you opened that has the `valid bug` label and the fan badge while you star the
repository. Create a [GitHub OAuth app](https://github.com/settings/developers), turn on
**Enable Device Flow** and set `LUDRA_GITHUB_CLIENT_ID` to its client ID. No client secret is used. The repository
checked is `ludragg/ludra`, or `LUDRA_GITHUB_REPO` if set.

Linking a Steam account uses Steam OpenID 2.0 in the browser and lets people show up to three games from their library,
with hours played and achievements. Set `LUDRA_STEAM_KEY` to a
[Steam Web API key](https://steamcommunity.com/dev/apikey) and `LUDRA_PUBLIC_URL` to the server's public HTTP/HTTPS
base URL (for example `http://127.0.0.1:8080` locally or `https://api.example.com` in production, where Steam redirects
back to `/auth/steam/callback`). Without them, Steam appears as unavailable in Settings. To also offer
[SteamGridDB](https://www.steamgriddb.com) artwork for those games, set `LUDRA_STEAMGRIDDB_KEY` to an
[API key](https://www.steamgriddb.com/profile/preferences/api). Without it, only Steam's own art is offered. Both keys stay on the server and are never sent to the
desktop app.

## Project layout

- `apps/desktop`: the desktop app (Svelte in `src`, Rust in `src-tauri`)
- `server`: the Go server
- `protocol`: Protobuf messages shared by both
- `deploy`: Docker Compose setup for hosting your own server, see [`deploy/README.md`](deploy/README.md)

If you change a `.proto` file, run `buf generate` inside `protocol`. If you change a SQL query or migration, run sqlc
inside `server`:

```sh
docker run --rm -v "$PWD:/src" -w /src sqlc/sqlc:1.30.0 generate
```

Before opening a pull request, run `npm run format` and `npm run check` in `apps/desktop`, and `cargo fmt` in
`apps/desktop/src-tauri`. See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the rest.

## Contributors

<a href="https://github.com/ludragg/ludra/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=ludragg/ludra" alt="Contributors" />
</a>

## License

Ludra is licensed under the [GNU Affero General Public License v3.0](LICENSE).
