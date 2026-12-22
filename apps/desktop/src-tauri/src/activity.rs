use serde::Serialize;

#[derive(Serialize)]
pub struct DetectedActivity {
    pub name: String,
    pub icon: Option<String>,
}

#[cfg(windows)]
pub use win_impl::process_icon;

#[cfg(windows)]
mod win_impl {
    use super::DetectedActivity;
    use base64::Engine;
    use image::codecs::png::PngEncoder;
    use image::imageops::{FilterType, resize};
    use image::{ExtendedColorType, ImageEncoder, RgbaImage};
    use std::collections::{HashMap, HashSet};
    use std::ffi::c_void;
    use std::fs;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;
    use std::sync::{Mutex, OnceLock};
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
    use windows::Win32::Graphics::Gdi::{
        BI_RGB, BITMAP, BITMAPINFO, BITMAPINFOHEADER, CreateCompatibleDC, DIB_RGB_COLORS, DeleteDC,
        DeleteObject, GetDIBits, GetObjectW, HDC, HGDIOBJ,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
        QueryFullProcessImageNameW,
    };
    use windows::Win32::UI::Shell::ExtractIconExW;
    use windows::Win32::UI::WindowsAndMessaging::{
        DestroyIcon, EnumWindows, GetIconInfo, GetWindowTextLengthW, GetWindowTextW,
        GetWindowThreadProcessId, HICON, ICONINFO, IsWindowVisible,
    };
    use windows::core::{BOOL, PCWSTR, PWSTR};

    const ICON_OUTPUT_SIZE: u32 = 32;
    const MAX_ICON_SOURCE_SIZE: u32 = 512;
    const ICON_CACHE_LIMIT: usize = 64;

    struct WindowEntry {
        pid: u32,
        title: String,
    }

    struct IconGuard(HICON);

    impl Drop for IconGuard {
        fn drop(&mut self) {
            if !self.0.is_invalid() {
                unsafe {
                    let _ = DestroyIcon(self.0);
                }
            }
        }
    }

    struct GdiObjectGuard(HGDIOBJ);

    impl Drop for GdiObjectGuard {
        fn drop(&mut self) {
            if !self.0.is_invalid() {
                unsafe {
                    let _ = DeleteObject(self.0);
                }
            }
        }
    }

    struct DcGuard(HDC);

    impl Drop for DcGuard {
        fn drop(&mut self) {
            if !self.0.is_invalid() {
                unsafe {
                    let _ = DeleteDC(self.0);
                }
            }
        }
    }

    fn icon_cache() -> &'static Mutex<HashMap<String, Option<String>>> {
        static CACHE: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();
        CACHE.get_or_init(|| Mutex::new(HashMap::new()))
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

    fn bgra_to_rgba(color: &[u8], mask: Option<&[u8]>) -> Vec<u8> {
        let has_alpha = color.chunks_exact(4).any(|px| px[3] != 0);
        let mut rgba = Vec::with_capacity(color.len());
        for (i, px) in color.chunks_exact(4).enumerate() {
            let alpha = if has_alpha {
                px[3]
            } else if let Some(m) = mask {
                if m.get(i * 4).copied().unwrap_or(0) == 0 {
                    255
                } else {
                    0
                }
            } else {
                255
            };
            rgba.extend_from_slice(&[px[2], px[1], px[0], alpha]);
        }
        rgba
    }

