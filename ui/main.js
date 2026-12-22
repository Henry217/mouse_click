import { setLanguage, t, translatePage } from './i18n.js';

const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const win = window.__TAURI__.window.getCurrentWindow();

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const BUTTONS = ['left', 'right', 'middle', 'x1', 'x2'];
const MAX_INTERVAL = 100 * 3600_000 - 1;
const MAX_POINTS = 1000;

let store;
let phase = 'idle';
let hotkeyErrors = {};
let capturing = null; // null | 'pick' | 'record'
let lastRecorded = null;
let lastStatus = null;
let isAdmin = false;

// ---------- Helpers ----------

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
  const box = $('#toast');
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (box.hidden = true), 3200);
}

/** The backend reports errors as codes, optionally followed by ": details". */
function errorText(error) {
  const [code, ...details] = String(error).split(': ');
  return [t(`errors.${code}`), ...details].join(': ').replace(/^errors\./, '');
}
const call = (cmd, args) => invoke(cmd, args).catch((e) => toast(errorText(e)));

function formatMs(ms) {
  if (ms < 1000) return t('timeMs', ms);
  if (ms < 60_000) return t('timeS', +(ms / 1000).toFixed(3));
  return t('timeMin', +(ms / 60_000).toFixed(2));
}

function formatElapsed(ms) {
  const s = Math.floor(ms / 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const rest = `${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
  return h ? `${h}:${rest}` : `${rest}.${Math.floor(ms / 100) % 10}`;
}

/** Parse an integer and clamp it to the input's min/max. Empty or invalid input gives null. */
function readInt(input) {
  if (input.value.trim() === '' || !Number.isFinite(+input.value)) return null;
  const min = input.min === '' ? -Infinity : +input.min;
  const max = input.max === '' ? Infinity : +input.max;
  return Math.min(max, Math.max(min, Math.round(+input.value)));
}

// ---------- Saving ----------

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

// ---------- Data binding ----------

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

/** Apply while typing; on blur, correct the displayed value to the one in effect. */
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

// ---------- Rendering ----------

const INTERVAL_UNITS = { h: [3600_000, 100], m: [60_000, 60], s: [1000, 60], ms: [1, 1000] };

function render() {
  const { config, settings } = store;
  setLanguage(settings.language);
  translatePage();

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
  $('#button-name').textContent = `${t(`buttons.${config.button}`)} · ${t(`actions.${config.action}`)}`;

  for (const input of $$('[data-part]')) {
    const [unit, mod] = INTERVAL_UNITS[input.dataset.part];
    setInput(input, Math.floor(config.intervalMs / unit) % mod);
  }
  for (const b of $$('#presets button')) {
    b.textContent = formatMs(+b.dataset.ms);
    b.classList.toggle('on', +b.dataset.ms === config.intervalMs);
  }
  const rate = 1000 / config.intervalMs;
  $('#rate').textContent = rate >= 1 ? t('perSecond', +rate.toFixed(1)) : t('every', formatMs(config.intervalMs));

  const byRound = config.position === 'points';
  $('#count-label').textContent = t(byRound ? 'stopAfterRounds' : 'stopAfterClicks');
  $('#count-unit').textContent = t(byRound ? 'rounds' : 'times');

  const theme = settings.theme === 'system' ? (darkQuery.matches ? 'dark' : 'light') : settings.theme;
  document.documentElement.dataset.theme = theme;
  $('#go-key').textContent = prettyHotkey(settings.hotkeyToggle);

  // The first option is static; the rest are app names
  const anyApp = $('#target').options[0];
  if (anyApp) anyApp.text = t('noLimit');
  $('#admin').hidden = isAdmin;
  $('#admin-label').textContent = t(isAdmin ? 'isAdmin' : 'notAdmin');
  if (!isAdmin) $('#admin-label').append(el('small', { textContent: t('notAdminHint') }));

  renderHotkeys();
  renderPoints();
  renderProfiles();
  renderPhase();
  if (lastStatus) onStatus(lastStatus);
}

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
darkQuery.onchange = () => render();

// ---------- Interval ----------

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

// ---------- Points ----------

function renderPoints() {
  const box = $('#points');
  const { points } = store.config;
  $('#point-count').textContent = points.length ? t('pointCount', points.length) : '';
  $('#clear-points').hidden = !points.length;
  // Do not rebuild while a row is being edited, or its input would lose focus
  if (box.contains(document.activeElement) && box.children.length === points.length) return;

  if (!points.length) {
    const key = prettyHotkey(store.settings.hotkeyPoint);
    box.replaceChildren(el('p', { className: 'empty', textContent: t('noPoints', key) }));
    return;
  }
  box.replaceChildren(...points.map(pointRow));
}

function pointRow(point, i) {
  const { points } = store.config;
  const number = (key, label, props, prefix, suffix) => {
    const input = el('input', { type: 'number', value: point[key] ?? '', ariaLabel: t('pointField', i + 1, t(label)), ...props });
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

  const button = el('select', { ariaLabel: t('pointField', i + 1, t('button')) },
    new Option(t('defaultButton'), ''), ...BUTTONS.map((v) => new Option(t(`buttons.${v}`), v)));
  button.value = point.button ?? '';
  button.onchange = () => { point.button = button.value || null; save(); };

  const edit = (fn) => () => { document.activeElement?.blur(); fn(); changed(); };
  const swap = (a, b) => ([points[a], points[b]] = [points[b], points[a]]);
  const coord = { min: -100000, max: 100000 };
  return el('div', { className: 'point' },
    el('span', { textContent: i + 1 }),
    number('x', 'x', coord, 'X'),
    number('y', 'y', coord, 'Y'),
    button,
    number('delayMs', 'wait', { min: 1, max: MAX_INTERVAL, placeholder: t('defaultWait'), title: t('waitHint') }, '', t('ms')),
    el('div', { className: 'icons' },
      icon('M2 7.5l4-4 4 4', t('up'), edit(() => swap(i, i - 1)), i === 0),
      icon('M2 4.5l4 4 4-4', t('down'), edit(() => swap(i, i + 1)), i === points.length - 1),
      icon('M2.5 2.5l7 7M9.5 2.5l-7 7', t('remove'), edit(() => points.splice(i, 1)))));
}

function addPoint(point) {
  const { config } = store;
  if (config.points.length >= MAX_POINTS) {
    toast(t('maxPoints', MAX_POINTS));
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
    if (removed.length > 1 && !armed($('#clear-points'), t('confirmClear'))) return;
    store.config.points = [];
    changed();
  };

  listen('capture-start', ({ payload }) => {
    capturing = payload;
    lastRecorded = null;
    showTab('position');
    const key = prettyHotkey(store.settings.hotkeyRecord);
    $('#capture-stop').textContent = payload === 'pick' ? t('cancel') : t('stopRecording', key);
    $('#capture-text').textContent = payload === 'pick' ? t('picking') : t('recording', 0);
    $('#capture').hidden = false;
    renderPhase();
  });
  listen('capture-cursor', ({ payload: [x, y] }) => {
    $('#capture-text').textContent = `${t('picking')}  X ${x}  Y ${y}`;
  });
  listen('capture-click', ({ payload }) => {
    if (capturing !== 'record') {
      addPoint({ x: payload.x, y: payload.y });
      return;
    }
    // The gap between two clicks is how long to wait after the earlier one
    if (lastRecorded) lastRecorded.point.delayMs = Math.max(1, payload.t - lastRecorded.t);
    const point = addPoint(payload);
    if (!point) return call('stop_capture');
    lastRecorded = { point, t: payload.t, count: (lastRecorded?.count ?? 0) + 1 };
    $('#capture-text').textContent = t('recording', lastRecorded.count);
  });
  listen('capture-end', () => {
    capturing = null;
    lastRecorded = null;
    $('#capture').hidden = true;
    renderPhase();
  });
  listen('point-hotkey', ({ payload: [x, y] }) => {
    if (phase !== 'idle' || capturing) return;
    if (addPoint({ x, y })) toast(t('pointAdded', x, y));
  });
}

/** Two-step confirmation: the first click changes the label; returns true if clicked again within 2.5 s. */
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

// ---------- Target app ----------

function setupTarget() {
  const select = $('#target');
  const fill = async () => {
    const current = store.config.targetExe;
    const windows = (await call('list_windows')) ?? [];
    const options = windows.map((w) => new Option(`${w.exe} · ${w.title.slice(0, 40)}`, w.exe));
    if (current && !windows.some((w) => w.exe === current)) options.unshift(new Option(t('notRunning', current), current));
    select.replaceChildren(new Option(t('noLimit'), ''), ...options);
    select.value = store.config.targetExe;
  };
  select.onchange = () => setPath('config.targetExe', select.value);
  return fill;
}
let refreshTargets;

// ---------- Profiles ----------

function describe(c) {
  const byRound = c.position === 'points';
  const stop = {
    never: () => t('descNever'),
    count: () => t(byRound ? 'descRounds' : 'descCount', c.stopCount),
    time: () => t('descTime', c.stopSeconds),
  }[c.stop]();
  return [
    `${t(`buttons.${c.button}`)} · ${t(`actions.${c.action}`)}`,
    t('descInterval', formatMs(c.intervalMs)),
    byRound ? t('descPoints', c.points.length) : t('descCursor'),
    stop,
  ].join(t('comma'));
}

function renderProfiles() {
  const box = $('#profiles');
  if (!store.profiles.length) {
    box.replaceChildren(el('p', { className: 'empty', textContent: t('noProfiles') }));
    return;
  }
  box.replaceChildren(...store.profiles.map((p, i) => {
    const del = el('button', { className: 'btn quiet', textContent: t('delete') });
    del.onclick = () => {
      if (!armed(del, t('confirmDelete'))) return;
      store.profiles.splice(i, 1);
      changed();
    };
    const load = el('button', { className: 'btn', textContent: t('load'), ariaLabel: t('loadNamed', p.name) });
    load.onclick = () => {
      store.config = structuredClone(p.config);
      changed();
      refreshTargets();
      toast(t('profileLoaded', p.name));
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
    if (!name) return toast(t('nameRequired'));
    const profile = { name, config: structuredClone(store.config) };
    const i = store.profiles.findIndex((p) => p.name === name);
    if (i >= 0) store.profiles[i] = profile;
    else store.profiles.push(profile);
    $('#profile-name').value = '';
    changed();
    toast(t(i >= 0 ? 'profileUpdated' : 'profileSaved', name));
  };
}

// ---------- Hotkeys ----------

const KEY_NAMES = {
  Control: 'Ctrl', Super: 'Win', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
};
const prettyHotkey = (keys) =>
  keys.split('+').filter(Boolean)
    .map((k) => (k === 'Space' ? t('space') : KEY_NAMES[k]) ?? k.replace(/^(Key|Digit)(?=.$)/, '').replace(/^Numpad/, t('numpad')))
    .join(' + ');

let listening = null;

function renderHotkeys() {
  for (const b of $$('.hotkey')) {
    const id = b.dataset.hotkey;
    const active = listening === id;
    b.classList.toggle('listening', active);
    b.classList.toggle('error', !active && !!hotkeyErrors[id]);
    b.textContent = active ? t('pressKey') : prettyHotkey(store.settings[id]) || t('notSet');
    const label = b.previousElementSibling;
    $('.err', label)?.remove();
    if (!active && hotkeyErrors[id]) label.append(el('small', { className: 'err', textContent: errorText(hotkeyErrors[id]) }));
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
    // A bare letter or digit as a global hotkey would make normal typing impossible
    const typing = /^(Key|Digit|Numpad|Arrow|Space|Enter|Tab|Backspace|Delete|Backquote|Minus|Equal|Bracket|Backslash|Semicolon|Quote|Comma|Period|Slash)/.test(e.code);
    if (typing && !mods.some((m) => m !== 'Shift')) return toast(t('needsModifier'));
    finishListening([...mods, e.code].join('+'));
  }, true);
}

// ---------- Run status ----------

function renderPhase() {
  document.body.dataset.phase = phase;
  $('#go-text').textContent = t(phase === 'idle' ? 'start' : 'stop');
  const locked = phase !== 'idle' || capturing !== null;
  for (const s of $$('.lockable')) s.inert = locked;
  $('#mouse').inert = locked;
}

function onStatus(s) {
  lastStatus = s;
  if (s.phase !== phase) {
    phase = s.phase;
    renderPhase();
  }
  $('#status-text').textContent =
    phase === 'idle' ? (s.reason ? t(`ends.${s.reason}`) : t('ready'))
    : phase === 'countdown' ? t('startsIn', (s.countdownMs / 1000).toFixed(1))
    : t(`phases.${phase}`);
  $('#cps').textContent = s.cps >= 100 ? Math.round(s.cps) : +s.cps.toFixed(s.cps < 1 ? 2 : 1);
  $('#cps-label').textContent = t(phase === 'idle' && s.clicks ? 'avgCps' : 'cps');
  $('#clicks').textContent = s.clicks.toLocaleString(document.documentElement.lang);
  $('#elapsed').textContent = formatElapsed(s.elapsedMs);
}

// ---------- Navigation and startup ----------

function showTab(name) {
  for (const b of $$('[data-tab]')) b.setAttribute('aria-selected', b.dataset.tab === name);
  for (const s of $$('[data-page]')) s.classList.toggle('active', s.dataset.page === name);
  if (name === 'position') refreshTargets();
}

async function main() {
  const data = await invoke('init');
  store = data.store;
  hotkeyErrors = data.hotkeyErrors;
  isAdmin = data.isAdmin;
  lastStatus = data.status;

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
  addEventListener('contextmenu', (e) => { if (!e.target.matches('input')) e.preventDefault(); });

  await listen('status', ({ payload }) => onStatus(payload));
  await listen('notice', ({ payload }) => toast(errorText(payload)));

  phase = data.status.phase;
  showTab('click');
  render();
  if (hotkeyErrors.hotkeyToggle) toast(t('hotkeyProblem', prettyHotkey(store.settings.hotkeyToggle), errorText(hotkeyErrors.hotkeyToggle)));
}

main().catch((e) => toast(t('startupFailed', e)));
