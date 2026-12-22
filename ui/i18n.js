// UI strings. Values may be functions when the text depends on arguments.
const en = {
  appName: 'MouseClick',
  minimize: 'Minimize', close: 'Close',
  tabClick: 'Click', tabPosition: 'Position', tabProfiles: 'Profiles', tabSettings: 'Settings',

  mouseButtons: 'Choose a mouse button',
  buttons: { left: 'Left button', right: 'Right button', middle: 'Middle button', x1: 'Back button', x2: 'Forward button' },
  actions: { single: 'Single click', double: 'Double click', triple: 'Triple click', hold: 'Press and hold' },
  cps: 'clicks/s', avgCps: 'avg clicks/s', clicks: 'Clicks', elapsed: 'Elapsed',
  start: 'Start', stop: 'Stop',

  action: 'Action', clickType: 'Click type', single: 'Single', double: 'Double', triple: 'Triple', hold: 'Hold',
  holdTime: 'Hold for', ms: 'ms',
  interval: 'Interval', hours: 'Hours', minutes: 'Minutes', seconds: 'Seconds', milliseconds: 'Milliseconds',
  hUnit: 'h', mUnit: 'min', sUnit: 's',
  jitter: 'Random variation', jitterHint: 'Each interval is lengthened or shortened by up to this much',
  perSecond: (n) => `about ${n} per second`, every: (time) => `once every ${time}`,
  startStop: 'Start and stop', delay: 'Start delay', delayHint: 'Wait this long after you press Start',
  autoStop: 'Stop automatically', never: 'Never', byCount: 'By count', byTime: 'By time',
  stopAfterClicks: 'Stop after', stopAfterRounds: 'Stop after', times: 'times', rounds: 'rounds', stopAfterTime: 'Stop after',

  where: 'Where to click', source: 'Location', followCursor: 'Follow cursor', fixedPoints: 'Fixed points',
  target: 'Only click while this app is in front', targetHint: 'Pauses when you switch to another window',
  noLimit: 'Any app', notRunning: (exe) => `${exe} (not running)`,
  points: 'Points', pointCount: (n) => (n === 1 ? '1 point' : `${n} points, clicked in order and repeated`),
  pick: 'Pick on screen', record: 'Record clicks', clear: 'Clear', confirmClear: 'Click again to clear',
  offset: 'Random offset', offsetHint: 'Clicks land anywhere within this radius', px: 'px',
  restore: 'Return cursor after each click',
  noPoints: (key) => `No points yet. Use “Pick on screen” to choose a spot${key ? `, or move the cursor there and press ${key}` : ''}.`,
  pointField: (i, name) => `Point ${i} ${name}`, x: 'X', y: 'Y', button: 'button', wait: 'wait after click',
  defaultButton: 'Default button', defaultWait: 'default', waitHint: 'Time to wait before the next point. Leave empty to use the interval.',
  up: 'Move up', down: 'Move down', remove: 'Remove',
  maxPoints: (n) => `You can add up to ${n} points`, pointAdded: (x, y) => `Added point ${x}, ${y}`,
  cancel: 'Cancel', stopRecording: (key) => `Stop recording${key ? ` ${key}` : ''}`,
  picking: 'Click anywhere on screen to pick a point. Esc to cancel.',
  recording: (n) => `Recording: ${n} ${n === 1 ? 'click' : 'clicks'}`,

  saveCurrent: 'Save current setup', profileName: 'Profile name', profilePlaceholder: 'Profile name (an existing name is overwritten)',
  saveProfile: 'Save profile', savedProfiles: 'Saved profiles', load: 'Load', loadNamed: (name) => `Load ${name}`,
  delete: 'Delete', confirmDelete: 'Confirm delete',
  noProfiles: 'No profiles yet. Set up clicking and position, then name and save the setup above.',
  profileLoaded: (name) => `Loaded “${name}”`, profileUpdated: (name) => `Updated “${name}”`, profileSaved: (name) => `Saved “${name}”`,
  nameRequired: 'Enter a profile name first',
  descInterval: (time) => `every ${time}`, descPoints: (n) => `${n} ${n === 1 ? 'point' : 'points'}`, descCursor: 'at the cursor',
  descNever: 'no auto-stop',
  descCount: (n) => `stops after ${n} ${n === 1 ? 'time' : 'times'}`,
  descRounds: (n) => `stops after ${n} ${n === 1 ? 'round' : 'rounds'}`,
  descTime: (n) => `stops after ${n} s`, comma: ', ',

  hotkeys: 'Global hotkeys', hotkeysHint: 'Click one, then press the new key. Esc cancels, Backspace clears.',
  hotkeyToggle: 'Start / stop', trigger: 'Trigger', triggerToggle: 'Press to toggle', triggerHold: 'Click while held',
  hotkeyPoint: 'Add point at cursor', hotkeyRecord: 'Start / stop recording',
  pressKey: 'Press a key…', notSet: 'Not set', space: 'Space', numpad: 'Num ',
  needsModifier: 'Combine this key with Ctrl, Alt or Win',
  behavior: 'Behavior', failsafe: 'Emergency stop corner', failsafeHint: 'Move the cursor to the top-left corner of the main screen to stop at once',
  sound: 'Start and stop sounds', onTop: 'Keep window on top', tray: 'Keep running in tray when closed',
  language: 'Language', appearance: 'Appearance', system: 'System', light: 'Light', dark: 'Dark',
  permissions: 'Permissions', isAdmin: 'Running as administrator', notAdmin: 'Running with standard permissions',
  notAdminHint: 'Apps that run as administrator can only be clicked with the same permissions',
  restartAdmin: 'Restart as administrator',

  ready: 'Ready', startsIn: (s) => `Starting in ${s} s`,
  phases: {
    running: 'Clicking', pausedSelf: 'Paused: over this window',
    pausedTarget: 'Paused: waiting for target app', pausedBlocked: 'Paused: input blocked by Windows',
  },
  ends: { user: 'Stopped', count: 'Finished: count reached', time: 'Finished: time is up', failsafe: 'Emergency stop triggered' },

  errors: {
    noPoints: 'The point list is empty. Add at least one point first.',
    captureActive: 'Finish picking or recording first',
    clickingActive: 'Stop clicking first',
    hookFailed: 'Could not install the mouse hook, so clicks cannot be captured',
    adminDenied: 'Administrator permission was not granted',
    saveFailed: 'Could not save the settings',
    hotkeyUnsupported: 'This key is not supported',
    hotkeyDuplicate: 'Already used by another hotkey here',
    hotkeyTaken: 'In use by another program. Choose a different key.',
  },
  hotkeyProblem: (key, error) => `${key}: ${error}`,
  startupFailed: (e) => `Startup failed: ${e}`,
  timeMs: (n) => `${n} ms`, timeS: (n) => `${n} s`, timeMin: (n) => `${n} min`,
};

