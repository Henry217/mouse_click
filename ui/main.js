const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const win = window.__TAURI__.window.getCurrentWindow();

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const BUTTONS = { left: '左键', right: '右键', middle: '中键', x1: '后退侧键', x2: '前进侧键' };
const ACTIONS = { single: '单击', double: '双击', triple: '三击', hold: '长按' };
const MAX_INTERVAL = 100 * 3600_000 - 1;
const MAX_POINTS = 1000;

let store;
let phase = 'idle';
let hotkeyErrors = {};
let capturing = null; // null | 'pick' | 'record'
let lastRecorded = null;

// ---------- 工具 ----------

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function icon(path, label, onclick, disabled = false) {
  const b = el('button', { type: 'button', title: label, ariaLabel: label, onclick, disabled });
  b.innerHTML = `<svg viewBox="0 0 12 12"><path d="${path}"/></svg>`;
  return b;
}

let toastTimer;
function toast(message) {
  const t = $('#toast');
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3200);
}

const call = (cmd, args) => invoke(cmd, args).catch((e) => toast(String(e)));

function formatMs(ms) {
  if (ms < 1000) return `${ms} 毫秒`;
  if (ms < 60_000) return `${+(ms / 1000).toFixed(3)} 秒`;
  return `${+(ms / 60_000).toFixed(2)} 分钟`;
}

