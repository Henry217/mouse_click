//! Click engine: each start creates one `Run`, executed on its own thread.
use crate::{
    config::{Action, Button, Config, Position, StopMode},
    win,
};
use serde::Serialize;
use std::{
    sync::{
        atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering::Relaxed},
        Mutex,
    },
    thread,
    time::{Duration, Instant},
};

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[repr(u8)]
pub enum Phase {
    Idle,
    Countdown,
    Running,
    /// The click position is over this program's window
    PausedSelf,
    /// The target program is not in the foreground
    PausedTarget,
    /// Windows rejected the simulated input
    PausedBlocked,
}

const PHASES: [Phase; 6] = [
    Phase::Idle,
    Phase::Countdown,
    Phase::Running,
    Phase::PausedSelf,
    Phase::PausedTarget,
    Phase::PausedBlocked,
];

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum EndReason {
    User,
    Count,
    Time,
    Failsafe,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub phase: Phase,
    pub clicks: u64,
    pub elapsed_ms: u64,
    pub countdown_ms: u64,
    pub cps: f64,
    pub reason: Option<EndReason>,
}

impl Status {
    pub fn idle() -> Self {
        Self { phase: Phase::Idle, clicks: 0, elapsed_ms: 0, countdown_ms: 0, cps: 0.0, reason: None }
    }
}

pub struct Run {
    cfg: Config,
    failsafe: bool,
    stop: AtomicBool,
    clicks: AtomicU64,
    phase: AtomicU8,
    /// When the countdown ends and clicking begins
    begin: Instant,
    end: Mutex<Option<(Instant, EndReason)>>,
}

impl Run {
    pub fn new(cfg: Config, failsafe: bool) -> Self {
        let begin = Instant::now() + Duration::from_millis(cfg.start_delay_ms);
        Self {
            cfg,
            failsafe,
            stop: AtomicBool::new(false),
            clicks: AtomicU64::new(0),
            phase: AtomicU8::new(Phase::Countdown as u8),
            begin,
            end: Mutex::new(None),
        }
    }

    pub fn request_stop(&self) {
        self.stop.store(true, Relaxed);
    }

    pub fn finished(&self) -> bool {
        self.end.lock().unwrap().is_some()
    }

    pub fn interval(&self) -> Duration {
        Duration::from_millis(self.cfg.interval_ms)
    }

    pub fn status(&self) -> Status {
        let end = *self.end.lock().unwrap();
        let now = end.map_or_else(Instant::now, |(t, _)| t);
        Status {
            phase: if end.is_some() { Phase::Idle } else { PHASES[self.phase.load(Relaxed) as usize] },
            clicks: self.clicks.load(Relaxed),
            elapsed_ms: now.saturating_duration_since(self.begin).as_millis() as u64,
            countdown_ms: self.begin.saturating_duration_since(now).as_millis() as u64,
            cps: 0.0,
            reason: end.map(|(_, r)| r),
        }
    }

    /// Block until the run ends.
    pub fn execute(&self) {
        let reason = self.main_loop();
        *self.end.lock().unwrap() = Some((Instant::now(), reason));
    }

    fn set_phase(&self, phase: Phase) {
        self.phase.store(phase as u8, Relaxed);
    }

    fn interrupted(&self) -> Option<EndReason> {
        if self.stop.load(Relaxed) {
            return Some(EndReason::User);
        }
        if self.failsafe {
            let (x, y) = win::cursor_pos();
            if x.abs() <= 1 && y.abs() <= 1 {
                return Some(EndReason::Failsafe);
            }
        }
        None
    }

