/** 首页：先选做题还是背题。 */

import { bestScore, todayStats, exportSnapshot, importSnapshot, parseSnapshot } from '../storage.js';
import { getSyncConfig, setSyncConfig, syncNow } from '../sync.js';
import { el, formatTime } from './dom.js';

export function renderHome({ meta, state, onPractice, onStudy, onOutline, onExam, onOpenRecord, onOpenPaper, onOpenDaily, onImported }) {
  const best = Math.round(bestScore(state) * 100);
  const groups = (meta.groups ?? []).filter((g) => g.count > 0).map((g) => g.title).join(' · ');
  const syncHost = el('div', { class: 'sync-host' });

  const papers = [...(state.papers ?? [])].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  const papersList =
    papers.length === 0
      ? el('div', { class: 'muted small', style: { padding: '10px 2px' } }, '还没有试卷，去考试模式组一张。')
      : el(
          'div',
          { class: 'history' },
          papers.map((paper) => {
            const attempts = paper.attempts ?? [];
            const last = [...attempts].sort((a, b) => (a.at ?? 0) - (b.at ?? 0)).slice(-1)[0];
            return el(
              'button',
              {
                class: 'history-item paper-item',
                type: 'button',
                onClick: () => onOpenPaper?.(paper),
                title: '查看这张卷子的历次成绩，可以再做',
              },
              el('i', { class: 'dot mid' }),
              el('span', {}, `${paper.name ?? '考试卷'} · 做了 ${attempts.length} 次`),
              el('time', {}, last ? `${formatTime(last.at)} · ${last.score ?? 0} 分` : '未考'),
              el('span', { class: 'history-go' }, '›'),
            );
          }),
        );

  const historyList =
    state.history.length === 0
      ? el('div', { class: 'muted small', style: { padding: '10px 2px' } }, '还没有记录，做完一轮就会出现在这里。')
      : el(
          'div',
          { class: 'history' },
          state.history.slice(0, 6).map((h) => {
            const done = h.partial ? (h.answered ?? 0) : h.total;
            const ratio = done > 0 ? h.correct / done : 0;
            const level = ratio >= 0.85 ? 'ok' : ratio >= 0.6 ? 'mid' : 'bad';
            return el(
              'button',
              {
                class: 'history-item',
                type: 'button',
                onClick: () => onOpenRecord?.(h),
                title: '查看这一轮的逐题明细',
              },
              el('i', { class: `dot ${level}` }),
              el(
                'span',
                {},
                h.partial
                  ? `做对 ${h.correct} / ${done} 题·未做完（共 ${h.total} 题）`
                  : `${h.correct} / ${h.total} 题·正确率 ${Math.round(ratio * 100)}%`,
              ),
              el('time', {}, formatTime(h.at)),
              el('span', { class: 'history-go' }, '›'),
            );
          }),
        );

  const today = todayStats(state);
  const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const now = new Date();
  const todayText = `${now.getMonth() + 1} 月 ${now.getDate()} 日 · ${WEEK[now.getDay()]}`;
  const todayRate = today.answered > 0 ? Math.round((today.correct / today.answered) * 100) : null;

  const todayLine = el(
    'button',
    { class: 'today', type: 'button', title: '看往天的做题记录', onClick: () => onOpenDaily?.() },
    el('span', { class: 'today-date' }, todayText),
    el(
      'span',
      { class: 'today-stats' },
      el('span', {}, '今天做了 ', el('b', {}, String(today.answered)), ' 题'),
      el('span', { class: 'today-sep' }, '·'),
      el('span', {}, '正确率 ', el('b', {}, todayRate === null ? '—' : `${todayRate}%`)),
    ),
    el('span', { class: 'today-go' }, '›'),
  );

  function modeCard({ badge, title, desc, action, primary, go }) {
    return el(
      'button',
      { class: `mode-card${primary ? ' primary' : ''}`, type: 'button', onClick: action },
      el('span', { class: 'mode-badge' }, badge),
      el('b', { class: 'mode-title' }, title),
      el('span', { class: 'mode-desc' }, desc),
      el('span', { class: 'mode-go' }, go ?? (primary ? '进入做题 →' : '进去看看 →')),
    );
  }

  return el(
    'div',
    {},
    el(
      'header',
      { class: 'hero' },
      el('h1', {}, meta.title),
      el('p', { class: 'sub' }, `${groups} · 共 ${meta.count} 题 · 来源：${meta.source}`),
    ),

    el(
      'section',
      { class: 'stats' },
      el('div', { class: 'stat' }, el('b', {}, String(meta.count)), el('span', {}, '总题数')),
      el('div', { class: 'stat' }, el('b', {}, String(meta.single)), el('span', {}, '单选题')),
      el('div', { class: 'stat' }, el('b', {}, String(meta.multiple)), el('span', {}, '多选题')),
      el('div', { class: 'stat' }, el('b', {}, best ? `${best}%` : '—'), el('span', {}, '历史最好')),
    ),

    todayLine,

    el(
      'section',
      { class: 'modes' },
      modeCard({
        badge: '做题',
        title: '做题模式',
        desc: '选大类、挑科目、定题量，做完按比例出分，错题自动进本子。',
        action: () => onPractice?.(),
        primary: true,
      }),
      modeCard({
        badge: '背题',
        title: '背题模式',
        desc: '一题一卡，正确答案标绿、下面附解析，纯看不用作答。',
        action: () => onStudy?.(),
        primary: false,
      }),
      modeCard({
        badge: '大纲',
        title: '大纲模式',
        desc: '思维导图 + 逐章知识点，按考试范围整理，不限于题库里的题。',
        action: () => onOutline?.(),
        primary: false,
      }),
      modeCard({
        badge: '考试',
        title: '考试模式',
        desc: '自由勾选大类和科目、给大类分占比；100 题 100 分 120 分钟，交卷后出答案，卷子永久存。',
        action: () => onExam?.(),
        primary: false,
        go: '去组卷 →',
      }),
    ),

    el('div', { class: 'section-title' }, '试卷记录'),
    el('section', { class: 'card panel' }, papersList),

    el('div', { class: 'section-title' }, '最近记录'),
    el('section', { class: 'card panel' }, historyList),

    el(
      'div',
      { class: 'record-actions' },
      el('button', { class: 'btn btn-ghost', type: 'button', onClick: downloadSnapshot }, '导出记录'),
      el('button', { class: 'btn btn-ghost', type: 'button', onClick: () => pickImport(onImported) }, '导入记录'),
      el('button', { class: 'btn btn-ghost', type: 'button', onClick: () => recoverFromBackup(onImported) }, '从备份恢复'),
      el('button', { class: 'btn btn-ghost', type: 'button', onClick: () => toggleSyncPanel(syncHost, onImported) }, '云同步'),
      el('span', { class: 'muted small' }, '记录存在本机浏览器；要用手机共用同一份记录，就点「云同步」'),
    ),
    syncHost,
  );
}

