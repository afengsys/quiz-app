/**
 * 本地记录：历史成绩 + 错题本。
 *
 * 只依赖 localStorage，浏览器隐私模式下会静默降级成「不保存」。
 */

const KEY = 'mks-quiz:v1';
const MAX_HISTORY = 30;

function emptyState() {
  return {
    history: [],
    wrong: {},
    wb: {},
    daily: {},
    settings: { autoNext: false, showWb: false },
    // 收藏本：{ 题目 id: 收藏时间戳 }；收藏夹：见下面的 folders
    fav: {},
    folders: [],
  };
}

/** 收藏夹：id 用时间戳串，items 是题目 id 数组（和收藏本互相独立）。 */
function normalizeFolders(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const f of raw) {
    if (!f || typeof f !== 'object') continue;
    const id = String(f.id ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: String(f.name ?? '未命名').slice(0, 20),
      at: Number(f.at) || 0,
      items: Array.isArray(f.items) ? [...new Set(f.items.filter((x) => typeof x === 'string'))] : [],
    });
  }
  return out.slice(0, 60);
}

function todayKey(d = new Date()) {
  const pad = (v) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 每天的答题数：{ 'YYYY-MM-DD': { answered, correct } }；兼容早期的单条 { date, answered, correct } */
function normalizeDaily(raw) {
  if (!raw || typeof raw !== 'object') return {};
  if (typeof raw.date === 'string' && typeof raw.answered === 'number') {
    return { [raw.date]: { answered: raw.answered, correct: raw.correct ?? 0 } };
  }
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
    if (!v || typeof v !== 'object') continue;
    out[k] = { answered: Number(v.answered) || 0, correct: Number(v.correct) || 0 };
  }
  return out;
}

function safeParse(raw) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      history: Array.isArray(parsed.history) ? parsed.history : [],
      wrong: parsed.wrong && typeof parsed.wrong === 'object' ? parsed.wrong : {},
      wb: parsed.wb && typeof parsed.wb === 'object' ? parsed.wb : {},
      daily: normalizeDaily(parsed.daily),
      settings: {
        autoNext: !!(parsed.settings && parsed.settings.autoNext),
        showWb: !!(parsed.settings && parsed.settings.showWb),
      },
      fav: parsed.fav && typeof parsed.fav === 'object' ? parsed.fav : {},
      folders: normalizeFolders(parsed.folders),
    };
  } catch {
    return null;
  }
}

export function getState() {
  try {
    return safeParse(localStorage.getItem(KEY)) ?? emptyState();
  } catch {
    return emptyState();
  }
}

/** 本地记录有改动时广播一下，让云同步那边排一次上传。 */
function notifyChanged() {
  try {
    window.dispatchEvent(new CustomEvent('mks:changed'));
  } catch {
    /* 不支持就算了 */
  }
}

function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* 存不了就算了，不影响做题 */
  }
  scheduleBackup();
  notifyChanged();
}

/** 记录一次完整练习（错题本在答题时就即时记了，这里只写历史成绩）。 */
/** 删掉某条历史（按 at 时间戳），用于「接着做」替换原来那条没做完的记录 */
export function dropHistory(at) {
  const state = getState();
  const before = state.history.length;
  state.history = state.history.filter((h) => h.at !== at);
  if (state.history.length !== before) save(state);
  return state.history.length !== before;
}
export function recordResult({ total, correct, durationMs, mode, answered, partial = false, items, ids, answers, setup }) {
  const state = getState();
  const now = Date.now();

  state.history.unshift({
    at: now,
    total,
    correct,
    durationMs,
    mode,
    answered: answered ?? total,
    partial,
    // 这一轮怎么选出来的题：科目、题型范围、题量、是否打乱
    setup: setup
      ? {
          subjects: Array.isArray(setup.subjects) ? setup.subjects.slice(0, 50) : [],
          pool: setup.pool ?? 'all',
          wbBand: setup.wbBand ?? 'all',
          limit: typeof setup.limit === 'number' && Number.isFinite(setup.limit) ? setup.limit : null,
          // 题号区间：只在选单个科目时才有值
          from: typeof setup.from === 'number' && Number.isFinite(setup.from) ? setup.from : null,
          to: typeof setup.to === 'number' && Number.isFinite(setup.to) ? setup.to : null,
          shuffleQuestions: !!setup.shuffleQuestions,
          shuffleOptions: !!setup.shuffleOptions,
        }
      : null,
    // 逐题明细：答了哪几题、选了什么、对错；旧记录没有这一段
    items: Array.isArray(items) ? items.slice(0, 600) : [],
    // 这一轮的题单与作答，用于「接着做」
    ids: Array.isArray(ids) ? ids.slice(0, 600) : [],
    answers: Array.isArray(answers) ? answers.slice(0, 600) : [],
  });
  state.history = state.history.slice(0, MAX_HISTORY);
  save(state);
  return state;
}

