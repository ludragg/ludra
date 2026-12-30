# Security notes

Design decisions that keep Ludra users safe, and the rules contributors need to follow so they stay that way. To
report a vulnerability, see [`SECURITY.md`](../SECURITY.md).

## Session token storage (desktop)

Signing in gives the app a session token that is valid for 90 days and renews every time it is used. Anyone holding it
can use the account without the password or two-factor code, so the desktop app keeps it out of reach of anything that
copies files from the user's profile.

**Where it lives.** In Windows Credential Manager, as a generic credential named `app.ludra.desktop/session`. Windows
encrypts it with DPAPI for the signed-in user and keeps it on this machine only (`CRED_PERSIST_LOCAL_MACHINE`, so it
never roams with the profile). In 0.5.0 and earlier it was in the webview's localStorage, which is a plain file inside
the WebView2 profile.

**Code:**

- `apps/desktop/src-tauri/src/session/credential.rs`: reads, writes and deletes the credential.
- `apps/desktop/src-tauri/src/session/mod.rs`: the `session_token_read`, `session_token_save` and
  `session_token_clear` commands. They only answer the `main` window (the toast and tray windows never see the token)
  and only accept tokens in the server's format (base64url, at most 512 characters).
- `apps/desktop/src/services/session-token.ts`: the frontend side. Reads, saves and clears run one at a time and in call
  order, so a logout can't be overtaken by an earlier save.

**Migration.** The first read after the update finds the token an older version left in localStorage, saves it to
Credential Manager and removes it from localStorage. Nobody gets signed out. localStorage is only cleared after
Credential Manager has saved the token: if Credential Manager can't be read or written, the app keeps the token in
localStorage, as older versions did, and moves it on a later start. A token found in localStorage is always the newest
one (a successful save clears localStorage), so it replaces whatever Credential Manager holds. Failures are not
reported anywhere.

**Uninstalling.** The token isn't in the app's data folder, so deleting that folder doesn't remove it. When the user
chooses to delete the app's data, the uninstaller hook (`apps/desktop/src-tauri/installer/hooks.nsh`) also runs
`cmdkey /delete:app.ludra.desktop/session`, so the user isn't signed in after reinstalling and the token doesn't stay
on the PC. Updates don't run it.

**Ludra Dev panel.** Each test account runs with its own `WEBVIEW2_USER_DATA_FOLDER`. When that variable is set, the
credential name gets the folder appended (`app.ludra.dev/session@<folder>`), so test accounts keep separate sessions,
as they did with localStorage. Leftover dev credentials show up under "Windows Credentials" in Credential Manager and
can be deleted there.

**Plain browser.** When the UI runs outside Tauri (Vite in a browser during development), it falls back to
localStorage.

**What this doesn't cover.** It stops the common token stealers, which copy browser and app data folders, and it makes
a copied disk or backup useless on its own. It does not stop malware that already runs as the same Windows user: that
code can ask Credential Manager for the token just like Ludra does. Next steps that would help:

- a list of active sessions in Settings, with "sign out everywhere";
- a shorter token lifetime, or tokens tied to the device;
- warning the user by email when a new device signs in.

## Bundled OBS

To capture games in exclusive fullscreen, the installer ships a trimmed copy of OBS Studio and Ludra runs it in the
background while a screen is shared with the OBS option on. OBS only captures; Ludra encodes and sends.

**What is shipped.** `apps/desktop/scripts/obs-runtime.mjs` downloads the official release, checks its pinned SHA-256
and copies only the parts Ludra needs. The OBS binaries are not modified, so they keep the OBS Project's Authenticode
signature, including the hook that is loaded into games. The additions are Ludra's own plugin
(`src-tauri/obs-plugin`, built from this repository and unsigned, loaded by OBS only, never by a game) and the Microsoft
Visual C++ runtime. When updating OBS, update the version and the checksum together and check the signatures of the new
files.

**Running it.**

- OBS runs in portable mode from the install folder, so it never reads or changes the settings of an OBS the user
  installed.
