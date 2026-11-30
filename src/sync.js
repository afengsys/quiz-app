/**
 * 云同步：把整份记录快照存进用户自己的 GitHub 私有 Gist。
 *
 * 不依赖任何后端——浏览器直接调 GitHub API，只要求用户填一个带 gist 权限的 token。
 * 同步策略：先拉云端、按时间合并进本机，再把合并后的快照推回云端。
 * 这样两端各自刷的题不会互相覆盖。
 */

import { exportSnapshot, importSnapshot, parseSnapshot } from './storage.js';

const CONFIG_KEY = 'mks-sync:v1';
const API = 'https://api.github.com';
const FILE = 'mks-quiz-records.json';

export function getSyncConfig() {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return {
      token: typeof parsed?.token === 'string' ? parsed.token : '',
      gistId: typeof parsed?.gistId === 'string' ? parsed.gistId : '',
      auto: !!parsed?.auto,
      lastAt: typeof parsed?.lastAt === 'number' ? parsed.lastAt : 0,
    };
  } catch {
    return { token: '', gistId: '', auto: false, lastAt: 0 };
  }
}

export function setSyncConfig(patch) {
  const next = { ...getSyncConfig(), ...patch };
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
  } catch {
    /* 存不了就算了，本次照常生效 */
  }
  return next;
}

export function syncReady() {
  const cfg = getSyncConfig();
  return !!cfg.token;
}

async function ghFetch(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  if (!res.ok) {
    let detail = '';
    try {
      const data = await res.json();
      detail = data?.message ? `：${data.message}` : '';
    } catch {
      /* 忽略解析失败 */
    }
    throw new Error(`GitHub 返回 ${res.status}${detail}`);
  }
  return res.json();
}

async function createGist(token, snapshot) {
  const data = await ghFetch('/gists', {
    token,
    method: 'POST',
    body: {
      description: '刷题站记录（自动同步）',
      public: false,
      files: { [FILE]: { content: JSON.stringify(snapshot) } },
    },
  });
  return data.id;
}

async function readGist(token, gistId) {
  const data = await ghFetch(`/gists/${encodeURIComponent(gistId)}`, { token });
  const raw = data?.files?.[FILE]?.content;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  return raw;
}

async function writeGist(token, gistId, snapshot) {
  await ghFetch(`/gists/${encodeURIComponent(gistId)}`, {
    token,
    method: 'PATCH',
    body: { files: { [FILE]: { content: JSON.stringify(snapshot) } } },
  });
}

/**
 * 跑一次完整同步：拉 → 合并 → 推。
 * 第一次没有 gistId 时会自动建一个私有 gist。
 * 返回 { mode, history, wrong, gistId, created }
 */
export async function syncNow() {
  let { token, gistId } = getSyncConfig();
  if (!token) throw new Error('还没填 token');

  const local = exportSnapshot();
  let created = false;

  if (!gistId) {
    gistId = await createGist(token, local);
    created = true;
    setSyncConfig({ gistId, lastAt: Date.now() });
    return {
      mode: 'created',
      history: local.quiz?.history?.length ?? 0,
      wrong: Object.keys(local.quiz?.wrong ?? {}).length,
      gistId,
      created,
    };
  }

  let cloud = null;
  try {
    cloud = await readGist(token, gistId);
  } catch (error) {
    // gist 被删了：重建一个，别让同步卡死
    if (/404/.test(error.message)) {
      gistId = await createGist(token, local);
      setSyncConfig({ gistId });
      return { mode: 'recreated', history: 0, wrong: 0, gistId, created: true };
    }
    throw error;
  }

  let pushed;
  if (!cloud) {
    pushed = local;
  } else {
    const snapshot = parseSnapshot(cloud);
    const result = importSnapshot(snapshot, { mode: 'merge' });
    pushed = exportSnapshot();
    setSyncConfig({ lastAt: Date.now() });
    return {
      mode: String(result.mode),
      history: result.history,
      wrong: result.wrong,
      gistId,
      created,
    };
  }

  await writeGist(token, gistId, pushed);
  setSyncConfig({ lastAt: Date.now() });
  return {
    mode: 'uploaded',
    history: pushed.quiz?.history?.length ?? 0,
    wrong: Object.keys(pushed.quiz?.wrong ?? {}).length,
    gistId,
    created,
  };
}

/** 只把本机最新记录推上去，不拉取（答题结束后自动用）。 */
export async function pushOnly() {
  const { token, gistId } = getSyncConfig();
  if (!token || !gistId) return null;
  await writeGist(token, gistId, exportSnapshot());
  setSyncConfig({ lastAt: Date.now() });
  return true;
}

let timer = null;

/** 记录变了以后，隔一会儿推一次（避免每题都发请求）。 */
export function schedulePush(delay = 8000) {
  const cfg = getSyncConfig();
  if (!cfg.auto || !cfg.token || !cfg.gistId) return;
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    void pushOnly().catch(() => {
      /* 自动同步失败不打扰 */
    });
  }, delay);
}

/* 记录一有改动（答题、错题本、笔记）就排一次上传。用事件解耦，避免 storage 反过来依赖 sync。 */
if (typeof window !== 'undefined') {
  window.addEventListener('mks:changed', () => schedulePush());
}