/**
 * 答完一题就更新错题本：答错记一条（重犯次数 +1），答对就划掉。
 * 这样不用等整轮结束，中途退出也不会漏。
 */
export function markAnswer(itemId, correct) {
  if (!itemId) return getState();
  const state = getState();
  if (correct) {
    // 做对了：移出错题本；如果它曾经进过错题本，给「对」记一笔
    if (state.wrong[itemId]) delete state.wrong[itemId];
    const stat = state.wb[itemId];
    if (stat) stat.out = (stat.out ?? 0) + 1;
  } else {
    const prev = state.wrong[itemId];
    state.wrong[itemId] = { at: Date.now(), times: (prev?.times ?? 0) + 1 };
    // 「错」的次数也跟着累计，没进过错题本的题不会凭空出现条目
    const stat = state.wb[itemId] ?? { in: 0, out: 0 };
    stat.in = (stat.in ?? 0) + 1;
    state.wb[itemId] = stat;
  }
  save(state);
  return state;
}

/** 某题的进出错题本次数：{ in, out }；没进过就返回 null */
export function wrongStat(itemId, state = getState()) {
  const stat = state.wb?.[itemId];
  if (!stat) return null;
  return { in: stat.in ?? 0, out: stat.out ?? 0 };
}

/** 全部统计表，供筛选与展示 */
export function wrongStatMap(state = getState()) {
  return state.wb ?? {};
}

/** 某题答对后，从错题本里移除。 */
export function clearWrong(ids = []) {
  const state = getState();
  let changed = false;
  for (const id of ids) {
    if (id in state.wrong) {
      delete state.wrong[id];
      changed = true;
    }
  }
  if (changed) save(state);
  return state;
}

/** 错题本里的题目 id（字符串，像 s12 / zm3 / ts7 这种）。 */
export function wrongIds(state = getState()) {
  return Object.keys(state.wrong);
}

/* ---------------- 收藏本 / 收藏夹（两套独立） ---------------- */

/** 这道题在不在收藏本里 */
export function isFav(itemId, state = getState()) {
  return !!(itemId && state.fav && state.fav[itemId]);
}

/** 收藏 / 取消收藏，返回操作后的状态 */
export function toggleFav(itemId) {
  if (!itemId) return false;
  const state = getState();
  if (!state.fav) state.fav = {};
  if (state.fav[itemId]) delete state.fav[itemId];
  else state.fav[itemId] = Date.now();
  save(state);
  return !!state.fav[itemId];
}

/** 收藏本里的题目 id 集合 */
export function favIds(state = getState()) {
  return new Set(Object.keys(state.fav ?? {}));
}

/** 收藏夹列表，新建立的排前面 */
export function listFolders(state = getState()) {
  return [...(state.folders ?? [])].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
}

export function createFolder(name) {
  const state = getState();
  const folder = {
    id: String(Date.now()),
    name: String(name ?? '').trim().slice(0, 20) || '未命名',
    at: Date.now(),
    items: [],
  };
  state.folders = [...(state.folders ?? []), folder];
  save(state);
  return folder;
}

