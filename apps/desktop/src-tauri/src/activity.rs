use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct RunningProcess {
    pub name: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(rename = "gameHint", skip_serializing_if = "Option::is_none")]
    pub game_hint: Option<bool>,
    #[serde(rename = "detectedName", skip_serializing_if = "Option::is_none")]
    pub detected_name: Option<String>,
    #[serde(rename = "iconUrl", skip_serializing_if = "Option::is_none")]
    pub icon_url: Option<String>,
    #[serde(rename = "isCoverArt", skip_serializing_if = "Option::is_none")]
    pub is_cover_art: Option<bool>,
}

#[cfg(windows)]
mod win_impl {
    use super::RunningProcess;
    use base64::Engine;
    use base64::engine::general_purpose::STANDARD as BASE64;
    use std::collections::{HashMap, HashSet};
    use std::fs;
    use std::os::windows::process::CommandExt;
    use std::path::{Path, PathBuf};
    use std::sync::{Mutex, OnceLock};
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, RECT};
    use windows::Win32::Graphics::Gdi::{
        BI_RGB, BITMAP, BITMAPINFO, BITMAPINFOHEADER, CreateCompatibleDC, DIB_RGB_COLORS, DeleteDC,
        DeleteObject, GetDIBits, GetMonitorInfoW, GetObjectW, MONITOR_DEFAULTTONEAREST,
        MONITORINFO, MonitorFromWindow,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
        QueryFullProcessImageNameW,
    };
    use windows::Win32::UI::Shell::ExtractIconExW;
    use windows::Win32::UI::WindowsAndMessaging::{
        DestroyIcon, EnumWindows, GetIconInfo, GetWindowRect, GetWindowTextLengthW, GetWindowTextW,
        GetWindowThreadProcessId, HICON, ICONINFO, IsIconic, IsWindowVisible,
    };
    use windows::core::{BOOL, PCWSTR, PWSTR};

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    static ICON_CACHE: OnceLock<Mutex<HashMap<String, (String, bool)>>> = OnceLock::new();
    static FULLSCREEN_PATHS: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();

    #[derive(Clone)]
    struct WindowMeta {
        title: String,
        fullscreen: bool,
    }

    fn icon_cache() -> &'static Mutex<HashMap<String, (String, bool)>> {
        ICON_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
    }

    fn fullscreen_paths() -> &'static Mutex<HashSet<String>> {
        FULLSCREEN_PATHS.get_or_init(|| Mutex::new(HashSet::new()))
    }

    fn parse_csv_line(line: &str) -> Vec<String> {
        let mut fields = Vec::new();
        let mut current = String::new();
        let mut in_quotes = false;
        let mut chars = line.chars().peekable();

        while let Some(ch) = chars.next() {
            if ch == '"' {
                if in_quotes && chars.peek() == Some(&'"') {
                    current.push('"');
                    let _ = chars.next();
                } else {
                    in_quotes = !in_quotes;
                }
            } else if ch == ',' && !in_quotes {
                fields.push(std::mem::take(&mut current));
            } else {
                current.push(ch);
            }
        }
        fields.push(current);
        fields
    }

    fn is_excluded_exe(exe: &str, path_lower: &str, title_lower: &str) -> bool {
        if exe.is_empty() {
            return true;
        }
        const EXCLUDED_EXES: &[&str] = &[
            "explorer.exe",
            "taskmgr.exe",
            "perfmon.exe",
            "mmc.exe",
            "regedit.exe",
            "control.exe",
            "systemsettings.exe",
            "applicationframehost.exe",
            "shellexperiencehost.exe",
            "startmenuexperiencehost.exe",
            "searchhost.exe",
            "searchapp.exe",
            "textinputhost.exe",
            "lockapp.exe",
            "snippingtool.exe",
            "screenclippinghost.exe",
            "calculatorapp.exe",
            "photos.exe",
            "microsoft.photos.exe",
            "mspaint.exe",
            "paint.exe",
            "notepad.exe",
            "wordpad.exe",
            "msiexec.exe",
            "rundll32.exe",
            "dllhost.exe",
            "svchost.exe",
            "dwm.exe",
            "chrome.exe",
            "msedge.exe",
            "firefox.exe",
            "opera.exe",
            "opera_gx.exe",
            "brave.exe",
            "vivaldi.exe",
            "arc.exe",
            "msedgewebview2.exe",
            "cefsharp.browsersubprocess.exe",
            "qtwebengineprocess.exe",
            "code.exe",
            "cursor.exe",
            "windsurf.exe",
            "antigravity.exe",
            "devenv.exe",
            "rider64.exe",
            "idea64.exe",
            "webstorm64.exe",
            "pycharm64.exe",
            "sublime_text.exe",
            "notepad++.exe",
            "windowsterminal.exe",
            "wt.exe",
            "powershell.exe",
            "pwsh.exe",
            "cmd.exe",
            "conhost.exe",
            "node.exe",
            "python.exe",
            "ludra.exe",
            "discord.exe",
            "discordptb.exe",
            "discordcanary.exe",
            "telegram.exe",
            "whatsapp.exe",
            "slack.exe",
            "teams.exe",
            "ms-teams.exe",
            "zoom.exe",
            "spotify.exe",
            "vlc.exe",
            "mpv.exe",
            "obs64.exe",
            "obs32.exe",
            "medal.exe",
            "overwolf.exe",
            "winword.exe",
            "excel.exe",
            "powerpnt.exe",
            "outlook.exe",
            "acrobat.exe",
            "photoshop.exe",
            "blender.exe",
            "figma.exe",
            "notion.exe",
            "obsidian.exe",
            "steam.exe",
            "steamwebhelper.exe",
            "steamservice.exe",
            "gameoverlayui.exe",
            "epicgameslauncher.exe",
            "epicwebhelper.exe",
            "eosoverlayrenderer-win64-shipping.exe",
            "eosoverlayrenderer-win32-shipping.exe",
            "eadesktop.exe",
            "eabackgroundservice.exe",
            "ealocalhostsvc.exe",
            "ealauncher.exe",
            "ealaunchhelper.exe",
            "origin.exe",
            "upc.exe",
            "ubisoftconnect.exe",
            "ubisoftgamelauncher.exe",
            "battle.net.exe",
            "agent.exe",
            "riotclientservices.exe",
            "riotclientux.exe",
            "riotclientuxrender.exe",
            "vgc.exe",
            "vgtray.exe",
            "goggalaxy.exe",
            "galaxyclient.exe",
            "xboxpcapp.exe",
            "xboxapp.exe",
            "gamingservices.exe",
            "gamebar.exe",
            "launcher.exe",
            "gamelauncher.exe",
            "playnite.desktopapp.exe",
            "curseforge.exe",
            "prismlauncher.exe",
            "hyp.exe",
            "hoyoplay.exe",
            "wallpaper32.exe",
            "wallpaper64.exe",
            "rtss.exe",
            "msiafterburner.exe",
            "nvidia overlay.exe",
            "nvidia share.exe",
            "nvidia app.exe",
            "nvcontainer.exe",
            "radeonsoftware.exe",
            "lghub.exe",
            "icue.exe",
            "razercentral.exe",
            "losslessscaling.exe",
            "unity.exe",
            "unityhub.exe",
            "unrealeditor.exe",
            "ue4editor.exe",
            "ue5editor.exe",
        ];
        if EXCLUDED_EXES.contains(&exe) {
            return true;
        }
        const BAD_SUBSTRS: &[&str] = &[
            "crashhandler",
            "crashreporter",
            "crashpad",
            "easyanticheat",
            "battleye",
            "beservice",
            "eaanticheat",
            "vcredist",
            "dxsetup",
            "unins",
            "uninstall",
            "installer",
            "updater",
            "patcher",
            "bootstrapper",
            "webhelper",
            "browsersubprocess",
            "qtwebengine",
            "overlayrenderer",
        ];
        if BAD_SUBSTRS.iter().any(|s| exe.contains(s)) {
            return true;
        }
        const BAD_PATHS: &[&str] = &[
            "\\windows\\",
            "\\program files\\common files\\",
            "\\program files (x86)\\common files\\",
            "\\riot games\\riot client\\",
            "\\epic games\\launcher\\",
            "\\electronic arts\\ea desktop\\",
            "\\rockstar games\\launcher\\",
            "\\rockstar games\\social club\\",
            "\\appdata\\local\\discord\\",
            "\\appdata\\local\\google\\",
            "\\appdata\\local\\microsoft\\",
            "\\appdata\\local\\programs\\microsoft vs code\\",
            "\\appdata\\local\\programs\\cursor\\",
            "\\appdata\\local\\programs\\antigravity\\",
            "\\appdata\\roaming\\spotify\\",
            "\\program files\\windowsapps\\microsoft.",
        ];
        if !path_lower.is_empty() && BAD_PATHS.iter().any(|frag| path_lower.contains(frag)) {
            return true;
        }
        if title_lower.contains("godot engine - project manager")
            || title_lower.contains("unreal editor")
        {
            return true;
        }
        false
    }

    fn is_detected_game(
        exe: &str,
        exe_path: &str,
        has_window: bool,
        is_fullscreen: bool,
        title_lower: &str,
    ) -> bool {
        let path_lower = exe_path.replace('/', "\\").to_ascii_lowercase();
        if is_excluded_exe(exe, &path_lower, title_lower) {
            return false;
        }
        if exe.ends_with("-win64-shipping.exe")
            || exe.ends_with("-win32-shipping.exe")
            || exe.ends_with("-wingdk-shipping.exe")
        {
            return true;
        }
        const GAME_PATH_FRAGS: &[&str] = &[
            "\\steamapps\\common\\",
            "\\epic games\\",
            "\\riot games\\",
            "\\ea games\\",
            "\\origin games\\",
            "\\electronic arts\\",
            "\\ubisoft\\ubisoft game launcher\\games\\",
            "\\gog galaxy\\games\\",
            "\\gog games\\",
            "\\xboxgames\\",
            "\\modifiablewindowsapps\\",
            "\\rockstar games\\",
            "\\hoyoplay\\games\\",
            "\\mihoyo\\",
            "\\kuro games\\",
            "\\games\\",
            "\\jogos\\",
            "\\pc games\\",
            "\\fivem\\",
            "\\redm\\",
            "\\roblox\\",
            "\\minecraft\\",
            "\\binaries\\win64\\",
            "\\binaries\\win32\\",
        ];
        if !path_lower.is_empty() && GAME_PATH_FRAGS.iter().any(|f| path_lower.contains(f)) {
            return true;
        }
        if (has_window || is_fullscreen) && !exe_path.is_empty() {
            const ENGINE_DLLS: &[&str] = &[
                "unityplayer.dll",
                "gameassembly.dll",
                "steam_api64.dll",
                "steam_api.dll",
                "eossdk-win64-shipping.dll",
                "galaxy64.dll",
                "nvngx_dlss.dll",
                "sl.interposer.dll",
                "bink2w64.dll",
                "fmodstudio.dll",
                "fmod.dll",
                "aksoundengine.dll",
                "crysystem.dll",
                "tier0.dll",
                "physx3_x64.dll",
                "xinput1_3.dll",
                "openal32.dll",
            ];
            let mut dir_opt = Path::new(exe_path).parent();
            for depth in 0..3 {
                let Some(dir) = dir_opt else { break };
                if let Ok(entries) = fs::read_dir(dir) {
                    for entry in entries.flatten() {
                        let fname = entry.file_name().to_string_lossy().to_ascii_lowercase();
                        if ENGINE_DLLS.contains(&fname.as_str()) {
                            return true;
                        }
                        if depth == 0
                            && (fname.ends_with("_data")
                                || fname.ends_with(".pck")
                                || fname == "renpy")
                        {
                            return true;
                        }
                    }
                }
                dir_opt = dir.parent();
            }
        }
        if is_fullscreen
            && !path_lower.is_empty()
            && !path_lower.contains("\\appdata\\local\\programs\\")
            && !path_lower.contains("\\program files\\microsoft")
        {
            return true;
        }
        false
    }

    fn try_get_process_path(pid: u32) -> String {
        unsafe {
            let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
                return String::new();
            };
            let mut buf = vec![0u16; 1024];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                PWSTR(buf.as_mut_ptr()),
                &mut len,
            )
            .is_ok();
            let _ = CloseHandle(handle);
            if ok && len > 0 {
                String::from_utf16_lossy(&buf[..len as usize])
            } else {
                String::new()
            }
        }
    }

    fn collect_visible_windows() -> HashMap<u32, WindowMeta> {
        unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
            unsafe {
                if !IsWindowVisible(hwnd).as_bool() {
                    return BOOL(1);
                }
                let iconic = IsIconic(hwnd).as_bool();
                let mut w = 0i32;
                let mut h = 0i32;
                if !iconic {
                    let mut rc = RECT::default();
                    if GetWindowRect(hwnd, &mut rc).is_err() {
                        return BOOL(1);
                    }
                    w = rc.right - rc.left;
                    h = rc.bottom - rc.top;
                    if w < 200 || h < 150 {
                        return BOOL(1);
                    }
                }
                let len = GetWindowTextLengthW(hwnd);
                if len <= 0 {
                    return BOOL(1);
                }
                let mut buf = vec![0u16; (len + 2) as usize];
                let copied = GetWindowTextW(hwnd, &mut buf);
                if copied <= 0 {
                    return BOOL(1);
                }
                let title = String::from_utf16_lossy(&buf[..copied as usize])
                    .trim()
                    .to_string();
                if title.is_empty() {
                    return BOOL(1);
                }
                let mut pid = 0u32;
                let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid));
                if pid == 0 {
                    return BOOL(1);
                }
                let mut fullscreen = false;
                if !iconic {
                    let hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
                    if !hmon.is_invalid() {
                        let mut mi = MONITORINFO {
                            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                            ..Default::default()
                        };
                        if GetMonitorInfoW(hmon, &mut mi).as_bool() {
                            let mw = mi.rcMonitor.right - mi.rcMonitor.left;
                            let mh = mi.rcMonitor.bottom - mi.rcMonitor.top;
                            if mw > 0 && mh > 0 && w * 100 >= mw * 95 && h * 100 >= mh * 95 {
                                fullscreen = true;
                            }
                        }
                    }
                }
                let map = &mut *(lparam.0 as *mut HashMap<u32, WindowMeta>);
                let replace = match map.get(&pid) {
                    None => true,
                    Some(prev) => fullscreen && !prev.fullscreen,
                };
                if replace {
                    map.insert(pid, WindowMeta { title, fullscreen });
                }
                BOOL(1)
            }
        }

        let mut map: HashMap<u32, WindowMeta> = HashMap::new();
        unsafe {
            let _ = EnumWindows(Some(enum_proc), LPARAM(&mut map as *mut _ as isize));
        }
        map
    }

    fn extract_acf_field(content: &str, key: &str) -> Option<String> {
        let needle = format!("\"{}\"", key.to_ascii_lowercase());
        for line in content.lines() {
            let trimmed = line.trim();
            let lower = trimmed.to_ascii_lowercase();
            if lower.starts_with(&needle) {
                let rest = trimmed[needle.len()..].trim();
                if let Some(stripped) = rest.strip_prefix('"') {
                    if let Some(end) = stripped.find('"') {
                        return Some(stripped[..end].to_string());
                    }
                }
            }
        }
        None
    }

    fn find_steam_meta(exe_path: &str) -> Option<(String, Option<(PathBuf, bool)>)> {
        let norm = exe_path.replace('/', "\\");
        let lower = norm.to_ascii_lowercase();
        let idx = lower.find("\\steamapps\\common\\")?;
        let steamapps = PathBuf::from(&norm[..idx + "\\steamapps".len()]);
        let after = &norm[idx + "\\steamapps\\common\\".len()..];
        let folder = after.split('\\').next()?.to_string();
        let folder_lower = folder.to_ascii_lowercase();

        let mut found_id = String::new();
        let mut found_name = folder.clone();
        if let Ok(entries) = fs::read_dir(&steamapps) {
            for entry in entries.flatten() {
                let fname = entry.file_name().to_string_lossy().to_ascii_lowercase();
                if !(fname.starts_with("appmanifest_") && fname.ends_with(".acf")) {
                    continue;
                }
                if let Ok(text) = fs::read_to_string(entry.path()) {
                    let installdir = extract_acf_field(&text, "installdir")
                        .unwrap_or_default()
                        .to_ascii_lowercase();
                    if installdir == folder_lower {
                        found_id = extract_acf_field(&text, "appid").unwrap_or_default();
                        if let Some(n) = extract_acf_field(&text, "name") {
                            if !n.is_empty() {
                                found_name = n;
                            }
                        }
                        break;
                    }
                }
            }
        }

        let mut artwork = None;
        if !found_id.is_empty() {
            let mut cache_roots = Vec::new();
            if let Some(parent) = steamapps.parent() {
                cache_roots.push(parent.join("appcache").join("librarycache"));
            }
            cache_roots.push(PathBuf::from(
                r"C:\Program Files (x86)\Steam\appcache\librarycache",
            ));
            cache_roots.push(PathBuf::from(
                r"C:\Program Files\Steam\appcache\librarycache",
            ));

            'outer: for root in cache_roots {
                if !root.exists() {
                    continue;
                }
                let sub = root.join(&found_id);
                if sub.is_dir() {
                    for cand in [
                        "library_600x900.jpg",
                        "library_capsule.jpg",
                        "header.jpg",
                        "library_600x900.png",
                    ] {
                        let p = sub.join(cand);
                        if p.is_file() {
                            artwork = Some((p, true));
                            break 'outer;
                        }
                    }
                }
                for (cand, is_cover) in [
                    (format!("{found_id}_library_600x900.jpg"), true),
                    (format!("{found_id}_library_capsule.jpg"), true),
                    (format!("{found_id}_header.jpg"), true),
                    (format!("{found_id}_icon.jpg"), false),
                    (format!("{found_id}_icon.png"), false),
                ] {
                    let p = root.join(cand);
                    if p.is_file() {
                        artwork = Some((p, is_cover));
                        break 'outer;
                    }
                }
            }
        }

        Some((found_name, artwork))
    }

    fn encode_file_to_data_uri(file_path: &Path) -> Option<String> {
        let bytes = fs::read(file_path).ok()?;
        if bytes.is_empty() {
            return None;
        }
        let ext = file_path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let mime = if ext == "png" {
            "image/png"
        } else {
            "image/jpeg"
        };

        if mime == "image/jpeg" && bytes.len() > 90_000 {
            if let Ok(img) = image::load_from_memory_with_format(&bytes, image::ImageFormat::Jpeg) {
                let thumb = img.resize_to_fill(128, 128, image::imageops::FilterType::Triangle);
                let mut out = Vec::new();
                let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 85);
                if enc.encode_image(&thumb.to_rgb8()).is_ok() {
                    return Some(format!("data:image/jpeg;base64,{}", BASE64.encode(out)));
                }
            }
        }
        if bytes.len() <= 160_000 {
            return Some(format!("data:{mime};base64,{}", BASE64.encode(bytes)));
        }
        None
    }

    fn extract_exe_icon_data_uri(exe_path: &str) -> Option<String> {
        let wide: Vec<u16> = exe_path.encode_utf16().chain(std::iter::once(0)).collect();
        unsafe {
            let mut large_icon = HICON::default();
            let extracted =
                ExtractIconExW(PCWSTR(wide.as_ptr()), 0, Some(&mut large_icon), None, 1);
            if extracted == 0 || large_icon.is_invalid() {
                return None;
            }
            let mut icon_info = ICONINFO::default();
            let ok_info = GetIconInfo(large_icon, &mut icon_info).is_ok();
            let _ = DestroyIcon(large_icon);
            if !ok_info {
                return None;
            }

            let hbm_color = icon_info.hbmColor;
            let hbm_mask = icon_info.hbmMask;
            let result = (|| -> Option<String> {
                if hbm_color.is_invalid() {
                    return None;
                }
                let mut bm = BITMAP::default();
                let got = GetObjectW(
                    hbm_color.into(),
                    std::mem::size_of::<BITMAP>() as i32,
                    Some(&mut bm as *mut _ as *mut _),
                );
                if got == 0 || bm.bmWidth <= 0 || bm.bmHeight <= 0 {
                    return None;
                }
                let w = bm.bmWidth as usize;
                let h = bm.bmHeight as usize;
                let mut bmi = BITMAPINFO {
                    bmiHeader: BITMAPINFOHEADER {
                        biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                        biWidth: bm.bmWidth,
                        biHeight: -bm.bmHeight,
                        biPlanes: 1,
                        biBitCount: 32,
                        biCompression: BI_RGB.0,
                        ..Default::default()
                    },
                    ..Default::default()
                };
                let mut bgra = vec![0u8; w * h * 4];
                let hdc = CreateCompatibleDC(None);
                let lines = GetDIBits(
                    hdc,
                    hbm_color,
                    0,
                    h as u32,
                    Some(bgra.as_mut_ptr() as *mut _),
                    &mut bmi,
                    DIB_RGB_COLORS,
                );
                let _ = DeleteDC(hdc);
                if lines == 0 {
                    return None;
                }

                let mut rgb = Vec::with_capacity(w * h * 3);
                for px in bgra.chunks_exact(4) {
                    let b = px[0] as u32;
                    let g = px[1] as u32;
                    let r = px[2] as u32;
                    let a = px[3] as u32;
                    let inv = 255 - a;
                    rgb.push(((r * a + 20 * inv) / 255) as u8);
                    rgb.push(((g * a + 20 * inv) / 255) as u8);
                    rgb.push(((b * a + 26 * inv) / 255) as u8);
                }
                let img = image::RgbImage::from_raw(w as u32, h as u32, rgb)?;
                let mut out = Vec::new();
                let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 90);
                enc.encode_image(&img).ok()?;
                Some(format!("data:image/jpeg;base64,{}", BASE64.encode(out)))
            })();

            if !hbm_color.is_invalid() {
                let _ = DeleteObject(hbm_color.into());
            }
            if !hbm_mask.is_invalid() {
                let _ = DeleteObject(hbm_mask.into());
            }
            result
        }
    }

    fn resolve_cached_icon(
        exe_path: &str,
        steam_art: Option<(PathBuf, bool)>,
    ) -> (Option<String>, bool) {
        let key = exe_path.to_ascii_lowercase();
        if let Ok(cache) = icon_cache().lock() {
            if let Some((url, is_cover)) = cache.get(&key) {
                return (
                    if url.is_empty() {
                        None
                    } else {
                        Some(url.clone())
                    },
                    *is_cover,
                );
            }
        }
        let resolved = if let Some((art_path, is_cover)) = steam_art {
            encode_file_to_data_uri(&art_path)
                .map(|uri| (uri, is_cover))
                .or_else(|| extract_exe_icon_data_uri(exe_path).map(|uri| (uri, false)))
        } else {
            extract_exe_icon_data_uri(exe_path).map(|uri| (uri, false))
        };
        let (url_str, is_cover) = resolved.unwrap_or_else(|| (String::new(), false));
        if let Ok(mut cache) = icon_cache().lock() {
            cache.insert(key, (url_str.clone(), is_cover));
        }
        (
            if url_str.is_empty() {
                None
            } else {
                Some(url_str)
            },
            is_cover,
        )
    }

    fn humanize_exe_name(exe: &str) -> String {
        let base = exe
            .strip_suffix(".exe")
            .unwrap_or(exe)
            .replace("-win64-shipping", "")
            .replace("-win32-shipping", "")
            .replace("-wingdk-shipping", "")
            .replace('_', " ");
        let trimmed = base.trim();
        if trimmed.is_empty() {
            return "Jogo".to_string();
        }
        let mut out = String::new();
        for word in trimmed.split_whitespace() {
            if !out.is_empty() {
                out.push(' ');
            }
            let mut chars = word.chars();
            if let Some(first) = chars.next() {
                out.extend(first.to_uppercase());
                out.push_str(chars.as_str());
            }
        }
        out
    }

    pub fn scan_windows_processes() -> Vec<RunningProcess> {
        let windows_map = collect_visible_windows();
        let mut results = Vec::new();
        let mut active_paths = HashSet::new();
        let mut seen_pids = HashSet::new();

        let mut proc_entries: Vec<(u32, String, String, String, bool, bool)> = Vec::new();
        for (&pid, wm) in &windows_map {
            let exe_path = try_get_process_path(pid);
            let name = Path::new(&exe_path)
                .file_name()
                .map(|s| s.to_string_lossy().to_ascii_lowercase())
                .unwrap_or_default();
            if name.is_empty() {
                continue;
            }
            seen_pids.insert(pid);
            if !exe_path.is_empty() {
                active_paths.insert(exe_path.to_ascii_lowercase());
            }
            proc_entries.push((pid, name, wm.title.clone(), exe_path, true, wm.fullscreen));
        }

        if let Some(out) = std::process::Command::new("tasklist")
            .args(["/FO", "CSV", "/NH"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .ok()
            .filter(|o| o.status.success() && !o.stdout.is_empty())
        {
            let text = String::from_utf8_lossy(&out.stdout);
            let mut seen_no_win_names = HashSet::new();
            for line in text.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                let fields = parse_csv_line(trimmed);
                let name = fields
                    .first()
                    .map(|s| s.trim().to_ascii_lowercase())
                    .unwrap_or_default();
                let pid = fields
                    .get(1)
                    .and_then(|s| s.trim().parse::<u32>().ok())
                    .unwrap_or(0);
                if name.is_empty() || (pid != 0 && seen_pids.contains(&pid)) {
                    continue;
                }
                if !seen_no_win_names.insert(name.clone()) {
                    continue;
                }
                let exe_path = if pid != 0 {
                    try_get_process_path(pid)
                } else {
                    String::new()
                };
                if !exe_path.is_empty() {
                    active_paths.insert(exe_path.to_ascii_lowercase());
                }
                proc_entries.push((pid, name, String::new(), exe_path, false, false));
            }
        }

        if let Ok(mut fs_set) = fullscreen_paths().lock() {
            fs_set.retain(|p| active_paths.contains(p));
            for (_, name, title, exe_path, _, is_fs) in &proc_entries {
                if *is_fs && !exe_path.is_empty() {
                    let p_low = exe_path.to_ascii_lowercase();
                    if !is_excluded_exe(name, &p_low, &title.to_ascii_lowercase()) {
                        fs_set.insert(p_low);
                    }
                }
            }
        }

        let remembered_fs: HashSet<String> = fullscreen_paths()
            .lock()
            .map(|s| s.clone())
            .unwrap_or_default();

        for (_, name, title, exe_path, has_win, is_fs) in proc_entries {
            let p_low = exe_path.to_ascii_lowercase();
            let effective_fs = is_fs || (!p_low.is_empty() && remembered_fs.contains(&p_low));
            let title_low = title.to_ascii_lowercase();

            if !is_detected_game(&name, &exe_path, has_win, effective_fs, &title_low) {
                results.push(RunningProcess {
                    name,
                    title: title_low,
                    path: None,
                    game_hint: None,
                    detected_name: None,
                    icon_url: None,
                    is_cover_art: None,
                });
                continue;
            }

            let steam_meta = find_steam_meta(&exe_path);
            let (steam_name, steam_art) = match steam_meta {
                Some((n, art)) => (Some(n), art),
                None => (None, None),
            };
            let detected_name = steam_name
                .filter(|s| !s.trim().is_empty())
                .or_else(|| {
                    let t = title.trim();
                    if t.len() >= 2 && t.len() <= 64 {
                        Some(t.to_string())
                    } else {
                        None
                    }
                })
                .unwrap_or_else(|| humanize_exe_name(&name));

            let (icon_url, is_cover) = resolve_cached_icon(&exe_path, steam_art);

            results.push(RunningProcess {
                name,
                title: title_low,
                path: if exe_path.is_empty() {
                    None
                } else {
                    Some(exe_path)
                },
                game_hint: Some(true),
                detected_name: Some(detected_name),
                icon_url,
                is_cover_art: if is_cover { Some(true) } else { None },
            });
        }

        results
    }
}

