# MouseClick

A mouse auto-clicker for Windows, built with Tauri 2. The frontend is plain HTML/CSS/JS with no bundler. The click engine is written in Rust and calls the Win32 `SendInput` API directly.

## Features

- Left, right, middle and both side buttons; single, double and triple click, or press and hold
- Intervals from 1 millisecond to 100 hours, with optional random variation
- Click at the cursor, or cycle through a list of fixed points, each with its own button and wait time
- Add points by picking them on screen, recording real clicks, or pressing a hotkey
- Stop automatically after a number of clicks or rounds, or after a set time; optional start delay
- Click only while a chosen program is in the foreground; pauses while the click position is over the app's own window
- Saved profiles, system tray, always on top, light and dark themes, sounds, restart as administrator
- English (default) and Simplified Chinese, switchable under Settings > Language

## Default hotkeys

You can change these under Settings.

| Hotkey | Action |
| --- | --- |
| F6 | Start / stop clicking |
| F7 | Add the current cursor position as a point |
| F9 | Start / stop recording |

In an emergency, throw the cursor into the top-left corner of the main screen to stop.

## Development

Requires Rust (MSVC toolchain) and Node.js.

```powershell
npm install
npm run dev      # run in development
npm run build    # build the exe and the installer
```

Output goes to `src-tauri/target/release/`: `mouseclick.exe` runs without installation, and the installer is in `bundle/nsis/`.

## Code layout

- `src-tauri/src/engine.rs`: click engine (timing, randomization, stop conditions)
- `src-tauri/src/capture.rs`: point picking and recording (low-level mouse hook)
- `src-tauri/src/win.rs`: Win32 wrappers
- `src-tauri/src/config.rs`: config model and persistence
- `src-tauri/src/main.rs`: window, tray, hotkeys and frontend commands
- `ui/i18n.js`: UI strings for each language
- `ui/`: the rest of the interface

Settings are stored in `%APPDATA%\com.mouseclick.app\config.json`.

## Limitations

- Without administrator rights, the app cannot click programs that run as administrator. Use Settings > Restart as administrator.
- Some games with anti-cheat software block or forbid simulated input.
