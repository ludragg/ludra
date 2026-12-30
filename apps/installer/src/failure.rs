use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Failure {
    Offline,
    Server,
    Interrupted,
    Disk,
    Verify,
    Install,
    Update,
    Launch,
    Missing,
    Uninstall,
}

impl From<reqwest::Error> for Failure {
    fn from(error: reqwest::Error) -> Self {
        if error.is_connect() || error.is_timeout() {
            Failure::Offline
        } else {
            Failure::Server
        }
    }
}