#[cfg(windows)]
#[tauri::command]
pub async fn detect_running_processes() -> Vec<RunningProcess> {
    tauri::async_runtime::spawn_blocking(win_impl::scan_windows_processes)
        .await
        .unwrap_or_default()
}

#[cfg(not(windows))]
#[tauri::command]
pub async fn detect_running_processes() -> Vec<RunningProcess> {
    tauri::async_runtime::spawn_blocking(|| {
        let output = std::process::Command::new("ps")
            .args(["-eo", "comm=,args="])
            .output();
        let Ok(out) = output else {
            return Vec::new();
        };
        if !out.status.success() {
            return Vec::new();
        }
        let text = String::from_utf8_lossy(&out.stdout);
        text.lines()
            .filter_map(|line| {
                let mut parts = line.trim().splitn(2, char::is_whitespace);
                let name = parts.next()?.trim().to_ascii_lowercase();
                if name.is_empty() {
                    return None;
                }
                let title = parts.next().unwrap_or("").trim().to_ascii_lowercase();
                Some(RunningProcess {
                    name,
                    title,
                    path: None,
                    game_hint: None,
                    detected_name: None,
                    icon_url: None,
                    is_cover_art: None,
                })
            })
            .collect()
    })
    .await
    .unwrap_or_default()
}
