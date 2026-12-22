//! Persistent data model: current config, app settings and saved profiles.
use serde::{Deserialize, Serialize};
use std::{fs, io, path::Path};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Button {
    Left,
    Right,
    Middle,
    X1,
    X2,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Single,
    Double,
    Triple,
    Hold,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Position {
    Cursor,
    Points,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StopMode {
    Never,
    Count,
    Time,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Trigger {
    Toggle,
    Hold,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Language {
    En,
    Zh,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Point {
    pub x: i32,
    pub y: i32,
    /// Falls back to the global button when unset
    #[serde(default)]
    pub button: Option<Button>,
    /// Milliseconds to wait after the click; falls back to the global interval when unset
    #[serde(default)]
    pub delay_ms: Option<u64>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Config {
    pub button: Button,
    pub action: Action,
    pub hold_ms: u64,
    pub interval_ms: u64,
    pub jitter_ms: u64,
    pub start_delay_ms: u64,
    pub position: Position,
    pub points: Vec<Point>,
    pub offset_px: u32,
    pub restore_cursor: bool,
    pub stop: StopMode,
    pub stop_count: u64,
    pub stop_seconds: u64,
    /// When non-empty, only click while this program (exe file name) is in the foreground
    pub target_exe: String,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            button: Button::Left,
            action: Action::Single,
            hold_ms: 500,
            interval_ms: 100,
            jitter_ms: 0,
            start_delay_ms: 0,
            position: Position::Cursor,
            points: vec![],
            offset_px: 0,
            restore_cursor: false,
            stop: StopMode::Never,
            stop_count: 100,
            stop_seconds: 60,
            target_exe: String::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub hotkey_toggle: String,
    pub hotkey_point: String,
    pub hotkey_record: String,
    pub trigger: Trigger,
    pub always_on_top: bool,
    pub close_to_tray: bool,
    pub sound: bool,
    pub failsafe: bool,
    pub theme: String,
    pub language: Language,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            hotkey_toggle: "F6".into(),
            hotkey_point: "F7".into(),
            hotkey_record: "F9".into(),
            trigger: Trigger::Toggle,
            always_on_top: false,
            close_to_tray: false,
            sound: true,
            failsafe: true,
            theme: "system".into(),
            language: Language::En,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Profile {
    pub name: String,
    pub config: Config,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Store {
    pub config: Config,
    pub settings: Settings,
    pub profiles: Vec<Profile>,
}

impl Store {
    pub fn load(path: &Path) -> Self {
        let Ok(text) = fs::read_to_string(path) else {
            return Self::default();
        };
        serde_json::from_str(&text).unwrap_or_else(|_| {
            // Keep a backup of a corrupt file so defaults do not silently overwrite profiles
            let _ = fs::copy(path, path.with_extension("json.bak"));
            Self::default()
        })
    }

    pub fn save(&self, path: &Path) -> io::Result<()> {
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, serde_json::to_vec_pretty(self)?)?;
        fs::rename(tmp, path)
    }
}
