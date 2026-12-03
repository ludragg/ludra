use std::sync::atomic::{AtomicBool, Ordering};
use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{Manager, Runtime, Webview, WebviewWindow};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE, COREWEBVIEW2_PERMISSION_KIND,
    COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY, COREWEBVIEW2_PERMISSION_KIND_CAMERA,
    COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ, COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
    COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS, COREWEBVIEW2_PERMISSION_STATE_ALLOW,
    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL, ICoreWebView2_2, ICoreWebView2_13,
    ICoreWebView2Profile2, ICoreWebView2Profile4, ICoreWebView2Settings3,
};
use webview2_com::{
    ClearBrowsingDataCompletedHandler, SetPermissionStateCompletedHandler,
    WebResourceRequestedEventHandler, take_pwstr,
};
use windows::Win32::System::Com::IStream;
use windows::core::{HSTRING, Interface, PWSTR};

const GRANTED: [COREWEBVIEW2_PERMISSION_KIND; 5] = [
    COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
    COREWEBVIEW2_PERMISSION_KIND_CAMERA,
    COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY,
    COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS,
    COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ,
];

const ORIGINS: [&str; 3] = [
    "http://tauri.localhost",
    "https://tauri.localhost",
    "http://localhost:6767",
];

const YOUTUBE_EMBED_ORIGIN: &str = "https://www.youtube-nocookie.com";

const AD_FILTER_PATTERNS: [&str; 14] = [
    "*://*.doubleclick.net/*",
    "*://doubleclick.net/*",
    "*://*.googlesyndication.com/*",
    "*://googlesyndication.com/*",
    "*://*.googleadservices.com/*",
    "*://googleadservices.com/*",
    "*://*.adservice.google.com/*",
    "*://adservice.google.com/*",
    "*://*.youtube.com/*",
    "*://youtube.com/*",
    "*://*.youtube-nocookie.com/*",
    "*://youtube-nocookie.com/*",
    "*://*.googlevideo.com/*",
    "*://googlevideo.com/*",
];

const AD_HOSTS: [&str; 4] = [
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "adservice.google.com",
];

const YOUTUBE_HOSTS: [&str; 3] = ["youtube.com", "youtube-nocookie.com", "googlevideo.com"];

const YOUTUBE_AD_PATHS: [&str; 5] = [
    "/pagead/",
    "/api/stats/ads",
    "/ptracking",
    "/get_midroll_info",
    "/youtubei/v1/player/ad_break",
];

static MUSIC_ADBLOCK: AtomicBool = AtomicBool::new(false);

