//! Point picking and click recording through a low-level mouse hook.
use crate::{config::Button, win};
use serde::Serialize;
use std::{
    cell::RefCell,
    ptr::null_mut,
    sync::{
        atomic::{AtomicBool, Ordering::Relaxed},
        Arc,
    },
    time::Instant,
};
use windows_sys::Win32::{
    Foundation::{LPARAM, LRESULT, WPARAM},
    UI::{
        Input::KeyboardAndMouse::{GetAsyncKeyState, VK_ESCAPE},
        WindowsAndMessaging::*,
    },
};

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Mode {
    /// Pick one point; the click is not passed on to the program under it
    Pick,
    /// Record continuously; clicks work as usual
    Record,
}

#[derive(Clone, Serialize)]
pub struct Captured {
    pub x: i32,
    pub y: i32,
    pub button: Button,
    /// Milliseconds since the capture started
    pub t: u64,
}

pub enum Event {
    Cursor(i32, i32),
    Click(Captured),
}

struct Hook {
    mode: Mode,
    start: Instant,
    queue: Vec<Captured>,
    /// Picking: the press was swallowed, now waiting to swallow the matching release
    swallow_up: bool,
    done: bool,
}

thread_local! {
    // Low-level hook callbacks always run on the installing thread, so a thread local is enough
    static HOOK: RefCell<Option<Hook>> = const { RefCell::new(None) };
}

unsafe extern "system" fn hook_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let info = &*(lparam as *const MSLLHOOKSTRUCT);
        let swallow =
            HOOK.with_borrow_mut(|h| h.as_mut().is_some_and(|h| h.on_event(wparam as u32, info)));
        if swallow {
            return 1;
        }
    }
    CallNextHookEx(null_mut(), code, wparam, lparam)
}

impl Hook {
    /// Returns whether to swallow the event.
    fn on_event(&mut self, msg: u32, info: &MSLLHOOKSTRUCT) -> bool {
        if self.mode == Mode::Pick && self.swallow_up {
            if msg == WM_LBUTTONUP {
                self.swallow_up = false;
                self.done = true;
                return true;
            }
            return false;
        }
        let button = match msg {
            WM_LBUTTONDOWN => Button::Left,
            WM_RBUTTONDOWN => Button::Right,
            WM_MBUTTONDOWN => Button::Middle,
            WM_XBUTTONDOWN if (info.mouseData >> 16) as u16 == XBUTTON1 => Button::X1,
            WM_XBUTTONDOWN => Button::X2,
            _ => return false,
        };
        // Leave clicks on our own window alone (e.g. the Cancel button)
        if self.done || win::is_own_window_at(info.pt.x, info.pt.y) {
            return false;
        }
        if self.mode == Mode::Pick && button != Button::Left {
            return false;
        }
        self.queue.push(Captured {
            x: info.pt.x,
            y: info.pt.y,
            button,
            t: self.start.elapsed().as_millis() as u64,
        });
        self.swallow_up = self.mode == Mode::Pick;
        self.swallow_up
    }
}

/// Block until a point is picked, Esc is pressed (picking only) or `stop` is set.
/// Returns whether the hook was installed.
pub fn run(mode: Mode, stop: Arc<AtomicBool>, mut on_event: impl FnMut(Event)) -> bool {
    HOOK.set(Some(Hook {
        mode,
        start: Instant::now(),
        queue: vec![],
        swallow_up: false,
        done: false,
    }));
    unsafe {
        let hook = SetWindowsHookExW(WH_MOUSE_LL, Some(hook_proc), null_mut(), 0);
        if hook.is_null() {
            return false;
        }
        let timer = SetTimer(null_mut(), 0, 30, None);
        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
            let (clicks, done, busy) = HOOK.with_borrow_mut(|h| {
                let h = h.as_mut().unwrap();
                (std::mem::take(&mut h.queue), h.done, h.swallow_up)
            });
            clicks.into_iter().for_each(|c| on_event(Event::Click(c)));
            if mode == Mode::Pick {
                let (x, y) = win::cursor_pos();
                on_event(Event::Cursor(x, y));
            }
            let escaped = mode == Mode::Pick && GetAsyncKeyState(VK_ESCAPE as i32) < 0;
            // busy: the press was swallowed, so keep the hook until the release is swallowed too
            if done || (!busy && (escaped || stop.load(Relaxed))) {
                break;
            }
        }
        KillTimer(null_mut(), timer);
        UnhookWindowsHookEx(hook);
    }
    true
}
