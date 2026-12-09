/** 背题模式：摊开来看，题目 + 正确答案 + 简易解析，不做答。 */

import { el } from './dom.js';
import { resolveWrongIds, wrongStatMap, favIds, folderIds, listFolders, isFav, toggleFav } from '../storage.js';
import { createAnswerSheet } from './answer-sheet.js';
import { buildAskText, copyText } from './quiz-view.js';

const PAGE = 20;

const BANDS = [
  { id: 'all', label: '全部次数' },
  { id: '1-3', label: '1–3 次' },
  { id: '3-5', label: '3–5 次' },
  { id: '5-10', label: '5–10 次' },
  { id: '10+', label: '10 次以上' },
];

function inBand(times, band) {
  if (band === 'all') return true;
  if (band === '1-3') return times >= 1 && times < 3;
  if (band === '3-5') return times >= 3 && times < 5;
  if (band === '5-10') return times >= 5 && times < 10;
  if (band === '10+') return times >= 10;
  return true;
}

const FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'single', label: '单选' },
  { id: 'multiple', label: '多选' },
  { id: 'wrong', label: '错题本' },
  { id: 'fav', label: '收藏本' },
];

export function renderStudy({ meta, questions, state, onBack }) {
  const wrong = resolveWrongIds(questions, state);
  const wbStats = wrongStatMap(state);

  let subject = 'all';
  let filter = 'all';
  let shown = PAGE;
  let current = 0;

  const statusEl = el('span', { class: 'tiny muted' });
  const listEl = el('div', { class: 'study-list' });
  const moreBtn = el('button', { class: 'btn btn-ghost', type: 'button' }, `再看 ${PAGE} 题`);
  const moreWrap = el('div', { class: 'study-more' }, moreBtn);
  moreBtn.addEventListener('click', () => {
    shown += PAGE;
    draw();
  });

  const backBtn = el(
    'button',
    { class: 'btn btn-ghost', type: 'button', onClick: () => onBack?.() },
    '← 返回',
  );

  function subjectTitle(id) {
    return meta.subjects.find((s) => s.id === id)?.short ?? '';
  }

  // 筛选分两层：先大类，再大类下面的科目
  const groups = meta.groups ?? [];
  let group = 'all';

  const groupBar = el('div', { class: 'segmented' });
  const subjectBar = el('div', { class: 'segmented subject-chips' });
  const subjectWrap = el('div', { class: 'study-tools' }, subjectBar);
  subjectWrap.hidden = true;

  function paintGroups() {
    const options = [{ id: 'all', label: '全部科目' }].concat(
      groups.map((g) => ({ id: g.id, label: g.count ? `${g.title} · ${g.count}` : g.title, empty: !g.count })),
    );
    groupBar.replaceChildren(
      ...options.map((option) =>
        el(
          'button',
          {
            type: 'button',
            'aria-pressed': String(option.id === group),
            title: option.empty ? '这个大类的题库还没加' : '',
            onClick: () => {
              group = option.id;
              subject = 'all';
              shown = PAGE;
              paintGroups();
              paintSubjects();
              draw();
            },
          },
          option.label,
        ),
      ),
    );
  }

  function paintSubjects() {
    const current = groups.find((g) => g.id === group);
    subjectWrap.hidden = !current || !current.subjects.length;
    if (subjectWrap.hidden) {
      subjectBar.replaceChildren();
      return;
    }
    const options = [{ id: 'all', label: '全部' }].concat(
      meta.subjects
        .filter((s) => s.group === group)
        .map((s) => ({ id: s.id, label: `${s.short} · ${s.count}` })),
    );
    subjectBar.replaceChildren(
      ...options.map((option) =>
        el(
          'button',
          {
            type: 'button',
            'aria-pressed': String(option.id === subject),
            title: option.id === 'all' ? '' : meta.subjects.find((s) => s.id === option.id)?.title ?? '',
            onClick: () => {
              subject = option.id;
              shown = PAGE;
              paintSubjects();
              draw();
            },
          },
          option.label,
        ),
      ),
    );
  }

  function pool() {
    let items = questions;
    if (group !== 'all') items = items.filter((q) => meta.subjects.find((s) => s.id === q.subject)?.group === group);
    if (subject !== 'all') items = items.filter((q) => q.subject === subject);
    if (filter === 'single') items = items.filter((q) => q.type === 'single');
    if (filter === 'multiple') items = items.filter((q) => q.type === 'multiple');
    if (filter === 'wrong') {
      items = items.filter((q) => {
        if (!wrong.has(q.id)) return false;
        const times = wbStats[q.id]?.in ?? 1;
        return inBand(times, band);
      });
    }
    if (filter === 'fav') {
      const fav = favIds(state);
      items = items.filter((q) => fav.has(q.id));
      if (favFolder) {
        const inside = folderIds(favFolder, state);
        items = items.filter((q) => inside.has(q.id));
      }
    }
    return items;
  }

  let band = 'all';
  const bandBar = el('div', { class: 'segmented' });
  const bandWrap = el('div', { class: 'study-tools' }, bandBar);
  bandWrap.hidden = true;

  // 收藏本 → 收藏夹筛选（和收藏本是两层，夹子空了就当全部）
  let favFolder = '';
  const favBar = el('div', { class: 'segmented' });
  const favWrap = el('div', { class: 'study-tools' }, favBar);
  favWrap.hidden = true;

  function paintFavBar() {
    favWrap.hidden = filter !== 'fav';
    if (favWrap.hidden) return;
    const chips = [
      el(
        'button',
        {
          type: 'button',
          'aria-pressed': String(!favFolder),
          onClick: () => {
            favFolder = '';
            shown = PAGE;
            paintFavBar();
            draw();
          },
        },
        '全部收藏',
      ),
    ];
    for (const f of listFolders(state)) {
      chips.push(
        el(
          'button',
          {
            type: 'button',
            'aria-pressed': String(favFolder === f.id),
            onClick: () => {
              favFolder = f.id;
              shown = PAGE;
              paintFavBar();
              draw();
            },
          },
          `${f.name} · ${f.items.length}`,
        ),
      );
    }
    favBar.replaceChildren(...chips);
  }

  function paintBands() {
    bandWrap.hidden = filter !== 'wrong';
    if (bandWrap.hidden) return;
    bandBar.replaceChildren(
      ...BANDS.map((b) =>
        el(
          'button',
          {
            type: 'button',
            'aria-pressed': String(b.id === band),
            onClick: () => {
              band = b.id;
              shown = PAGE;
              paintBands();
              draw();
            },
          },
          b.label,
        ),
      ),
    );
  }

  const filterBar = el('div', { class: 'segmented' });
  for (const item of FILTERS) {
    const btn = el('button', { type: 'button', 'aria-pressed': String(item.id === filter) }, item.label);
    if (item.id === 'wrong' && wrong.size === 0) btn.title = '错题本还是空的，答错的题会自动进来';
    if (item.id === 'fav' && favIds(state).size === 0) btn.title = '收藏本还是空的，点题目里的「☆ 收藏」就会进来';
    btn.addEventListener('click', () => {
      filter = item.id;
      shown = PAGE;
      for (const child of filterBar.children) child.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-pressed', 'true');
      paintBands();
      paintFavBar();
      draw();
    });
    filterBar.appendChild(btn);
  }

  function questionCard(q, index) {
    const isMulti = q.type === 'multiple';
    const stat = wbStats[q.id];
    const askBtn = el('button', { class: 'btn btn-ask', type: 'button', title: '把题复制出来，粘给阿鲸讲' }, '问阿鲸');
    askBtn.addEventListener('click', async (event) => {
      event.stopPropagation();
      const ok = await copyText(buildAskText(q, { correctLetters: q.correct.join('') }, subjectTitle(q.subject)));
      askBtn.textContent = ok ? '已复制 ✓' : '复制失败';
      askBtn.classList.toggle('ok', ok);
      setTimeout(() => {
        askBtn.textContent = '问阿鲸';
        askBtn.classList.remove('ok');
      }, 1800);
    });
    return el(
      'article',
      { class: `card study-item${index === current ? ' focus' : ''}`, dataset: { index } },
      el(
        'div',
        { class: 'q-title' },
        el('span', { class: 'idx' }, `#${q.no}`),
        el('span', { class: `tag ${q.type}` }, isMulti ? '多选题' : '单选题'),
        subject === 'all' ? el('span', { class: 'tiny muted' }, subjectTitle(q.subject)) : null,
        el(
          'button',
          {
            class: `btn btn-mini btn-fav${isFav(q.id, state) ? ' on' : ''}`,
            type: 'button',
            title: '收进 / 移出收藏本',
            onClick: (e) => {
              e.stopPropagation();
              const on = toggleFav(q.id);
              e.currentTarget.textContent = on ? '★' : '☆';
              e.currentTarget.classList.toggle('on', on);
            },
          },
          isFav(q.id, state) ? '★' : '☆',
        ),
        state?.settings?.showWb && stat
          ? el(
              'span',
              { class: 'wb-badge', title: `进错题本 ${stat.in ?? 0} 次，之后答对 ${stat.out ?? 0} 次` },
              `错 ${stat.in ?? 0} · 对 ${stat.out ?? 0}`,
            )
          : null,
      ),
      el('p', { class: 'q-stem' }, q.stem),
      el(
        'div',
        { class: 'study-options', dataset: { kind: q.type } },
        q.options.map((option) => {
          const ok = q.correct.includes(option.id);
          return el(
            'div',
            { class: `study-option${ok ? ' correct' : ''}` },
            el('span', { class: 'key' }, option.id),
            el('span', { class: 'text' }, option.text),
            ok ? el('span', { class: 'tick' }, '✓') : null,
          );
        }),
      ),
      el(
        'div',
        { class: 'study-answer' },
        el('span', { class: 'answer-label' }, '答案'),
        el('b', {}, q.correct.join('')),
      ),
      q.explain
        ? el(
            'p',
            { class: 'study-explain' },
            el('span', { class: 'explain-label' }, '解析'),
            q.explain,
          )
        : null,
      el('div', { class: 'ask-row' }, askBtn),
    );
  }

  function draw() {
    const items = pool();
    if (current >= items.length) current = 0;
    if (current >= shown) shown = Math.min(items.length, (Math.floor(current / PAGE) + 1) * PAGE);
    const slice = items.slice(0, shown);
    listEl.replaceChildren(...slice.map(questionCard));
    statusEl.textContent = `共 ${items.length} 题 · 已显示 ${slice.length} 题`;
    if (items.length === 0) {
      listEl.replaceChildren(
        el('p', { class: 'study-empty' }, filter === 'wrong'
          ? '错题本还是空的。做题模式里答错的题会自动记进来，答对会自动划掉。'
          : filter === 'fav'
            ? favFolder
              ? '这个收藏夹里还没有题。切回「全部收藏」，或者在做题时点「收藏夹」把题加进来。'
              : '收藏本还是空的。做题时点题目下面的「☆ 收藏」就会进来。'
            : '这个范围没有题目，换个科目或题型试试。'),
      );
    }
    moreWrap.style.display = items.length > 0 && slice.length < items.length ? '' : 'none';
    sheet.refresh();
  }

  function jumpTo(index) {
    const items = pool();
    if (index < 0 || index >= items.length) return;
    current = index;
    draw();
    const node = listEl.children[index];
    if (node) node.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  paintGroups();
  paintSubjects();
  paintBands();
  paintFavBar();

  const sheet = createAnswerSheet({
    getTotal: () => pool().length,
    stateOf: () => 'todo',
    getActive: () => current,
    onPick: jumpTo,
    legend: false,
    countText: (_, total) => `${total} 题`,
  });

  draw();

  return el(
    'div',
    {},
    el(
      'header',
      { class: 'study-head' },
      el(
        'div',
        {},
        el('h1', { class: 'study-title' }, '背题模式'),
        el('p', { class: 'sub' }, '题目、正确答案和简易解析都摊开，往下翻就行。'),
      ),
      backBtn,
    ),
    el('div', { class: 'study-tools' }, groupBar),
    subjectWrap,
    el('div', { class: 'study-tools' }, filterBar, statusEl),
    bandWrap,
    favWrap,
    listEl,
    moreWrap,
    sheet.fab,
    sheet.panel,
  );
}
