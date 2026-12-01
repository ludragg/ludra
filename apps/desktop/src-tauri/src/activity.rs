#[cfg(windows)]
mod win_impl {
    use std::collections::HashSet;
    use std::fs;
    use std::path::Path;
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
        QueryFullProcessImageNameW,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId,
        IsWindowVisible,
    };
    use windows::core::{BOOL, PWSTR};

    struct WindowEntry {
        pid: u32,
        title: String,
    }

    const KNOWN_GAMES: &[(&str, &str)] = &[
        ("bf6.exe", "Battlefield 6"),
        ("bf2042.exe", "Battlefield 2042"),
        ("cs2.exe", "Counter-Strike 2"),
        ("valorant-win64-shipping.exe", "Valorant"),
        ("valorant.exe", "Valorant"),
        ("league of legends.exe", "League of Legends"),
        ("fortniteclient-win64-shipping.exe", "Fortnite"),
        ("gta5.exe", "Grand Theft Auto V"),
        ("gta5_enhanced.exe", "Grand Theft Auto V"),
        ("robloxplayerbeta.exe", "Roblox"),
        ("dota2.exe", "Dota 2"),
        ("rocketleague.exe", "Rocket League"),
        ("r5apex.exe", "Apex Legends"),
        ("r5apex_dx12.exe", "Apex Legends"),
        ("overwatch.exe", "Overwatch 2"),
        ("cod.exe", "Call of Duty"),
        ("bg3.exe", "Baldur's Gate 3"),
        ("bg3_dx11.exe", "Baldur's Gate 3"),
        ("rainbowsix.exe", "Rainbow Six Siege"),
        ("rainbowsix_dx11.exe", "Rainbow Six Siege"),
        ("deadbydaylight-win64-shipping.exe", "Dead by Daylight"),
        ("cyberpunk2077.exe", "Cyberpunk 2077"),
        ("eldenring.exe", "Elden Ring"),
        ("tslgame.exe", "PUBG: Battlegrounds"),
        ("rustclient.exe", "Rust"),
        ("stardew valley.exe", "Stardew Valley"),
        ("terraria.exe", "Terraria"),
        ("hollow_knight.exe", "Hollow Knight"),
        ("palworld-win64-shipping.exe", "Palworld"),
        ("helldivers2.exe", "Helldivers 2"),
        ("fc25.exe", "EA SPORTS FC 25"),
        ("rdr2.exe", "Red Dead Redemption 2"),
        ("witcher3.exe", "The Witcher 3"),
        ("genshinimpact.exe", "Genshin Impact"),
        ("warframe.x64.exe", "Warframe"),
        ("destiny2.exe", "Destiny 2"),
        ("tf_win64.exe", "Team Fortress 2"),
        ("left4dead2.exe", "Left 4 Dead 2"),
        ("phasmophobia.exe", "Phasmophobia"),
        ("lethal company.exe", "Lethal Company"),
        ("escapefromtarkov.exe", "Escape from Tarkov"),
        ("wow.exe", "World of Warcraft"),
        ("wowclassic.exe", "World of Warcraft Classic"),
        ("pathofexile.exe", "Path of Exile 2"),
        ("pathofexilesteam.exe", "Path of Exile 2"),
        ("diablo iv.exe", "Diablo IV"),
        ("sotgame.exe", "Sea of Thieves"),
        ("marvel-win64-shipping.exe", "Marvel Rivals"),
    ];

    const EXCLUDED_EXES: &[&str] = &[
        "ludra.exe",
        "ludradev.exe",
        "ludradev-panel.exe",
        "explorer.exe",
        "taskmgr.exe",
        "systemsettings.exe",
        "applicationframehost.exe",
        "shellexperiencehost.exe",
        "startmenuexperiencehost.exe",
        "searchhost.exe",
        "textinputhost.exe",
        "lockapp.exe",
        "chrome.exe",
        "msedge.exe",
        "firefox.exe",
        "brave.exe",
        "opera.exe",
        "opera_gx.exe",
        "vivaldi.exe",
        "discord.exe",
        "discordptb.exe",
        "discordcanary.exe",
        "spotify.exe",
        "steam.exe",
        "steamwebhelper.exe",
        "epicgameslauncher.exe",
        "eadesktop.exe",
        "eabackgroundservice.exe",
        "riotclientux.exe",
        "riotclientservices.exe",
        "upc.exe",
        "ubisoftconnect.exe",
        "battle.net.exe",
        "xboxpcapp.exe",
        "obs64.exe",
        "obs32.exe",
        "code.exe",
        "cursor.exe",
        "devenv.exe",
        "rider64.exe",
        "idea64.exe",
        "windowsterminal.exe",
        "powershell.exe",
        "pwsh.exe",
        "cmd.exe",
        "notepad.exe",
        "vlc.exe",
        "mpv.exe",
        "telegram.exe",
        "whatsapp.exe",
        "slack.exe",
        "teams.exe",
        "ms-teams.exe",
        "unitycrashhandler64.exe",
        "unitycrashhandler32.exe",
        "crashreportclient.exe",
        "easyanticheat_eos.exe",
        "beservice.exe",
    ];

    const GAME_PATH_MARKERS: &[&str] = &[
        "\\steamapps\\common\\",
        "\\epic games\\",
        "\\riot games\\",
        "\\ubisoft game launcher\\games\\",
        "\\ea games\\",
        "\\origin games\\",
        "\\xboxgames\\",
        "\\gog galaxy\\games\\",
    ];

    const SYSTEM_PATH_MARKERS: &[&str] = &[
        "\\windows\\",
        "\\program files\\windowsapps\\",
        "\\microsoft\\edge",
        "\\google\\chrome",
        "\\mozilla firefox\\",
        "\\programs\\microsoft vs code\\",
    ];

    unsafe extern "system" fn enum_window(hwnd: HWND, lparam: LPARAM) -> BOOL {
        unsafe {
            if !IsWindowVisible(hwnd).as_bool() {
                return BOOL(1);
            }
            let len = GetWindowTextLengthW(hwnd);
            if len <= 0 {
                return BOOL(1);
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == 0 {
                return BOOL(1);
            }
            let mut title_buf = vec![0u16; (len as usize) + 1];
            let copied = GetWindowTextW(hwnd, &mut title_buf);
            let title = String::from_utf16_lossy(&title_buf[..copied as usize])
                .trim()
                .to_string();
            if title.is_empty() {
                return BOOL(1);
            }
            let list = &mut *(lparam.0 as *mut Vec<WindowEntry>);
            list.push(WindowEntry { pid, title });
            BOOL(1)
        }
    }

    fn process_path(pid: u32) -> Option<String> {
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buf = vec![0u16; 1024];
            let mut len = buf.len() as u32;
            let result = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                PWSTR(buf.as_mut_ptr()),
                &mut len,
            );
            let _ = CloseHandle(handle);
            result.ok()?;
            let path = String::from_utf16_lossy(&buf[..len as usize]);
            if path.is_empty() { None } else { Some(path) }
        }
    }

    fn steam_manifest_name(exe_path: &str) -> Option<String> {
        let lower = exe_path.to_ascii_lowercase();
        let marker = "\\steamapps\\common\\";
        let idx = lower.find(marker)?;
        let steamapps_dir = &exe_path[..idx + "\\steamapps".len()];
        let after = &exe_path[idx + marker.len()..];
        let install_dir = after.split('\\').next()?.trim();
        if install_dir.is_empty() {
            return None;
        }
        let target_dir = install_dir.to_ascii_lowercase();
        let entries = fs::read_dir(steamapps_dir).ok()?;
        for entry in entries.flatten() {
            let fname = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if !fname.starts_with("appmanifest_") || !fname.ends_with(".acf") {
                continue;
            }
            let content = match fs::read_to_string(entry.path()) {
                Ok(c) => c,
                Err(_) => continue,
            };
            let Some(dir) = acf_value(&content, "installdir") else {
                continue;
            };
            if dir.to_ascii_lowercase() != target_dir {
                continue;
            }
            if let Some(name) = acf_value(&content, "name") {
                let clean = name.trim();
                if !clean.is_empty() {
                    return Some(clean.to_string());
                }
            }
        }
        None
    }

    fn acf_value(content: &str, key: &str) -> Option<String> {
        let needle = format!("\"{}\"", key);
        for line in content.lines() {
            let trimmed = line.trim();
            if !trimmed.to_ascii_lowercase().starts_with(&needle) {
                continue;
            }
            let rest = trimmed[needle.len()..].trim();
            if let Some(stripped) = rest.strip_prefix('"')
                && let Some(end) = stripped.find('"')
            {
                return Some(stripped[..end].to_string());
            }
        }
        None
    }

    fn has_game_engine_files(exe_path: &str) -> bool {
        let Some(dir) = Path::new(exe_path).parent() else {
            return false;
        };
        dir.join("UnityPlayer.dll").exists()
            || dir.join("steam_api64.dll").exists()
            || dir.join("steam_api.dll").exists()
    }

    fn match_known(exe_lower: &str, title_lower: &str) -> Option<&'static str> {
        if exe_lower == "javaw.exe" || exe_lower == "java.exe" {
            if title_lower.contains("minecraft") {
                return Some("Minecraft");
            }
            return None;
        }
        KNOWN_GAMES
            .iter()
            .find(|(exe, _)| *exe == exe_lower)
            .map(|(_, name)| *name)
    }

    fn is_excluded(exe_lower: &str, path_lower: &str) -> bool {
        if EXCLUDED_EXES.contains(&exe_lower) {
            return true;
        }
        if exe_lower.contains("launcher")
            || exe_lower.contains("updater")
            || exe_lower.contains("crash")
            || exe_lower.contains("setup")
            || exe_lower.contains("installer")
            || exe_lower.contains("unins")
        {
            return true;
        }
        SYSTEM_PATH_MARKERS.iter().any(|m| path_lower.contains(m))
    }

    fn detect_candidate(entry: &WindowEntry, exe_path: &str) -> Option<String> {
        let exe_name = Path::new(exe_path)
            .file_name()?
            .to_string_lossy()
            .to_string();
        let exe_lower = exe_name.to_ascii_lowercase();
        let path_lower = exe_path.to_ascii_lowercase();
        let title_lower = entry.title.to_ascii_lowercase();

        if let Some(known) = match_known(&exe_lower, &title_lower) {
            return Some(known.to_string());
        }

        if is_excluded(&exe_lower, &path_lower) {
            return None;
        }

        if let Some(steam_name) = steam_manifest_name(exe_path) {
            return Some(steam_name);
        }

        let in_game_dir = GAME_PATH_MARKERS.iter().any(|m| path_lower.contains(m));
        let unreal_bin = exe_lower.ends_with("-win64-shipping.exe")
            || exe_lower.ends_with("-win32-shipping.exe");
        let engine_hint = has_game_engine_files(exe_path);

        if !in_game_dir && !unreal_bin && !engine_hint {
            return None;
        }

        let title = entry.title.trim();
        if title.len() >= 2 && title.len() <= 80 {
            return Some(title.to_string());
        }

        let stem = Path::new(exe_path)
            .file_stem()?
            .to_string_lossy()
            .trim()
            .to_string();
        if stem.is_empty() { None } else { Some(stem) }
    }

    pub fn detect() -> Option<String> {
        let mut windows: Vec<WindowEntry> = Vec::new();
        unsafe {
            let _ = EnumWindows(Some(enum_window), LPARAM(&mut windows as *mut _ as isize));
        }

        let mut seen = HashSet::new();
        for entry in windows {
            if !seen.insert(entry.pid) {
                continue;
            }
            let Some(exe_path) = process_path(entry.pid) else {
                continue;
            };
            if let Some(name) = detect_candidate(&entry, &exe_path) {
                return Some(name);
            }
        }
        None
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn entry(title: &str) -> WindowEntry {
            WindowEntry {
                pid: 1,
                title: title.to_string(),
            }
        }

        #[test]
        fn detects_known_game() {
            assert_eq!(
                detect_candidate(&entry("Counter-Strike 2"), r"D:\Games\cs2\cs2.exe").as_deref(),
                Some("Counter-Strike 2")
            );
        }

        #[test]
        fn ignores_non_game_window_titles() {
            assert_eq!(
                detect_candidate(
                    &entry("Confidential Contract.pdf - SumatraPDF"),
                    r"C:\Program Files\SumatraPDF\SumatraPDF.exe"
                ),
                None
            );
            assert_eq!(
                detect_candidate(
                    &entry("private_recording.mkv - PotPlayer"),
                    r"C:\Program Files\DAUM\PotPlayer\PotPlayerMini64.exe"
                ),
                None
            );
        }

        #[test]
        fn detects_game_from_launcher_folder_or_unreal_binary() {
            assert_eq!(
                detect_candidate(
                    &entry("Hades"),
                    r"C:\Program Files\Epic Games\Hades\Hades.exe"
                )
                .as_deref(),
                Some("Hades")
            );
            assert_eq!(
                detect_candidate(
                    &entry("Expedition 33"),
                    r"D:\Games\Expedition33\Binaries\Win64\Sandfall-Win64-Shipping.exe"
                )
                .as_deref(),
                Some("Expedition 33")
            );
        }

        #[test]
        fn excludes_launchers_inside_game_directories() {
            assert_eq!(
                detect_candidate(
                    &entry("Epic Games Launcher"),
                    r"C:\Program Files\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe"
                ),
                None
            );
        }
    }
}

#[tauri::command]
pub async fn detect_game_activity() -> Option<String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(win_impl::detect)
            .await
            .ok()
            .flatten()
    }
    #[cfg(not(windows))]
    {
        None
    }
}
