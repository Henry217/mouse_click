//! 持久化的数据模型：当前配置、应用设置、已保存方案。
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

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Point {
    pub x: i32,
    pub y: i32,
    /// 为空时使用全局按键
    #[serde(default)]
    pub button: Option<Button>,
    /// 点击后等待的毫秒数，为空时使用全局间隔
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
    /// 非空时，仅当该程序（exe 文件名）位于前台才点击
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
            // 文件损坏时保留一份备份，避免方案被默认值静默覆盖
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