export function renameFolder(folderId, name) {
  const state = getState();
  const folder = (state.folders ?? []).find((f) => f.id === folderId);
  if (!folder) return null;
  folder.name = String(name ?? '').trim().slice(0, 20) || folder.name;
  save(state);
  return folder;
}

/** 删夹子：只删这个分组，夹子里的题和收藏本都不受影响 */
export function deleteFolder(folderId) {
  const state = getState();
  const before = (state.folders ?? []).length;
  state.folders = (state.folders ?? []).filter((f) => f.id !== folderId);
  const changed = state.folders.length !== before;
  if (changed) save(state);
  return changed;
}

/** 把题加进 / 移出某个夹子；进夹子不会自动进收藏本 */
export function toggleInFolder(folderId, itemId) {
  if (!itemId) return false;
  const state = getState();
  const folder = (state.folders ?? []).find((f) => f.id === folderId);
  if (!folder) return false;
  const i = folder.items.indexOf(itemId);
  if (i >= 0) folder.items.splice(i, 1);
  else folder.items.push(itemId);
  save(state);
  return i < 0;
}

/** 某个夹子里的题目 id 集合 */
export function folderIds(folderId, state = getState()) {
  const folder = (state.folders ?? []).find((f) => f.id === folderId);
  return new Set(folder?.items ?? []);
}

/**
 * 把错题本里的记录对到当前题库上。
 * 兼容早期版本用「纯数字题号」存的旧记录：对不上 id 时按题号再匹配一次。
 */
export function resolveWrongIds(questions, state = getState()) {
  const byId = new Set(questions.map((q) => q.id));
  const out = new Set();
  for (const key of Object.keys(state.wrong)) {
    if (byId.has(key)) {
      out.add(key);
      continue;
    }
    const no = Number(key);
    if (!Number.isFinite(no)) continue;
    for (const q of questions) if (q.no === no) out.add(q.id);
  }
  return out;
}

export function bestScore(state = getState()) {
  // 中途退出记的那条不算「历史最好」，否则做两题全对就顶成 100%
  return state.history.reduce((best, h) => {
    if (h.partial) return best;
    const ratio = h.total > 0 ? h.correct / h.total : 0;
    return ratio > best ? ratio : best;
  }, 0);
}

export function resetAll() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* noop */
  }
}

/** 每答一题 +1（中途退出也算，不依赖整轮结束）。 */
export function bumpAnswer(correct) {
  const state = getState();
  const key = todayKey();
  const base = state.daily[key] ?? { answered: 0, correct: 0 };
  const bucket = { answered: base.answered + 1, correct: base.correct + (correct ? 1 : 0) };
  state.daily[key] = bucket;
  save(state);
  return { date: key, ...bucket };
}

/** 今天的答题数；跨天后自动归零。 */
export function todayStats(state = getState()) {
  const key = todayKey();
  const bucket = state.daily?.[key] ?? { answered: 0, correct: 0 };
  return { date: key, ...bucket };
}