/** 云同步设置面板：点「云同步」时展开/收起。 */
function toggleSyncPanel(host, onDone) {
  if (host.firstChild) {
    host.replaceChildren();
    return;
  }
  host.append(buildSyncPanel(onDone));
}

function buildSyncPanel(onDone) {
  const cfg = getSyncConfig();

  const tokenInput = el('input', {
    class: 'sync-input',
    type: 'password',
    placeholder: 'GitHub token（勾上 gist 权限）',
    value: cfg.token,
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const gistInput = el('input', {
    class: 'sync-input',
    type: 'text',
    placeholder: 'Gist ID（留空会自动建一个私有的）',
    value: cfg.gistId,
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const autoBox = el('input', { class: 'sync-auto', type: 'checkbox', checked: cfg.auto });
  const status = el(
    'div',
    { class: 'sync-status muted small' },
    cfg.lastAt ? `上次同步：${formatTime(cfg.lastAt)}` : '还没同步过。填完 token 点「立即同步」就行。',
  );

  const readForm = () => ({
    token: tokenInput.value.trim(),
    gistId: gistInput.value.trim(),
    auto: !!autoBox.checked,
  });

  const saveBtn = el(
    'button',
    {
      class: 'btn btn-ghost',
      type: 'button',
      onClick: () => {
        setSyncConfig(readForm());
        status.textContent = '设置已保存，下次打开页面自动生效。';
      },
    },
    '保存设置',
  );

  const syncBtn = el(
    'button',
    {
      class: 'btn',
      type: 'button',
      onClick: async () => {
        const next = readForm();
        if (!next.token) {
          status.textContent = '先填 token。';
          return;
        }
        setSyncConfig(next);
        syncBtn.disabled = true;
        status.textContent = '同步中…';
        try {
          const result = await syncNow();
          gistInput.value = result.gistId;
          status.textContent =
            result.mode === 'created' || result.mode === 'recreated'
              ? '云端记录已建好，本机记录已经传上去了。'
              : `同步完成：本机 ${result.history} 条成绩、${result.wrong} 道错题。`;
          onDone?.();
        } catch (error) {
          status.textContent = `同步失败：${error.message}`;
        } finally {
          syncBtn.disabled = false;
        }
      },
    },
    '立即同步',
  );

  return el(
    'section',
    { class: 'card sync-panel' },
    el('div', { class: 'section-title' }, '云同步'),
    el(
      'p',
      { class: 'muted small sync-hint' },
      '手机和电脑打开同一个网址、填同一个 token，记录就会合并成一份。token 只存在你自己的浏览器里。',
    ),
    el('label', { class: 'sync-row' }, el('span', { class: 'sync-key' }, 'Token'), tokenInput),
    el('label', { class: 'sync-row' }, el('span', { class: 'sync-key' }, 'Gist'), gistInput),
    el(
      'label',
      { class: 'sync-row sync-row-inline' },
      el('span', { class: 'sync-key' }, '自动'),
      autoBox,
      el('span', { class: 'muted small' }, '每次做完自动上传，不用手动点'),
    ),
    el('div', { class: 'sync-actions' }, saveBtn, syncBtn),
    status,
  );
}

/** 导出文件名里的时间戳：20261127-1325 */
function stamp() {
  const d = new Date();
  const p = (v) => String(v).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function downloadSnapshot() {
  const blob = new Blob([JSON.stringify(exportSnapshot(), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `刷题记录-${stamp()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function pickImport(onImported) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const snapshot = parseSnapshot(String(reader.result));
        const ok = window.confirm(
          `文件里有 ${snapshot.quiz.history.length} 条成绩记录、${Object.keys(snapshot.quiz.wrong).length} 道错题。\n合并到本机现有记录里？`,
        );
        if (!ok) return;
        const result = importSnapshot(snapshot);
        window.alert(
          `导入完成（${result.mode === 'replace' ? '替换' : '合并'}）：${result.history} 条成绩、${result.wrong} 道错题。`,
        );
        onImported?.();
      } catch (error) {
        window.alert(`导入失败：${error.message}`);
      }
    };
    reader.readAsText(file);
  });
  input.click();
}

/** 一键从服务器备份恢复：不用选文件，直接把 backup/records-latest.json 合并回来。 */
async function recoverFromBackup(onImported) {
  try {
    const res = await fetch('/api/backup', { cache: 'no-store' });
    if (!res.ok) {
      window.alert('还没有可用的服务器备份（备份目录是空的）。');
      return;
    }
    const snapshot = parseSnapshot(await res.text());
    const ok = window.confirm(
      `服务器备份里有 ${snapshot.quiz.history.length} 条成绩记录、${Object.keys(snapshot.quiz.wrong).length} 道错题。\n合并到本机现有记录里？`,
    );
    if (!ok) return;
    const result = importSnapshot(snapshot);
    window.alert(
      `已从备份恢复（${result.mode === 'replace' ? '替换' : '合并'}）：${result.history} 条成绩、${result.wrong} 道错题。`,
    );
    onImported?.();
  } catch (error) {
    window.alert(`恢复失败：${error.message}`);
  }
}