function formatElapsed(ms) {
  const s = Math.floor(ms / 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const rest = `${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
  return h ? `${h}:${rest}` : `${rest}.${Math.floor(ms / 100) % 10}`;
}

/** 解析整数并限制在输入框的 min/max 内；空值或非法值返回 null。 */
function readInt(input) {
  if (input.value.trim() === '' || !Number.isFinite(+input.value)) return null;
  const min = input.min === '' ? -Infinity : +input.min;
  const max = input.max === '' ? Infinity : +input.max;
  return Math.min(max, Math.max(min, Math.round(+input.value)));
}

// ---------- 状态保存 ----------

let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 120);
}
function flush() {
  clearTimeout(saveTimer);
  return call('save_store', { store });
}
function changed() {
  render();
  save();
}

// ---------- 数据绑定 ----------

const getPath = (path) => path.split('.').reduce((o, k) => o[k], store);
function setPath(path, value) {
  const [group, key] = path.split('.');
  store[group][key] = value;
  if (path === 'settings.alwaysOnTop') call('set_always_on_top', { value });
  changed();
}

function setupBindings() {
  for (const node of $$('[data-bind]')) {
    const path = node.dataset.bind;
    if (node.classList.contains('seg')) {
      node.setAttribute('role', 'radiogroup');
      for (const b of $$('button', node)) {
        b.setAttribute('role', 'radio');
        b.onclick = () => setPath(path, b.dataset.v);
      }
    } else if (node.type === 'checkbox') {
      node.onchange = () => setPath(path, node.checked);
    } else {
      bindNumber(node, (v) => setPath(path, v), () => (node.value = getPath(path)));
    }
  }
}

/** 输入时即时生效，失焦时把显示值校正为实际值。 */
function bindNumber(input, apply, onBlur) {
  input.oninput = () => {
    const v = readInt(input);
    if (v !== null) apply(v);
  };
  input.onblur = onBlur;
  input.onfocus = () => input.select();
}

function setInput(input, value) {
  if (document.activeElement !== input) input.value = value;
}

// ---------- 渲染 ----------

const INTERVAL_UNITS = { h: [3600_000, 100], m: [60_000, 60], s: [1000, 60], ms: [1, 1000] };

function render() {
  const { config, settings } = store;

  for (const node of $$('[data-bind]')) {
    const value = getPath(node.dataset.bind);
    if (node.classList.contains('seg')) {
      for (const b of $$('button', node)) b.setAttribute('aria-checked', b.dataset.v === value);
    } else if (node.type === 'checkbox') node.checked = value;
    else setInput(node, value);
  }
  for (const node of $$('[data-show]')) {
    const [path, value] = node.dataset.show.split('=');
    node.hidden = getPath(path) !== value;
  }

  for (const key of $$('.key')) key.setAttribute('aria-checked', key.dataset.button === config.button);
  $('#button-name').textContent = `${BUTTONS[config.button]} · ${ACTIONS[config.action]}`;

  for (const input of $$('[data-part]')) {
    const [unit, mod] = INTERVAL_UNITS[input.dataset.part];
    setInput(input, Math.floor(config.intervalMs / unit) % mod);
  }
  for (const b of $$('#presets button')) b.classList.toggle('on', +b.dataset.ms === config.intervalMs);
  const rate = 1000 / config.intervalMs;
  $('#rate').textContent = rate >= 1 ? `约每秒 ${+rate.toFixed(1)} 次` : `每 ${formatMs(config.intervalMs)}一次`;

  const byRound = config.position === 'points';
  $('#count-label').textContent = byRound ? '循环多少轮后停止' : '执行多少次后停止';
  $('#count-unit').textContent = byRound ? '轮' : '次';

  const theme = settings.theme === 'system' ? (darkQuery.matches ? 'dark' : 'light') : settings.theme;
  document.documentElement.dataset.theme = theme;
  $('#go-key').textContent = prettyHotkey(settings.hotkeyToggle);

  renderHotkeys();
  renderPoints();
  renderProfiles();
}

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
darkQuery.onchange = () => render();

// ---------- 间隔 ----------

function setupInterval() {
  const inputs = $$('[data-part]');
  for (const input of inputs) {
    bindNumber(input, () => {
      const total = inputs.reduce((sum, i) => sum + (readInt(i) ?? 0) * INTERVAL_UNITS[i.dataset.part][0], 0);
      setPath('config.intervalMs', Math.min(MAX_INTERVAL, Math.max(1, total)));
    }, render);
  }
  for (const b of $$('#presets button')) b.onclick = () => setPath('config.intervalMs', +b.dataset.ms);
}

// ---------- 点位 ----------

function renderPoints() {
  const box = $('#points');
  const { points } = store.config;
  $('#point-count').textContent = points.length ? `${points.length} 个，按顺序循环点击` : '';
  $('#clear-points').hidden = !points.length;
  // 正在编辑某一行时不重建，否则输入框会失去焦点
  if (box.contains(document.activeElement) && box.children.length === points.length) return;

  if (!points.length) {
    const key = prettyHotkey(store.settings.hotkeyPoint);
    box.replaceChildren(el('p', { className: 'empty', textContent: `还没有点位。用“屏幕取点”点选位置${key ? `，或把光标移到目标处按 ${key}` : ''}。` }));
    return;
  }
  box.replaceChildren(...points.map(pointRow));
}

function pointRow(point, i) {
  const { points } = store.config;
  const number = (key, label, props, prefix, suffix) => {
    const input = el('input', { type: 'number', value: point[key] ?? '', ariaLabel: `点位 ${i + 1} ${label}`, ...props });
    input.oninput = () => {
      const v = readInt(input);
      if (v === null && key !== 'delayMs') return;
      point[key] = v;
      save();
    };
    input.onblur = () => (input.value = point[key] ?? '');
    const wrap = el('span', { className: 'num' });
    if (prefix) wrap.append(el('b', { textContent: prefix }));
    wrap.append(input);
    if (suffix) wrap.append(el('em', { textContent: suffix }));
    return wrap;
  };

  const button = el('select', { ariaLabel: `点位 ${i + 1} 按键` },
    new Option('默认按键', ''), ...Object.entries(BUTTONS).map(([v, t]) => new Option(t, v)));
  button.value = point.button ?? '';
  button.onchange = () => { point.button = button.value || null; save(); };

  const edit = (fn) => () => { document.activeElement?.blur(); fn(); changed(); };
  const swap = (a, b) => ([points[a], points[b]] = [points[b], points[a]]);
  const coord = { min: -100000, max: 100000 };
  return el('div', { className: 'point' },
    el('span', { textContent: i + 1 }),
    number('x', 'X 坐标', coord, 'X'),
    number('y', 'Y 坐标', coord, 'Y'),
    button,
    number('delayMs', '点击后等待', { min: 1, max: MAX_INTERVAL, placeholder: '默认间隔', title: '点击后等待多久再点下一个，留空使用全局间隔' }, '', '毫秒'),
    el('div', { className: 'icons' },
      icon('M2 7.5l4-4 4 4', '上移', edit(() => swap(i, i - 1)), i === 0),
      icon('M2 4.5l4 4 4-4', '下移', edit(() => swap(i, i + 1)), i === points.length - 1),
      icon('M2.5 2.5l7 7M9.5 2.5l-7 7', '删除', edit(() => points.splice(i, 1)))));
}

function addPoint(point) {
  const { config } = store;
  if (config.points.length >= MAX_POINTS) {
    toast(`最多 ${MAX_POINTS} 个点位`);
    return null;
  }
  const added = { x: point.x, y: point.y, button: point.button ?? null, delayMs: null };
  config.points.push(added);
  config.position = 'points';
  changed();
  return added;
}

function setupPoints() {
  $('#pick').onclick = () => call('start_capture', { record: false });
  $('#record').onclick = () => call('start_capture', { record: true });
  $('#capture-stop').onclick = () => call('stop_capture');
  $('#clear-points').onclick = () => {
    const removed = store.config.points;
    if (removed.length > 1 && !armed($('#clear-points'), '再点一次清空')) return;
    store.config.points = [];
    changed();
  };

  listen('capture-start', ({ payload }) => {
    capturing = payload;
    lastRecorded = null;
    showTab('position');
    const key = prettyHotkey(store.settings.hotkeyRecord);
    $('#capture-stop').textContent = payload === 'pick' ? '取消' : `停止录制${key ? ` ${key}` : ''}`;
    $('#capture-text').textContent = payload === 'pick' ? '点击屏幕任意位置取点，Esc 取消' : '录制中，已记录 0 次点击';
    $('#capture').hidden = false;
    renderPhase();
  });
  listen('capture-cursor', ({ payload: [x, y] }) => {
    $('#capture-text').textContent = `点击屏幕任意位置取点，Esc 取消　X ${x}  Y ${y}`;
  });
  listen('capture-click', ({ payload }) => {
    if (capturing !== 'record') {
      addPoint({ x: payload.x, y: payload.y });
      return;
    }
    // 两次点击的时间差即为前一个点位的等待时间
    if (lastRecorded) lastRecorded.point.delayMs = Math.max(1, payload.t - lastRecorded.t);
    const point = addPoint(payload);
    if (!point) return call('stop_capture');
    lastRecorded = { point, t: payload.t, count: (lastRecorded?.count ?? 0) + 1 };
    $('#capture-text').textContent = `录制中，已记录 ${lastRecorded.count} 次点击`;
  });
  listen('capture-end', () => {
    capturing = null;
    lastRecorded = null;
    $('#capture').hidden = true;
    renderPhase();
  });
  listen('point-hotkey', ({ payload: [x, y] }) => {
    if (phase !== 'idle' || capturing) return;
    if (addPoint({ x, y })) toast(`已添加点位 ${x}, ${y}`);
  });
}

/** 两步确认：第一次点击改变按钮文字，2.5 秒内再点才返回 true。 */
function armed(button, text) {
  if (button.dataset.armed) return true;
  const original = button.textContent;
  button.dataset.armed = '1';
  button.textContent = text;
  setTimeout(() => {
    delete button.dataset.armed;
    button.textContent = original;
  }, 2500);
  return false;
}

// ---------- 目标程序 ----------

function setupTarget() {
  const select = $('#target');
  const fill = async () => {
    const current = store.config.targetExe;
    const windows = (await call('list_windows')) ?? [];
    const options = windows.map((w) => new Option(`${w.exe} · ${w.title.slice(0, 40)}`, w.exe));
    if (current && !windows.some((w) => w.exe === current)) options.unshift(new Option(`${current}（未运行）`, current));
    select.replaceChildren(new Option('不限制', ''), ...options);
    select.value = store.config.targetExe;
  };
  select.onchange = () => setPath('config.targetExe', select.value);
  return fill;
}
let refreshTargets;

// ---------- 方案 ----------

function describe(c) {
  const where = c.position === 'points' ? `${c.points.length} 个点位` : '跟随光标';
  const stop = { never: '不自动停止', count: `${c.stopCount} ${c.position === 'points' ? '轮' : '次'}后停止`, time: `${c.stopSeconds} 秒后停止` }[c.stop];
  return `${BUTTONS[c.button]}${ACTIONS[c.action]}，间隔 ${formatMs(c.intervalMs)}，${where}，${stop}`;
}

function renderProfiles() {
  const box = $('#profiles');
  if (!store.profiles.length) {
    box.replaceChildren(el('p', { className: 'empty', textContent: '还没有方案。调好点击和位置后，在上方命名保存。' }));
    return;
  }
  box.replaceChildren(...store.profiles.map((p, i) => {
    const del = el('button', { className: 'btn quiet', textContent: '删除' });
    del.onclick = () => {
      if (!armed(del, '确认删除')) return;
      store.profiles.splice(i, 1);
      changed();
    };
    const load = el('button', { className: 'btn', textContent: '载入', ariaLabel: `载入 ${p.name}` });
    load.onclick = () => {
      store.config = structuredClone(p.config);
      changed();
      refreshTargets();
      toast(`已载入“${p.name}”`);
    };
    return el('div', { className: 'profile' },
      el('div', {}, el('strong', { textContent: p.name }), el('small', { textContent: describe(p.config), title: describe(p.config) })),
      del, load);
  }));
}

function setupProfiles() {
  $('#profile-form').onsubmit = (e) => {
    e.preventDefault();
    const name = $('#profile-name').value.trim();
    if (!name) return toast('请先填写方案名称');
    const profile = { name, config: structuredClone(store.config) };
    const i = store.profiles.findIndex((p) => p.name === name);
    if (i >= 0) store.profiles[i] = profile;
    else store.profiles.push(profile);
    $('#profile-name').value = '';
    changed();
    toast(i >= 0 ? `已更新“${name}”` : `已保存“${name}”`);
  };
}

// ---------- 热键 ----------

const KEY_NAMES = {
  Control: 'Ctrl', Super: 'Win', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Space: '空格',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
};
const prettyHotkey = (keys) =>
  keys.split('+').filter(Boolean)
    .map((k) => KEY_NAMES[k] ?? k.replace(/^(Key|Digit)(?=.$)/, '').replace(/^Numpad/, '小键盘 '))
    .join(' + ');

let listening = null;

function renderHotkeys() {
  for (const b of $$('.hotkey')) {
    const id = b.dataset.hotkey;
    const active = listening === id;
    b.classList.toggle('listening', active);
    b.classList.toggle('error', !active && !!hotkeyErrors[id]);
    b.textContent = active ? '请按键…' : prettyHotkey(store.settings[id]) || '未设置';
    const label = b.previousElementSibling;
    $('.err', label)?.remove();
    if (!active && hotkeyErrors[id]) label.append(el('small', { className: 'err', textContent: hotkeyErrors[id] }));
  }
}

async function finishListening(value) {
  const id = listening;
  listening = null;
  if (value !== undefined) store.settings[id] = value;
  render();
  await flush();
  hotkeyErrors = (await call('apply_hotkeys')) ?? {};
  renderHotkeys();
}

function setupHotkeys() {
  for (const b of $$('.hotkey')) {
    b.onclick = async () => {
      if (listening) return;
      listening = b.dataset.hotkey;
      renderHotkeys();
      await call('suspend_hotkeys');
    };
    b.onblur = () => listening && finishListening();
  }
  addEventListener('keydown', (e) => {
    if (!listening) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat || ['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
    const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean);
    if (!mods.length && e.code === 'Escape') return finishListening();
    if (!mods.length && e.code === 'Backspace') return finishListening('');
    // 单独的字母、数字等会让用户无法正常打字
    const typing = /^(Key|Digit|Numpad|Arrow|Space|Enter|Tab|Backspace|Delete|Backquote|Minus|Equal|Bracket|Backslash|Semicolon|Quote|Comma|Period|Slash)/.test(e.code);
    if (typing && !mods.some((m) => m !== 'Shift')) return toast('这个按键需要搭配 Ctrl、Alt 或 Win 使用');
    finishListening([...mods, e.code].join('+'));
  }, true);
}

// ---------- 运行状态 ----------

const PHASE_TEXT = {
  running: '点击中',
  pausedSelf: '已暂停：目标在本窗口上',
  pausedTarget: '已暂停：等待目标程序',
  pausedBlocked: '已暂停：输入被系统拦截',
};
const END_TEXT = { user: '已停止', count: '已完成设定次数', time: '已到设定时长', failsafe: '左上角急停已触发' };

function renderPhase() {
  document.body.dataset.phase = phase;
  $('#go-text').textContent = phase === 'idle' ? '开始点击' : '停止';
  const locked = phase !== 'idle' || capturing !== null;
  for (const s of $$('.lockable')) s.inert = locked;
  $('#mouse').inert = locked;
}

function onStatus(s) {
  if (s.phase !== phase) {
    phase = s.phase;
    renderPhase();
  }
  $('#status-text').textContent =
    phase === 'idle' ? END_TEXT[s.reason] ?? '就绪'
    : phase === 'countdown' ? `${(s.countdownMs / 1000).toFixed(1)} 秒后开始`
    : PHASE_TEXT[phase];
  $('#cps').textContent = s.cps >= 100 ? Math.round(s.cps) : +s.cps.toFixed(s.cps < 1 ? 2 : 1);
  $('#cps-label').textContent = phase === 'idle' && s.clicks ? '平均次/秒' : '次/秒';
  $('#clicks').textContent = s.clicks.toLocaleString('zh-CN');
  $('#elapsed').textContent = formatElapsed(s.elapsedMs);
}

// ---------- 导航与启动 ----------

function showTab(name) {
  for (const b of $$('[data-tab]')) b.setAttribute('aria-selected', b.dataset.tab === name);
  for (const s of $$('[data-page]')) s.classList.toggle('active', s.dataset.page === name);
  if (name === 'position') refreshTargets();
}

async function main() {
  const data = await invoke('init');
  store = data.store;
  hotkeyErrors = data.hotkeyErrors;

  setupBindings();
  setupInterval();
  setupPoints();
  setupProfiles();
  setupHotkeys();
  refreshTargets = setupTarget();

  for (const b of $$('[data-tab]')) b.onclick = () => showTab(b.dataset.tab);
  for (const key of $$('.key')) {
    key.onclick = () => setPath('config.button', key.dataset.button);
    key.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); key.onclick(); }
    };
  }
  $('#go').onclick = async () => {
    if (phase !== 'idle') return call('stop');
    await flush();
    call('start');
  };
  $('#win-min').onclick = () => win.minimize();
  $('#win-close').onclick = async () => { await flush(); win.close(); };
  $('#admin').onclick = async () => { await flush(); call('restart_as_admin'); };
  $('#admin').hidden = data.isAdmin;
  $('#admin-label').textContent = data.isAdmin ? '正以管理员身份运行' : '以普通权限运行';
  if (!data.isAdmin) $('#admin-label').append(el('small', { textContent: '目标程序以管理员身份运行时，需要同样的权限才能点击它' }));
  addEventListener('contextmenu', (e) => { if (!e.target.matches('input')) e.preventDefault(); });

  await listen('status', ({ payload }) => onStatus(payload));
  await listen('notice', ({ payload }) => toast(payload));

  showTab('click');
  render();
  renderPhase();
  onStatus(data.status);
  if (hotkeyErrors.hotkeyToggle) toast(`热键 ${prettyHotkey(store.settings.hotkeyToggle)} ${hotkeyErrors.hotkeyToggle}，可在“设置”中更换`);
}

main().catch((e) => toast(`启动失败：${e}`));
