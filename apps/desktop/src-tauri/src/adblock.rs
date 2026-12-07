use tauri::{Manager, Runtime, WebviewWindow};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL, COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
    ICoreWebView2_2, ICoreWebView2_22,
};
use webview2_com::{WebResourceRequestedEventHandler, take_pwstr};
use windows::Win32::System::Com::IStream;
use windows::core::{HSTRING, Interface, PWSTR};

const AD_FILTER_PATTERNS: [&str; 28] = [
    "*://*.doubleclick.net/*",
    "*://doubleclick.net/*",
    "*://*.googlesyndication.com/*",
    "*://googlesyndication.com/*",
    "*://*.googleadservices.com/*",
    "*://googleadservices.com/*",
    "*://*.adservice.google.com/*",
    "*://adservice.google.com/*",
    "*://*.youtube.com/pagead/*",
    "*://youtube.com/pagead/*",
    "*://*.youtube-nocookie.com/pagead/*",
    "*://youtube-nocookie.com/pagead/*",
    "*://*.youtube.com/api/stats/ads*",
    "*://youtube.com/api/stats/ads*",
    "*://*.youtube-nocookie.com/api/stats/ads*",
    "*://youtube-nocookie.com/api/stats/ads*",
    "*://*.youtube.com/ptracking*",
    "*://youtube.com/ptracking*",
    "*://*.youtube-nocookie.com/ptracking*",
    "*://youtube-nocookie.com/ptracking*",
    "*://*.youtube.com/get_midroll_info*",
    "*://youtube.com/get_midroll_info*",
    "*://*.youtube-nocookie.com/get_midroll_info*",
    "*://youtube-nocookie.com/get_midroll_info*",
    "*://*.youtube.com/youtubei/v1/player/ad_break*",
    "*://youtube.com/youtubei/v1/player/ad_break*",
    "*://*.youtube-nocookie.com/youtubei/v1/player/ad_break*",
    "*://youtube-nocookie.com/youtubei/v1/player/ad_break*",
];

const AD_HOSTS: [&str; 4] = [
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "adservice.google.com",
];

const YOUTUBE_HOSTS: [&str; 2] = ["youtube.com", "youtube-nocookie.com"];

const YOUTUBE_AD_PATHS: [&str; 5] = [
    "/pagead/",
    "/api/stats/ads",
    "/ptracking",
    "/get_midroll_info",
    "/youtubei/v1/player/ad_break",
];

pub fn setup<R: Runtime, M: Manager<R>>(manager: &M) {
    if let Some(window) = manager.get_webview_window("main") {
        install(&window);
    }
}

fn install<R: Runtime>(window: &WebviewWindow<R>) {
    let _ = window.with_webview(|platform| unsafe {
        let Ok(webview) = platform.controller().CoreWebView2() else {
            return;
        };
        if let Ok(webview22) = webview.cast::<ICoreWebView2_22>() {
            for pattern in AD_FILTER_PATTERNS {
                let _ = webview22.AddWebResourceRequestedFilterWithRequestSourceKinds(
                    &HSTRING::from(pattern),
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                    COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
                );
            }
        } else {
            for pattern in AD_FILTER_PATTERNS {
                let _ = webview.AddWebResourceRequestedFilter(
                    &HSTRING::from(pattern),
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                );
            }
        }
        let handler = WebResourceRequestedEventHandler::create(Box::new(|sender, args| {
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
                &HSTRING::from("Access-Control-Allow-Origin: *\r\n"),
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
    use super::{AD_FILTER_PATTERNS, is_youtube_ad_url};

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

    #[test]
    fn filters_are_narrow_and_never_catch_all() {
        for pattern in AD_FILTER_PATTERNS {
            assert_ne!(pattern, "*");
            assert_ne!(pattern, "*://*.youtube.com/*");
            assert_ne!(pattern, "*://youtube.com/*");
            assert_ne!(pattern, "*://*.youtube-nocookie.com/*");
            assert_ne!(pattern, "*://youtube-nocookie.com/*");
        }
    }
}
