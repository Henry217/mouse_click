//! 通过低级鼠标钩子实现屏幕取点与点击录制。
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
    /// 取一个点，该次点击不会传给目标程序
    Pick,
    /// 持续录制，点击照常生效
    Record,
}

#[derive(Clone, Serialize)]
pub struct Captured {
    pub x: i32,
    pub y: i32,
    pub button: Button,
    /// 距录制开始的毫秒数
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
    /// 取点：已吞掉按下，等待吞掉对应的抬起
    swallow_up: bool,
    done: bool,
}

thread_local! {
    // 低级钩子回调总在安装它的线程上执行，因此线程局部变量即可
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
    /// 返回是否吞掉该事件。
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
        // 点在本程序上的操作（例如“取消”按钮）保持原样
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

/// 阻塞执行，直到取点完成、按下 Esc（仅取点）或 `stop` 置位。返回钩子是否安装成功。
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
            // busy：按下已被吞掉，要等抬起也吞掉后才能卸载钩子
            if done || (!busy && (escaped || stop.load(Relaxed))) {
                break;
            }
        }
        KillTimer(null_mut(), timer);
        UnhookWindowsHookEx(hook);
    }
    true
}