const zh = {
  appName: '鼠标连点器',
  minimize: '最小化', close: '关闭',
  tabClick: '点击', tabPosition: '位置', tabProfiles: '方案', tabSettings: '设置',

  mouseButtons: '选择鼠标按键',
  buttons: { left: '左键', right: '右键', middle: '中键', x1: '后退侧键', x2: '前进侧键' },
  actions: { single: '单击', double: '双击', triple: '三击', hold: '长按' },
  cps: '次/秒', avgCps: '平均次/秒', clicks: '已点击', elapsed: '用时',
  start: '开始点击', stop: '停止',

  action: '动作', clickType: '点击方式', single: '单击', double: '双击', triple: '三击', hold: '长按',
  holdTime: '按住时长', ms: '毫秒',
  interval: '间隔', hours: '小时', minutes: '分钟', seconds: '秒', milliseconds: '毫秒',
  hUnit: '时', mUnit: '分', sUnit: '秒',
  jitter: '随机浮动', jitterHint: '每次间隔在此范围内随机增减',
  perSecond: (n) => `约每秒 ${n} 次`, every: (time) => `每 ${time}一次`,
  startStop: '开始与停止', delay: '启动延时', delayHint: '按下开始后先等待一段时间',
  autoStop: '自动停止', never: '不停止', byCount: '按次数', byTime: '按时长',
  stopAfterClicks: '执行多少次后停止', stopAfterRounds: '循环多少轮后停止', times: '次', rounds: '轮', stopAfterTime: '运行多久后停止',

  where: '点击位置', source: '位置来源', followCursor: '跟随光标', fixedPoints: '固定点位',
  target: '仅在此程序位于前台时点击', targetHint: '切到其他窗口会自动暂停',
  noLimit: '不限制', notRunning: (exe) => `${exe}（未运行）`,
  points: '点位', pointCount: (n) => `${n} 个，按顺序循环点击`,
  pick: '屏幕取点', record: '录制点击', clear: '清空', confirmClear: '再点一次清空',
  offset: '随机偏移', offsetHint: '落点在此半径内随机分布', px: '像素',
  restore: '点击后光标回到原位',
  noPoints: (key) => `还没有点位。用“屏幕取点”点选位置${key ? `，或把光标移到目标处按 ${key}` : ''}。`,
  pointField: (i, name) => `点位 ${i} ${name}`, x: 'X 坐标', y: 'Y 坐标', button: '按键', wait: '点击后等待',
  defaultButton: '默认按键', defaultWait: '默认间隔', waitHint: '点击后等待多久再点下一个，留空使用全局间隔',
  up: '上移', down: '下移', remove: '删除',
  maxPoints: (n) => `最多 ${n} 个点位`, pointAdded: (x, y) => `已添加点位 ${x}, ${y}`,
  cancel: '取消', stopRecording: (key) => `停止录制${key ? ` ${key}` : ''}`,
  picking: '点击屏幕任意位置取点，Esc 取消',
  recording: (n) => `录制中，已记录 ${n} 次点击`,

  saveCurrent: '保存当前配置', profileName: '方案名称', profilePlaceholder: '方案名称，同名会覆盖',
  saveProfile: '保存方案', savedProfiles: '已保存的方案', load: '载入', loadNamed: (name) => `载入 ${name}`,
  delete: '删除', confirmDelete: '确认删除',
  noProfiles: '还没有方案。调好点击和位置后，在上方命名保存。',
  profileLoaded: (name) => `已载入“${name}”`, profileUpdated: (name) => `已更新“${name}”`, profileSaved: (name) => `已保存“${name}”`,
  nameRequired: '请先填写方案名称',
  descInterval: (time) => `间隔 ${time}`, descPoints: (n) => `${n} 个点位`, descCursor: '跟随光标',
  descNever: '不自动停止', descCount: (n) => `${n} 次后停止`, descRounds: (n) => `${n} 轮后停止`,
  descTime: (n) => `${n} 秒后停止`, comma: '，',

  hotkeys: '全局热键', hotkeysHint: '点击后按下新按键，Esc 取消，Backspace 清除',
  hotkeyToggle: '开始 / 停止', trigger: '触发方式', triggerToggle: '按一下切换', triggerHold: '按住时点击',
  hotkeyPoint: '添加光标处为点位', hotkeyRecord: '开始 / 停止录制',
  pressKey: '请按键…', notSet: '未设置', space: '空格', numpad: '小键盘 ',
  needsModifier: '这个按键需要搭配 Ctrl、Alt 或 Win 使用',
  behavior: '行为', failsafe: '左上角急停', failsafeHint: '光标移到主屏幕左上角时立即停止',
  sound: '启停提示音', onTop: '窗口置顶', tray: '关闭窗口时保留在托盘',
  language: '语言', appearance: '外观', system: '跟随系统', light: '浅色', dark: '深色',
  permissions: '权限', isAdmin: '正以管理员身份运行', notAdmin: '以普通权限运行',
  notAdminHint: '目标程序以管理员身份运行时，需要同样的权限才能点击它',
  restartAdmin: '以管理员身份重启',

  ready: '就绪', startsIn: (s) => `${s} 秒后开始`,
  phases: {
    running: '点击中', pausedSelf: '已暂停：目标在本窗口上',
    pausedTarget: '已暂停：等待目标程序', pausedBlocked: '已暂停：输入被系统拦截',
  },
  ends: { user: '已停止', count: '已完成设定次数', time: '已到设定时长', failsafe: '左上角急停已触发' },

  errors: {
    noPoints: '点位列表是空的，请先添加至少一个点位',
    captureActive: '正在取点或录制，请先结束',
    clickingActive: '点击进行中，请先停止',
    hookFailed: '无法安装鼠标钩子，取点失败',
    adminDenied: '未获得管理员授权',
    saveFailed: '保存配置失败',
    hotkeyUnsupported: '不支持这个按键',
    hotkeyDuplicate: '与其他热键重复',
    hotkeyTaken: '已被其他程序占用，请换一个',
  },
  hotkeyProblem: (key, error) => `热键 ${key}：${error}`,
  startupFailed: (e) => `启动失败：${e}`,
  timeMs: (n) => `${n} 毫秒`, timeS: (n) => `${n} 秒`, timeMin: (n) => `${n} 分钟`,
};

const LANGUAGES = { en, zh };
let current = en;

export function setLanguage(code) {
  current = LANGUAGES[code] ?? en;
  document.documentElement.lang = current === zh ? 'zh-CN' : 'en';
}

/** Look up a string by dotted key, e.g. t('buttons.left') or t('every', '1 s'). */
export function t(key, ...args) {
  const value = key.split('.').reduce((o, k) => o?.[k], current);
  return typeof value === 'function' ? value(...args) : value ?? key;
}

/** Fill in static markup: data-i18n sets the text, data-i18n-<attr> sets an attribute. */
export function translatePage() {
  document.title = t('appName');
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);
  for (const attr of ['aria-label', 'placeholder']) {
    for (const node of document.querySelectorAll(`[data-i18n-${attr}]`)) {
      node.setAttribute(attr, t(node.getAttribute(`data-i18n-${attr}`)));
    }
  }
}
