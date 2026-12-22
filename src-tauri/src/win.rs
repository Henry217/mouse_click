//! Win32 API 的薄封装。
use crate::config::Button;
use serde::Serialize;
use std::{mem::size_of, ptr::null_mut};
use windows_sys::{
    core::BOOL,
    Win32::{
        Foundation::{CloseHandle, HWND, LPARAM, POINT},
        System::{
            Diagnostics::Debug::Beep,
            Threading::{
                GetCurrentProcessId, OpenProcess, QueryFullProcessImageNameW, WaitForSingleObject,
                PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
            },
        },
        UI::{
            Input::KeyboardAndMouse::*,
            Shell::{IsUserAnAdmin, ShellExecuteW},
            WindowsAndMessaging::*,
        },
    },
};

pub fn cursor_pos() -> (i32, i32) {
    let mut p = POINT { x: 0, y: 0 };
    unsafe { GetCursorPos(&mut p) };
    (p.x, p.y)
}

pub fn set_cursor_pos(x: i32, y: i32) -> bool {
    unsafe { SetCursorPos(x, y) != 0 }
}

/// 发送一次按下或抬起；被系统拦截（如 UAC 安全桌面）时返回 false。
pub fn mouse_button(button: Button, down: bool) -> bool {
    // SendInput 注入的是物理按键，用户交换左右键时需要换回来
    let swapped = unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0;
    let button = match button {
        Button::Left if swapped => Button::Right,
        Button::Right if swapped => Button::Left,
        b => b,
    };
    let (flags_down, flags_up, data) = match button {
        Button::Left => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, 0),
        Button::Right => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, 0),
        Button::Middle => (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP, 0),
        Button::X1 => (MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP, XBUTTON1 as u32),
        Button::X2 => (MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP, XBUTTON2 as u32),
    };
    let input = INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx: 0,
                dy: 0,
                mouseData: data,
                dwFlags: if down { flags_down } else { flags_up },
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    unsafe { SendInput(1, &input, size_of::<INPUT>() as i32) == 1 }
}

/// 指定坐标处是否是本程序的窗口。
pub fn is_own_window_at(x: i32, y: i32) -> bool {
    unsafe {
        let hwnd = WindowFromPoint(POINT { x, y });
        if hwnd.is_null() {
            return false;
        }
        // WebView2 子窗口属于另一个进程，必须取顶层窗口判断
        let mut pid = 0;
        GetWindowThreadProcessId(GetAncestor(hwnd, GA_ROOT), &mut pid);
        pid == GetCurrentProcessId()
    }
}

pub fn foreground_window() -> isize {
    unsafe { GetForegroundWindow() as isize }
}

/// 窗口所属进程的 exe 文件名。
pub fn window_exe(hwnd: isize) -> Option<String> {
    unsafe {
        let mut pid = 0;
        GetWindowThreadProcessId(hwnd as HWND, &mut pid);
        if pid == 0 || pid == GetCurrentProcessId() {
            return None;
        }
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return None;
        }
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(process, 0, buf.as_mut_ptr(), &mut len);
        CloseHandle(process);
        if ok == 0 {
            return None;
        }
        let path = String::from_utf16_lossy(&buf[..len as usize]);
        path.rsplit('\\').next().map(str::to_owned)
    }
}

#[derive(Serialize)]
pub struct WindowInfo {
    title: String,
    exe: String,
}

/// 列出有标题的可见窗口，每个程序只保留最靠前的一个。
pub fn list_windows() -> Vec<WindowInfo> {
    unsafe extern "system" fn collect(hwnd: HWND, param: LPARAM) -> BOOL {
        let list = &mut *(param as *mut Vec<WindowInfo>);
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let mut buf = [0u16; 256];
        let len = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        if len > 0 {
            if let Some(exe) = window_exe(hwnd as isize) {
                if !list.iter().any(|w| w.exe.eq_ignore_ascii_case(&exe)) {
                    let title = String::from_utf16_lossy(&buf[..len as usize]);
                    list.push(WindowInfo { title, exe });
                }
            }
        }
        1
    }
    let mut list: Vec<WindowInfo> = vec![];
    unsafe { EnumWindows(Some(collect), &mut list as *mut _ as LPARAM) };
    list
}

pub fn beep(freq: u32, ms: u32) {
    std::thread::spawn(move || unsafe { Beep(freq, ms) });
}

pub fn is_admin() -> bool {
    unsafe { IsUserAnAdmin() != 0 }
}

pub const WAIT_PID_ARG: &str = "--wait-pid=";

/// 弹出 UAC 并以管理员身份启动新实例；用户拒绝时返回 false。
pub fn relaunch_as_admin() -> bool {
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let Ok(exe) = std::env::current_exe() else {
        return false;
    };
    let exe = wide(&exe.to_string_lossy());
    let verb = wide("runas");
    let args = wide(&format!("{WAIT_PID_ARG}{}", std::process::id()));
    let result = unsafe {
        ShellExecuteW(
            null_mut(),
            verb.as_ptr(),
            exe.as_ptr(),
            args.as_ptr(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    result as isize > 32
}

/// 等待旧实例退出，否则新实例会被单实例检查拦下。
pub fn wait_for_previous_instance() {
    let pid = std::env::args().find_map(|a| a.strip_prefix(WAIT_PID_ARG)?.parse().ok());
    if let Some(pid) = pid {
        unsafe {
            let process = OpenProcess(PROCESS_SYNCHRONIZE, 0, pid);
            if !process.is_null() {
                WaitForSingleObject(process, 5000);
                CloseHandle(process);
            }
        }
    }
}
