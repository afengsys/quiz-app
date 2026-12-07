/** 历史记录详情：把某一轮做过的题按顺序摊开，能看到选项和解析。 */

import { el, formatDuration, formatTime } from './dom.js';

const POOL_LABEL = { all: '全部题型', single: '只做单选', multiple: '只做多选', wrong: '错题本', fav: '收藏本' };
const BAND_LABEL = { '1-3': '1–3 次', '3-5': '3–5 次', '5-10': '5–10 次', '10+': '10 次以上' };

/** 这一轮是怎么选出来的题：科目、题型范围、题号区间、题量、是否打乱 */
function setupBlock(entry, subjectLabel) {
  const setup = entry.setup;
  if (!setup) {
    return el('p', { class: 'record-setup legacy' }, '这条是旧记录，没保存选题参数。下一轮开始就有了。');
  }
  const names = (setup.subjects ?? []).map(subjectLabel ?? ((id) => id)).filter(Boolean);
  const poolText = POOL_LABEL[setup.pool] ?? '全部题型';
  const bandText =
    setup.pool === 'wrong' && setup.wbBand && setup.wbBand !== 'all'
      ? `（${BAND_LABEL[setup.wbBand] ?? setup.wbBand}）`
      : '';
  const rangeText =
    typeof setup.from === 'number' && typeof setup.to === 'number'
      ? `（第 ${setup.from}–${setup.to} 题）`
      : '';
  return el(
    'div',
    { class: 'record-setup' },
    el(
      'div',
      { class: 'record-setup-line' },
      el('span', { class: 'record-setup-key' }, '科目'),
      el('span', { class: 'record-setup-val' }, names.length ? names.join(' · ') : '—'),
    ),
    el(
      'div',
      { class: 'record-setup-line' },
      el('span', { class: 'record-setup-key' }, '选题'),
      el(
        'span',
        { class: 'record-setup-val' },
        `${poolText}${bandText}${rangeText} · ${setup.limit ?? entry.total} 题 · `,
        el('b', { class: setup.shuffleQuestions ? 'on' : 'off' }, setup.shuffleQuestions ? '顺序随机' : '顺序固定'),
        ' · ',
        el('b', { class: setup.shuffleOptions ? 'on' : 'off' }, setup.shuffleOptions ? '选项打乱' : '选项固定'),
      ),
    ),
  );
}

export function renderRecord({ entry, questions, subjectLabel, onBack, onResume }) {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const items = Array.isArray(entry.items) ? entry.items : [];
  const done = entry.partial ? (entry.answered ?? 0) : entry.total;
  const ratio = done > 0 ? Math.round((entry.correct / done) * 100) : 0;

  const head = el(
    'header',
    { class: 'record-head' },
    el(
      'div',
      {},
      el('h2', {}, entry.partial ? '这一轮没做完' : `正确率 ${ratio}%`),
      el(
        'p',
        { class: 'sub' },
        `${formatTime(entry.at)} · 做对 ${entry.correct} / ${done} 题` +
          `${entry.partial ? `（共 ${entry.total} 题）` : ''} · 用时 ${formatDuration(entry.durationMs)}`,
      ),
    ),
    el(
      'div',
      { class: 'record-actions' },
      entry.partial && Array.isArray(entry.ids) && entry.ids.length
        ? el(
            'button',
            {
              class: 'btn btn-primary',
              type: 'button',
              onClick: () => onResume?.(entry),
              title: '接着把这一轮没做的题做完',
            },
            '接着做 →',
          )
        : null,
      el('button', { class: 'btn', type: 'button', onClick: onBack }, '← 返回'),
    ),
  );

  if (!items.length) {
    return el(
      'div',
      { class: 'record' },
      head,
      setupBlock(entry, subjectLabel),
      el(
        'p',
        { class: 'muted' },
        '这条记录是旧版本留下的，只存了总数，没有逐题明细。下次做完一轮就会有了。',
      ),
    );
  }

  const rows = items
    .map((item) => {
      const q = byId.get(item.itemId);
      if (!q) return null;
      const picked = (item.selected ?? []).join('') || '—';
      const answer = (item.correctIds ?? []).join('');
      return el(
        'article',
        { class: `record-item ${item.correct ? 'ok' : 'bad'}` },
        el(
          'div',
          { class: 'record-line' },
          el('span', { class: 'record-no' }, `#${q.no}`),
          el('span', { class: `tag ${q.type}` }, q.type === 'multiple' ? '多选题' : '单选题'),
          el('span', { class: `record-mark ${item.correct ? 'ok' : 'bad'}` }, item.correct ? '✓' : '✗'),
          el('span', { class: 'record-stem' }, q.stem),
        ),
        el(
          'div',
          { class: 'record-meta' },
          el('span', {}, `你选 ${picked}`),
          el('span', {}, `正确答案 ${answer}`),
        ),
        q.explain
          ? el(
              'details',
              { class: 'record-explain' },
              el('summary', {}, '看解析'),
              el('p', {}, q.explain),
            )
          : null,
      );
    })
    .filter(Boolean);

  return el(
    'div',
    { class: 'record' },
    head,
    setupBlock(entry, subjectLabel),
    el('p', { class: 'record-hint' }, `共 ${rows.length} 题，点「看解析」展开。`),
    el('div', { class: 'record-list' }, rows),
  );
}