/** 按日期倒序的每日记录（只保留做过的天）。 */
export function dailyList(state = getState()) {
  return Object.entries(state.daily ?? {})
    .map(([date, v]) => ({ date, answered: v.answered ?? 0, correct: v.correct ?? 0 }))
    .filter((d) => d.answered > 0)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** 单选题答对后是否自动跳下一题。 */
export function getAutoNext() {
  return getState().settings.autoNext;
}

export function setAutoNext(value) {
  const state = getState();
  state.settings.autoNext = !!value;
  save(state);
  return state.settings.autoNext;
}

/* ---------------- 大纲笔记：单独一个 key，不和答题记录混在一起 ---------------- */

const NOTES_KEY = 'mks-notes:v1';

function readNotes() {
  try {
    const raw = localStorage.getItem(NOTES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeNotes(map) {
  try {
    localStorage.setItem(NOTES_KEY, JSON.stringify(map));
  } catch {
    /* noop */
  }
  scheduleBackup();
  notifyChanged();
}

/** 读一条笔记；没有就返回空串。 */
export function getNote(id) {
  const value = readNotes()[id];
  return typeof value === 'string' ? value : '';
}

/** 写一条笔记；传空串等于删掉。返回保存后的内容。 */
export function setNote(id, text) {
  const map = readNotes();
  const value = String(text ?? '').trim();
  if (value) map[id] = value;
  else delete map[id];
  writeNotes(map);
  return value;
}

/** 整张笔记表（id → 文本），大纲页一次读完用来标点。 */
export function noteMap() {
  return readNotes();
}

/* ---------------- 显示偏好（字号 / 字体） ---------------- */

const UI_KEY = 'mks-ui:v1';

export const UI_DEFAULT = { scale: 1, font: 'system' };

export function getUi() {
  try {
    const raw = localStorage.getItem(UI_KEY);
    if (!raw) return { ...UI_DEFAULT };
    const parsed = JSON.parse(raw);
    return {
      scale: typeof parsed?.scale === 'number' ? parsed.scale : UI_DEFAULT.scale,
      font: typeof parsed?.font === 'string' ? parsed.font : UI_DEFAULT.font,
    };
  } catch {
    return { ...UI_DEFAULT };
  }
}

export function setUi(patch) {
  const next = { ...getUi(), ...patch };
  try {
    localStorage.setItem(UI_KEY, JSON.stringify(next));
  } catch {
    /* 存不了就算了，本次照常生效 */
  }
  scheduleBackup();
  notifyChanged();
  return next;
}

/** 答题页是否显示「错 N · 对 M」标记（默认关：标记本身会透露这题以前错过） */
export function getShowWb() {
  return !!getState().settings.showWb;
}

export function setShowWb(value) {
  const state = getState();
  state.settings.showWb = !!value;
  save(state);
  return state.settings.showWb;
}

/* ---------------- 记录导出 / 导入 / 自动备份 ---------------- */

export const SNAPSHOT_APP = 'mks-quiz';
export const SNAPSHOT_VERSION = 1;

/** 打包一份完整快照：答题记录 + 笔记 + 显示设置。 */
export function exportSnapshot() {
  return {
    app: SNAPSHOT_APP,
    version: SNAPSHOT_VERSION,
    exportedAt: new Date().toISOString(),
    quiz: getState(),
    notes: readNotes(),
    ui: getUi(),
  };
}

/** 解析导入文件：既接受完整快照，也接受只有答题记录的老格式。 */
export function parseSnapshot(raw) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!data || typeof data !== 'object') throw new Error('文件内容不是合法的 JSON 对象');
  const quizSrc = data.quiz && typeof data.quiz === 'object' ? data.quiz : data;
  const hasQuiz =
    quizSrc &&
    typeof quizSrc === 'object' &&
    ('history' in quizSrc || 'wrong' in quizSrc || 'wb' in quizSrc || 'daily' in quizSrc);
  if (!hasQuiz) throw new Error('文件里没有可识别的答题记录');
  return {
    quiz: safeParse(JSON.stringify(quizSrc)) ?? emptyState(),
    notes: data.notes && typeof data.notes === 'object' ? data.notes : {},
    ui: data.ui && typeof data.ui === 'object' ? data.ui : {},
  };
}

/** 合并两份答题记录：历史按时间戳去重，错题本取并集，每日答题数相加。 */
function mergeState(local, incoming) {
  const seen = new Set();
  const history = [];
  for (const h of [...(incoming.history ?? []), ...(local.history ?? [])]) {
    if (!h || typeof h.at !== 'number' || seen.has(h.at)) continue;
    seen.add(h.at);
    history.push(h);
  }
  history.sort((a, b) => b.at - a.at);

  const wrong = { ...(incoming.wrong ?? {}) };
  for (const [id, v] of Object.entries(local.wrong ?? {})) {
    const prev = wrong[id];
    if (!prev) {
      wrong[id] = v;
      continue;
    }
    const at = prev.at && v.at ? Math.min(prev.at, v.at) : prev.at ?? v.at ?? 0;
    wrong[id] = { at, times: Math.max(prev.times ?? 0, v.times ?? 0) };
  }

  // wb / daily 是「累计计数」，两份快照里常常是同一份数据的副本（云同步来回推），
  // 相加会翻倍；取两边较大的值，既能接住另一台设备新刷的，又不会把同一份重复累加。
  const wb = {};
  for (const map of [incoming.wb ?? {}, local.wb ?? {}]) {
    for (const [id, v] of Object.entries(map)) {
      const cur = wb[id] ?? { in: 0, out: 0 };
      wb[id] = {
        in: Math.max(cur.in ?? 0, v.in ?? 0),
        out: Math.max(cur.out ?? 0, v.out ?? 0),
      };
    }
  }

  const daily = {};
  for (const map of [incoming.daily ?? {}, local.daily ?? {}]) {
    for (const [date, v] of Object.entries(map)) {
      const cur = daily[date] ?? { answered: 0, correct: 0 };
      daily[date] = {
        answered: Math.max(cur.answered ?? 0, v.answered ?? 0),
        correct: Math.max(cur.correct ?? 0, v.correct ?? 0),
      };
    }
  }

  const localEmpty = !(local.history ?? []).length && !Object.keys(local.wrong ?? {}).length;
  const settings = localEmpty
    ? { ...(incoming.settings ?? {}) }
    : { ...(incoming.settings ?? {}), ...(local.settings ?? {}) };

  // 收藏本是「有没有」，取并集就够；收藏夹按 id 合并、items 取并集，同名不同 id 各留各的。
  const fav = { ...(incoming.fav ?? {}), ...(local.fav ?? {}) };
  const folderMap = new Map();
  for (const f of [...(incoming.folders ?? []), ...(local.folders ?? [])]) {
    const prev = folderMap.get(f.id);
    if (!prev) {
      folderMap.set(f.id, { ...f, items: [...(f.items ?? [])] });
      continue;
    }
    const items = [...new Set([...(prev.items ?? []), ...(f.items ?? [])])];
    folderMap.set(f.id, { ...prev, items });
  }
  const folders = [...folderMap.values()];

  return { history: history.slice(0, MAX_HISTORY), wrong, wb, daily, settings, fav, folders };
}

/**
 * 把一份快照装回本机。
 * mode='merge'（默认）：和历史合并，不丢本机已有的记录；
 * mode='replace'：直接用文件里的记录覆盖本机。
 */
export function importSnapshot(raw, { mode = 'merge' } = {}) {
  const snapshot = parseSnapshot(raw);
  const local = getState();
  const localEmpty =
    !(local.history ?? []).length &&
    !Object.keys(local.wrong ?? {}).length &&
    !Object.keys(local.wb ?? {}).length;

  const quiz = mode === 'replace' || localEmpty ? snapshot.quiz : mergeState(local, snapshot.quiz);
  quiz.history = (quiz.history ?? []).slice(0, MAX_HISTORY);
  save(quiz);

  // 笔记：本机已有的保留，缺的从文件补进来
  writeNotes({ ...snapshot.notes, ...readNotes() });

  // 显示设置：本机还是白纸时，用文件里的
  if (localEmpty && Object.keys(snapshot.ui ?? {}).length) setUi(snapshot.ui);

  return {
    mode: mode === 'replace' || localEmpty ? 'replace' : 'merge',
    history: (snapshot.quiz.history ?? []).length,
    wrong: Object.keys(snapshot.quiz.wrong ?? {}).length,
    daily: Object.keys(snapshot.quiz.daily ?? {}).length,
    notes: Object.keys(snapshot.notes ?? {}).length,
  };
}

let backupTimer = null;
let backupInFlight = false;

/** 记录变了就排队备份；2.5 秒内的连续改动只发一次。 */
function scheduleBackup() {
  if (backupTimer) return;
  backupTimer = setTimeout(() => {
    backupTimer = null;
    void postBackup();
  }, 2500);
}

async function postBackup() {
  if (backupInFlight) return;
  backupInFlight = true;
  try {
    await fetch('/api/backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(exportSnapshot()),
    });
  } catch {
    /* 单文件版没有服务器，静默跳过 */
  } finally {
    backupInFlight = false;
  }
}