    /// Wait until the given time. Sleeps in short slices so a stop request is noticed quickly,
    /// then spins for the last ~1 ms for precision.
    fn wait_until(&self, target: Instant) -> Result<(), EndReason> {
        loop {
            if let Some(reason) = self.interrupted() {
                return Err(reason);
            }
            let left = target.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Ok(());
            }
            if left > Duration::from_micros(1500) {
                thread::sleep((left - Duration::from_millis(1)).min(Duration::from_millis(10)));
            } else {
                std::hint::spin_loop();
            }
        }
    }

    fn main_loop(&self) -> EndReason {
        match self.click_loop() {
            Ok(reason) | Err(reason) => reason,
        }
    }

    fn click_loop(&self) -> Result<EndReason, EndReason> {
        let cfg = &self.cfg;
        self.wait_until(self.begin)?;

        let deadline =
            (cfg.stop == StopMode::Time).then(|| self.begin + Duration::from_secs(cfg.stop_seconds));
        let mut next = Instant::now();
        let mut index = 0;
        let mut rounds = 0u64;
        // Cached (foreground window, matches) to avoid looking up the process name on every click
        let mut target_cache = (0isize, false);

        loop {
            if let Some(reason) = self.interrupted() {
                return Err(reason);
            }
            if deadline.is_some_and(|d| Instant::now() >= d) {
                return Ok(EndReason::Time);
            }

            let point = match cfg.position {
                Position::Cursor => None,
                Position::Points => Some(&cfg.points[index]),
            };
            let (x, y) = match point {
                Some(p) => jitter_point(p.x, p.y, cfg.offset_px),
                None => win::cursor_pos(),
            };

            let blocked = if !self.target_active(&mut target_cache) {
                Some(Phase::PausedTarget)
            } else if win::is_own_window_at(x, y) {
                Some(Phase::PausedSelf)
            } else {
                self.set_phase(Phase::Running);
                let button = point.and_then(|p| p.button).unwrap_or(cfg.button);
                (!self.perform(button, point.map(|_| (x, y)))).then_some(Phase::PausedBlocked)
            };
            if let Some(phase) = blocked {
                self.set_phase(phase);
                self.wait_until(Instant::now() + Duration::from_millis(30))?;
                next = Instant::now();
                continue;
            }

            index += 1;
            if point.is_none() || index == cfg.points.len() {
                index = 0;
                rounds += 1;
                if cfg.stop == StopMode::Count && rounds >= cfg.stop_count {
                    return Ok(EndReason::Count);
                }
            }

            let delay = point.and_then(|p| p.delay_ms).unwrap_or(cfg.interval_ms);
            next += jitter_delay(delay, cfg.jitter_ms);
            // When far behind (long hold, system stall), do not catch up with a burst of clicks
            let now = Instant::now();
            if now > next + Duration::from_millis(5) {
                next = now;
            }
            self.wait_until(deadline.map_or(next, |d| next.min(d)))?;
        }
    }

    fn target_active(&self, cache: &mut (isize, bool)) -> bool {
        if self.cfg.target_exe.is_empty() {
            return true;
        }
        let hwnd = win::foreground_window();
        if hwnd != cache.0 {
            let matched =
                win::window_exe(hwnd).is_some_and(|e| e.eq_ignore_ascii_case(&self.cfg.target_exe));
            *cache = (hwnd, matched);
        }
        cache.1
    }

    /// Perform the action once. Returns false if Windows blocks the input.
    fn perform(&self, button: Button, target: Option<(i32, i32)>) -> bool {
        let origin = win::cursor_pos();
        if let Some((x, y)) = target {
            if !win::set_cursor_pos(x, y) {
                return false;
            }
        }
        let times = match self.cfg.action {
            Action::Single | Action::Hold => 1,
            Action::Double => 2,
            Action::Triple => 3,
        };
        for _ in 0..times {
            if !win::mouse_button(button, true) {
                return false;
            }
            if self.cfg.action == Action::Hold {
                // Even if interrupted, carry on and release the button; the main loop handles the stop
                let _ = self.wait_until(Instant::now() + Duration::from_millis(self.cfg.hold_ms));
            }
            win::mouse_button(button, false);
            self.clicks.fetch_add(1, Relaxed);
        }
        if target.is_some() && self.cfg.restore_cursor {
            win::set_cursor_pos(origin.0, origin.1);
        }
        true
    }
}

fn jitter_delay(base: u64, jitter: u64) -> Duration {
    let low = base.saturating_sub(jitter).max(1);
    let high = base.saturating_add(jitter).max(low);
    Duration::from_micros(fastrand::u64(low * 1000..=high * 1000))
}

/// Pick a uniformly distributed point within a circle of the given `radius`.
fn jitter_point(x: i32, y: i32, radius: u32) -> (i32, i32) {
    if radius == 0 {
        return (x, y);
    }
    let r = radius as f64 * fastrand::f64().sqrt();
    let a = fastrand::f64() * std::f64::consts::TAU;
    (x + (r * a.cos()).round() as i32, y + (r * a.sin()).round() as i32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn delay_stays_in_range_and_never_zero() {
        for _ in 0..1000 {
            let d = jitter_delay(100, 30).as_micros();
            assert!((70_000..=130_000).contains(&d));
            assert!(jitter_delay(5, 50) >= Duration::from_millis(1));
        }
        assert_eq!(jitter_delay(100, 0), Duration::from_millis(100));
    }

    #[test]
    fn point_stays_in_radius() {
        for _ in 0..1000 {
            let (x, y) = jitter_point(500, -300, 10);
            assert!((((x - 500).pow(2) + (y + 300).pow(2)) as f64).sqrt() <= 11.0);
        }
        assert_eq!(jitter_point(3, 4, 0), (3, 4));
    }
}