pub fn set_music_adblock(enabled: bool) {
    MUSIC_ADBLOCK.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
pub fn music_adblock_set(enabled: bool) {
    set_music_adblock(enabled);
}

pub fn permission<R: Runtime>(_: Webview<R>, kind: PermissionKind) -> PermissionResponse {
    match kind {
        PermissionKind::Microphone
        | PermissionKind::Camera
        | PermissionKind::Autoplay
        | PermissionKind::Notifications
        | PermissionKind::ClipboardRead => PermissionResponse::Allow,
        _ => PermissionResponse::Default,
    }
}

pub fn disable_browser_keys<R: Runtime>(webview: &Webview<R>) {
    let _ = webview.with_webview(|platform| unsafe {
        let settings = platform
            .controller()
            .CoreWebView2()
            .and_then(|webview| webview.Settings())
            .and_then(|settings| settings.cast::<ICoreWebView2Settings3>());
        if let Ok(settings) = settings {
            let _ = settings.SetAreBrowserAcceleratorKeysEnabled(false);
        }
    });
}

pub fn setup<R: Runtime, M: Manager<R>>(manager: &M) {
    if let Some(window) = manager.get_webview_window("main") {
        save_permissions(&window);
        install_music_ad_filter(&window);
    }
}

#[tauri::command]
pub fn reload_app<R: Runtime>(window: WebviewWindow<R>) -> Result<(), String> {
    window
        .with_webview(|platform| unsafe {
            let Ok(webview) = platform.controller().CoreWebView2() else {
                return;
            };
            let profile = webview
                .cast::<ICoreWebView2_13>()
                .and_then(|webview| webview.Profile())
                .and_then(|profile| profile.cast::<ICoreWebView2Profile2>());
            let Ok(profile) = profile else {
                let _ = webview.Reload();
                return;
            };
            let reload = webview.clone();
            let handler =
                ClearBrowsingDataCompletedHandler::create(Box::new(move |_| reload.Reload()));
            if profile
                .ClearBrowsingData(COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE, &handler)
                .is_err()
            {
                let _ = webview.Reload();
            }
        })
        .map_err(|error| error.to_string())
}

fn save_permissions<R: Runtime>(window: &WebviewWindow<R>) {
    let _ = window.with_webview(|platform| unsafe {
        let profile = platform
            .controller()
            .CoreWebView2()
            .and_then(|webview| webview.cast::<ICoreWebView2_13>())
            .and_then(|webview| webview.Profile())
            .and_then(|profile| profile.cast::<ICoreWebView2Profile4>());
        let Ok(profile) = profile else {
            return;
        };
        for origin in ORIGINS {
            for kind in GRANTED {
                let handler = SetPermissionStateCompletedHandler::create(Box::new(|_| Ok(())));
                let _ = profile.SetPermissionState(
                    kind,
                    &HSTRING::from(origin),
                    COREWEBVIEW2_PERMISSION_STATE_ALLOW,
                    &handler,
                );
            }
        }
        let handler = SetPermissionStateCompletedHandler::create(Box::new(|_| Ok(())));
        let _ = profile.SetPermissionState(
            COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY,
            &HSTRING::from(YOUTUBE_EMBED_ORIGIN),
            COREWEBVIEW2_PERMISSION_STATE_ALLOW,
            &handler,
        );
    });
}

fn install_music_ad_filter<R: Runtime>(window: &WebviewWindow<R>) {
    let _ = window.with_webview(|platform| unsafe {
        let Ok(webview) = platform.controller().CoreWebView2() else {
            return;
        };
        for pattern in AD_FILTER_PATTERNS {
            let _ = webview.AddWebResourceRequestedFilter(
                &HSTRING::from(pattern),
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
            );
        }
        let handler = WebResourceRequestedEventHandler::create(Box::new(|sender, args| {
            if !MUSIC_ADBLOCK.load(Ordering::Relaxed) {
                return Ok(());
            }
            let (Some(sender), Some(args)) = (sender, args) else {
                return Ok(());
            };
            let Ok(request) = args.Request() else {
                return Ok(());
            };
            let mut raw = PWSTR::null();
            if request.Uri(&mut raw).is_err() {
                return Ok(());
            }
            let url = take_pwstr(raw);
            if !is_youtube_ad_url(&url) {
                return Ok(());
            }
            let Ok(webview2) = sender.cast::<ICoreWebView2_2>() else {
                return Ok(());
            };
            let Ok(environment) = webview2.Environment() else {
                return Ok(());
            };
            if let Ok(response) = environment.CreateWebResourceResponse(
                None::<&IStream>,
                204,
                &HSTRING::from("No Content"),
                &HSTRING::from(""),
            ) {
                let _ = args.SetResponse(&response);
            }
            Ok(())
        }));
        let mut token = 0i64;
        let _ = webview.add_WebResourceRequested(&handler, &mut token);
    });
}

fn is_youtube_ad_url(url: &str) -> bool {
    let Some(rest) = strip_http_scheme(url) else {
        return false;
    };
    let authority_end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let authority = &rest[..authority_end];
    let after_authority = &rest[authority_end..];
    let host_port = authority
        .rsplit_once('@')
        .map(|(_, value)| value)
        .unwrap_or(authority);
    let host = if host_port.starts_with('[') {
        return false;
    } else {
        host_port
            .split_once(':')
            .map(|(name, _)| name)
            .unwrap_or(host_port)
            .to_ascii_lowercase()
    };
    if host.is_empty() {
        return false;
    }
    if AD_HOSTS.iter().any(|domain| host_matches(&host, domain)) {
        return true;
    }
    if !YOUTUBE_HOSTS
        .iter()
        .any(|domain| host_matches(&host, domain))
    {
        return false;
    }
    let path_end = after_authority
        .find(['?', '#'])
        .unwrap_or(after_authority.len());
    let path = after_authority[..path_end].to_ascii_lowercase();
    YOUTUBE_AD_PATHS
        .iter()
        .any(|prefix| path.starts_with(prefix) || (prefix == &"/pagead/" && path == "/pagead"))
}

fn strip_http_scheme(url: &str) -> Option<&str> {
    let (scheme, rest) = url.split_once("://")?;
    if scheme.eq_ignore_ascii_case("https") || scheme.eq_ignore_ascii_case("http") {
        Some(rest)
    } else {
        None
    }
}

fn host_matches(host: &str, domain: &str) -> bool {
    host == domain
        || (host.len() > domain.len()
            && host.ends_with(domain)
            && host.as_bytes()[host.len() - domain.len() - 1] == b'.')
}

#[cfg(test)]
mod tests {
    use super::is_youtube_ad_url;

    #[test]
    fn blocks_only_youtube_ad_urls() {
        assert!(is_youtube_ad_url(
            "https://googleads.g.doubleclick.net/pagead/id"
        ));
        assert!(is_youtube_ad_url(
            "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"
        ));
        assert!(is_youtube_ad_url(
            "https://www.googleadservices.com/pagead/conversion/123"
        ));
        assert!(is_youtube_ad_url(
            "https://adservice.google.com/adsid/integrator.js"
        ));
        assert!(is_youtube_ad_url(
            "https://www.youtube.com/pagead/adview?ai=123"
        ));
        assert!(is_youtube_ad_url(
            "https://www.youtube-nocookie.com/api/stats/ads?ns=yt"
        ));
        assert!(is_youtube_ad_url(
            "https://www.youtube.com/ptracking?video_id=dQw4w9WgXcQ"
        ));
        assert!(is_youtube_ad_url(
            "https://www.youtube.com/get_midroll_info?v=dQw4w9WgXcQ"
        ));
        assert!(is_youtube_ad_url(
            "https://www.youtube.com/youtubei/v1/player/ad_break?key=abc"
        ));

        assert!(!is_youtube_ad_url(
            "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?enablejsapi=1"
        ));
        assert!(!is_youtube_ad_url(
            "https://www.youtube.com/youtubei/v1/player?key=abc"
        ));
        assert!(!is_youtube_ad_url(
            "https://rr1---sn-abc.googlevideo.com/videoplayback?expire=123"
        ));
        assert!(!is_youtube_ad_url(
            "https://tauri.localhost/pagead/not-youtube"
        ));
        assert!(!is_youtube_ad_url("https://notdoubleclick.net/script.js"));
        assert!(!is_youtube_ad_url("http://localhost:6767/ws"));
    }
}