- No audio plugin is shipped, so it opens no microphone.
- It belongs to a Windows job object that ends it when Ludra exits or crashes, so it can't keep capturing on its own.
- Ludra and the plugin talk over a named pipe of that Ludra process. Only the same Windows user can open it, remote
  clients are refused, the plugin only answers the Ludra process that started its OBS, and Ludra checks that the
  process serving the pipe is the OBS it started.
- The logs of earlier runs are deleted at each launch.

**Outside the install folder.** As an installed OBS does, its capture module copies the game hook to
`%ProgramData%\obs-studio-hook` and may register its Vulkan layer in the registry. A real OBS install shares both, so
Ludra's uninstaller leaves them alone.

**License.** OBS is GPL-2.0-or-later. `SOURCE.txt` and the license are installed next to it.

## Release signing

Installed apps update themselves and only trust installers signed with the updater key. The release workflow keeps that
key away from third-party code: the job that runs npm and cargo gets no secrets, and the job that signs installs nothing
but the pinned Tauri CLI. Details, required repository settings and how to verify a release: [`releasing.md`](releasing.md).

## Dependencies and CI

- CI installs npm packages with `npm ci --ignore-scripts`, in every workflow. No dependency needs an install script
  today. If you add one that does, it won't work in CI; look for an alternative, or discuss it in the pull request.
- Third-party actions in the release and cache workflows are pinned to a commit SHA. Keep it that way when updating
  them, and check the new commit before pinning it.
- Keep dependencies few. Every package and crate runs with the developer's and CI's permissions.

## Steam OpenID 2.0 and Web API key

- Steam linking starts on the server (`ConnectSteam`) with a 256-bit random, single-use, 10-minute `state` token bound
  to the signed-in Ludra `user_id`. The desktop app never sends a SteamID.
- `GET /auth/steam/callback` consumes the state token once, verifies `openid.ns`, `openid.mode`, `openid.op_endpoint`,
  exact `openid.return_to`, `openid.claimed_id == openid.identity` against `https://steamcommunity.com/openid/id/<17 digits>`,
  required `openid.signed` fields, fresh non-replayed `openid.response_nonce`, and server-to-server `check_authentication`
  requiring `is_valid:true`. It shows no page: it always redirects to a fixed `steamcommunity.com` address, and only the app
  shows the result.
- `steam_links.steam_id` is unique so one Steam account can only be linked to one Ludra account.
- `LUDRA_STEAM_KEY` is only used server-side with redirects disabled and URL error redaction so it never reaches the
  desktop app or logs. Profile reads enforce `connections_visibility` on the server before returning the Steam link and
  the chosen games.
- Game pictures: the app only names a game and an art id, and the server resolves the address itself (Steam's image
  host or `*.steamgriddb.com` over HTTPS), so no client can make it fetch an arbitrary URL. Downloaded
  pictures are decoded and re-encoded as 256x256 JPEG, and are served with `nosniff` and a sandboxing
  `Content-Security-Policy`. `LUDRA_STEAMGRIDDB_KEY` is only used server-side.

## Files and images from other people

Photos, videos and files sent by others are untrusted, and small photos download on their own.

- Thumbnails are made in the app's main process, outside the WebView2 sandbox, so `src-tauri/src/rendition/` picks the
  decoder from the file's first bytes and only uses Windows' built-in JPEG, PNG and BMP decoders. Never let Windows
  choose the codec from the file: any installed codec could then parse it. Huge dimensions are refused before decoding.
- Video covers are a frame drawn by the webview, inside its sandbox.
- File names lose control and invisible characters (bidirectional overrides, zero-width characters) on the server and
  in the app, so a name can't pretend to have another extension.
- The app only reads files the user picked or downloaded; page code can't ask for any other path.
- Images served by the server (`/avatars`, `/animations`, `/banners`, `/group-avatars`) are sent with
  `Content-Security-Policy: default-src 'none'; sandbox`, so an image opened directly can't run anything.