    fn bitmap_info(width: u32, height: u32) -> BITMAPINFO {
        BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width as i32,
                biHeight: -(height as i32),
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        }
    }

    fn extract_exe_icon_png(exe_path: &str) -> Option<Vec<u8>> {
        let wide: Vec<u16> = Path::new(exe_path)
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();

        let mut large = HICON::default();
        let extracted =
            unsafe { ExtractIconExW(PCWSTR(wide.as_ptr()), 0, Some(&mut large), None, 1) };
        if extracted == 0 || large.is_invalid() {
            return None;
        }
        let _icon_guard = IconGuard(large);

        let mut info = ICONINFO::default();
        unsafe { GetIconInfo(large, &mut info).ok()? };
        let _color_guard = GdiObjectGuard(HGDIOBJ(info.hbmColor.0));
        let _mask_guard = GdiObjectGuard(HGDIOBJ(info.hbmMask.0));

        let has_color = !info.hbmColor.is_invalid();
        let target_bm = if has_color {
            info.hbmColor
        } else {
            info.hbmMask
        };
        if target_bm.is_invalid() {
            return None;
        }

        let mut bmp = BITMAP::default();
        let got = unsafe {
            GetObjectW(
                HGDIOBJ(target_bm.0),
                std::mem::size_of::<BITMAP>() as i32,
                Some(&mut bmp as *mut _ as *mut c_void),
            )
        };
        if got == 0 || bmp.bmWidth <= 0 || bmp.bmHeight <= 0 {
            return None;
        }

        let width = bmp.bmWidth as u32;
        let height = if has_color {
            bmp.bmHeight as u32
        } else {
            (bmp.bmHeight / 2) as u32
        };
        if width == 0
            || height == 0
            || width > MAX_ICON_SOURCE_SIZE
            || height > MAX_ICON_SOURCE_SIZE
        {
            return None;
        }

        let hdc = unsafe { CreateCompatibleDC(None) };
        if hdc.is_invalid() {
            return None;
        }
        let _dc_guard = DcGuard(hdc);

        let byte_len = (width as usize)
            .checked_mul(height as usize)?
            .checked_mul(4)?;
        let mut color_pixels = vec![0u8; byte_len];
        let mut color_bmi = bitmap_info(width, height);
        let lines = unsafe {
            GetDIBits(
                hdc,
                target_bm,
                0,
                height,
                Some(color_pixels.as_mut_ptr() as *mut c_void),
                &mut color_bmi,
                DIB_RGB_COLORS,
            )
        };
        if lines == 0 {
            return None;
        }

        let mask_pixels = if has_color && !info.hbmMask.is_invalid() {
            let mut buf = vec![0u8; byte_len];
            let mut mask_bmi = bitmap_info(width, height);
            let mask_lines = unsafe {
                GetDIBits(
                    hdc,
                    info.hbmMask,
                    0,
                    height,
                    Some(buf.as_mut_ptr() as *mut c_void),
                    &mut mask_bmi,
                    DIB_RGB_COLORS,
                )
            };
            if mask_lines > 0 { Some(buf) } else { None }
        } else {
            None
        };

        let rgba = bgra_to_rgba(&color_pixels, mask_pixels.as_deref());
        let img = RgbaImage::from_raw(width, height, rgba)?;
        let scaled = if width != ICON_OUTPUT_SIZE || height != ICON_OUTPUT_SIZE {
            resize(
                &img,
                ICON_OUTPUT_SIZE,
                ICON_OUTPUT_SIZE,
                FilterType::Lanczos3,
            )
        } else {
            img
        };

        let mut png = Vec::new();
        PngEncoder::new(&mut png)
            .write_image(
                scaled.as_raw(),
                scaled.width(),
                scaled.height(),
                ExtendedColorType::Rgba8,
            )
            .ok()?;
        Some(png)
    }

    fn cached_exe_icon(exe_path: &str) -> Option<String> {
        let key = exe_path.to_ascii_lowercase();
        if let Ok(cache) = icon_cache().lock()
            && let Some(hit) = cache.get(&key)
        {
            return hit.clone();
        }
        let encoded = extract_exe_icon_png(exe_path)
            .map(|png| base64::engine::general_purpose::STANDARD.encode(png));
        if let Ok(mut cache) = icon_cache().lock() {
            if cache.len() >= ICON_CACHE_LIMIT {
                cache.clear();
            }
            cache.insert(key, encoded.clone());
        }
        encoded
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
        static MANIFESTS: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();
        let manifests = MANIFESTS.get_or_init(|| Mutex::new(HashMap::new()));
        let cache_key = format!("{}|{target_dir}", steamapps_dir.to_ascii_lowercase());
        if let Some(known) = manifests.lock().ok()?.get(&cache_key) {
            return known.clone();
        }
        let found = read_steam_manifest(steamapps_dir, &target_dir);
        if let Ok(mut cache) = manifests.lock() {
            if cache.len() >= ICON_CACHE_LIMIT {
                cache.clear();
            }
            cache.insert(cache_key, found.clone());
        }
        found
    }

    fn read_steam_manifest(steamapps_dir: &str, target_dir: &str) -> Option<String> {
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

    pub fn process_icon(pid: u32) -> Option<String> {
        cached_exe_icon(&process_path(pid)?)
    }

    pub fn detect() -> Option<DetectedActivity> {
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
                let icon = cached_exe_icon(&exe_path);
                return Some(DetectedActivity { name, icon });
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

        #[test]
        fn converts_bgra_with_alpha_and_mask_fallback() {
            let argb = [255, 125, 199, 200, 10, 20, 30, 0];
            assert_eq!(
                bgra_to_rgba(&argb, None),
                vec![199, 125, 255, 200, 30, 20, 10, 0]
            );

            let legacy = [255, 125, 199, 0, 10, 20, 30, 0];
            let mask = [0, 0, 0, 0, 255, 255, 255, 0];
            assert_eq!(
                bgra_to_rgba(&legacy, Some(&mask)),
                vec![199, 125, 255, 255, 30, 20, 10, 0]
            );
        }

        #[test]
        fn extracts_png_icon_from_windows_executable() {
            let png = extract_exe_icon_png(r"C:\Windows\explorer.exe")
                .expect("expected explorer.exe to contain an icon");
            assert!(png.starts_with(b"\x89PNG\r\n\x1a\n"));
            let decoded = image::load_from_memory(&png).expect("valid PNG bytes");
            assert_eq!(decoded.width(), ICON_OUTPUT_SIZE);
            assert_eq!(decoded.height(), ICON_OUTPUT_SIZE);
        }
    }
}

#[tauri::command]
pub async fn detect_game_activity() -> Option<DetectedActivity> {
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
