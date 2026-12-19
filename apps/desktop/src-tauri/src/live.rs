use std::sync::OnceLock;
use std::time::Duration;

use serde_json::{Value, json};
use tauri::Url;

const GQL: &str = "https://gql.twitch.tv/gql";
const USHER: &str = "https://usher.ttvnw.net/api/channel/hls/";
const KICK_CHANNEL: &str = "https://kick.com/api/v2/channels/";
const TWITCH_CLIENT: &str = "kimne78kx3ncx6brgo4mv6wki5h1ko";
const AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
const TOKEN_QUERY: &str = "query PlaybackAccessToken_Template($login: String!) { streamPlaybackAccessToken(channelName: $login, params: {platform: \"web\", playerBackend: \"mediaplayer\", playerType: \"embed\"}) { value signature } }";
const TEXT_LIMIT: usize = 1024 * 1024;

#[tauri::command]
pub async fn live_master(id: String) -> Result<String, String> {
    let (site, channel) = id.split_once(':').ok_or("invalid")?;
    if channel.len() < 3
        || channel.len() > 25
        || !channel
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-')
    {
        return Err("invalid".into());
    }
    let master = match site {
        "twitch" if !channel.contains('-') => twitch(channel).await,
        "kick" => kick(channel).await,
        _ => return Err("invalid".into()),
    };
    master
        .filter(|text| text.starts_with("#EXTM3U"))
        .ok_or_else(|| "offline".into())
}

fn client() -> Option<&'static reqwest::Client> {
    static CLIENT: OnceLock<Option<reqwest::Client>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            if rustls::crypto::CryptoProvider::get_default().is_none() {
                let _ = rustls::crypto::ring::default_provider().install_default();
            }
            reqwest::Client::builder()
                .timeout(Duration::from_secs(15))
                .build()
                .ok()
        })
        .as_ref()
}

async fn twitch(login: &str) -> Option<String> {
    let payload = json!({ "query": TOKEN_QUERY, "variables": { "login": login } });
    let response = client()?
        .post(GQL)
        .header("Client-Id", TWITCH_CLIENT)
        .header("Content-Type", "application/json")
        .header("User-Agent", AGENT)
        .body(serde_json::to_vec(&payload).ok()?)
        .send()
        .await
        .ok()?;
    let parsed: Value = serde_json::from_slice(&body(response).await?).ok()?;
    let token = &parsed["data"]["streamPlaybackAccessToken"];
    let usher = Url::parse_with_params(
        &format!("{USHER}{login}.m3u8"),
        &[
            ("sig", token["signature"].as_str()?),
            ("token", token["value"].as_str()?),
            ("allow_source", "true"),
            ("player_backend", "mediaplayer"),
            ("playlist_include_framerate", "true"),
            ("supported_codecs", "avc1"),
            ("fast_bread", "true"),
        ],
    )
    .ok()?;
    text(usher.as_str()).await
}

async fn kick(slug: &str) -> Option<String> {
    let response = client()?
        .get(format!("{KICK_CHANNEL}{slug}"))
        .header("User-Agent", AGENT)
        .header("Accept", "application/json")
        .send()
        .await
        .ok()?;
    let parsed: Value = serde_json::from_slice(&body(response).await?).ok()?;
    let playback = Url::parse(parsed["playback_url"].as_str()?).ok()?;
    if playback.scheme() != "https"
        || !playback
            .host_str()
            .is_some_and(|host| host.ends_with(".live-video.net"))
    {
        return None;
    }
    text(playback.as_str()).await
}

async fn text(url: &str) -> Option<String> {
    let response = client()?
        .get(url)
        .header("User-Agent", AGENT)
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    String::from_utf8(body(response).await?).ok()
}

async fn body(mut response: reqwest::Response) -> Option<Vec<u8>> {
    if response
        .content_length()
        .is_some_and(|length| length > TEXT_LIMIT as u64)
    {
        return None;
    }
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if data.len() + chunk.len() > TEXT_LIMIT {
            return None;
        }
        data.extend_from_slice(&chunk);
    }
    Some(data)
}
