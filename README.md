# 鼠标连点器

基于 Tauri 2 的 Windows 鼠标点击模拟程序。前端为原生 HTML/CSS/JS（无打包器），点击引擎用 Rust 直接调用 Win32 `SendInput`。

## 功能

- 左 / 右 / 中 / 两个侧键；单击、双击、三击、长按
- 间隔 1 毫秒至 100 小时，可加随机浮动
- 跟随光标，或按顺序循环点击多个固定点位（每个点位可单独设按键和等待时间）
- 屏幕取点、录制真实点击、热键添加光标处点位
- 按次数 / 轮数 / 时长自动停止，启动延时
- 仅在指定程序位于前台时点击；光标在本窗口上时自动暂停
- 方案保存与载入、托盘、置顶、深浅色、提示音、以管理员身份重启

## 默认热键（可在“设置”中修改）

| 热键 | 作用 |
| --- | --- |
| F6 | 开始 / 停止 |
| F7 | 把光标当前位置添加为点位 |
| F9 | 开始 / 停止录制 |

紧急情况下把光标甩到主屏幕左上角即可停止。

## 开发

需要 Rust（MSVC 工具链）和 Node.js。

```powershell
npm install
npm run dev      # 开发运行
npm run build    # 生成 exe 与安装包
```

产物位于 `src-tauri/target/release/`：`mouseclick.exe` 可直接运行，安装包在 `bundle/nsis/`。

## 代码结构

- `src-tauri/src/engine.rs`：点击引擎（计时、随机化、停止条件）
- `src-tauri/src/capture.rs`：取点与录制（低级鼠标钩子）
- `src-tauri/src/win.rs`：Win32 封装
- `src-tauri/src/config.rs`：配置模型与持久化
- `src-tauri/src/main.rs`：窗口、托盘、热键与前端命令
- `ui/`：界面

配置保存在 `%APPDATA%\com.mouseclick.app\config.json`。

## 限制

- 普通权限下无法点击以管理员身份运行的程序，需在“设置”中以管理员身份重启。
- 部分带反作弊的游戏会屏蔽或禁止模拟输入。
