/** 「今天」那一行的详情：月历视图，一眼看出每天做了多少、正确率咋样。 */

import { dailyList, getState } from '../storage.js';
import { el } from './dom.js';

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function rateOf(row) {
  return row && row.answered > 0 ? Math.round((row.correct / row.answered) * 100) : 0;
}

function levelOf(rate) {
  if (rate >= 80) return 'ok';
  if (rate >= 60) return 'mid';
  return 'bad';
}

export function openDailyPanel() {
  const map = new Map(dailyList(getState()).map((d) => [d.date, d]));
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const thisYear = now.getFullYear();
  const thisMonth = now.getMonth() + 1;

  let year = thisYear;
  let month = thisMonth;
  let picked = '';

  const calTitle = el('span', { class: 'cal-title' }, '');
  const prevBtn = el('button', { class: 'cal-arrow', type: 'button', title: '上个月' }, '‹');
  const nextBtn = el('button', { class: 'cal-arrow', type: 'button', title: '下个月' }, '›');
  const statEl = el('p', { class: 'day-sub' }, '');
  const weekEl = el('div', { class: 'cal-week' }, WEEK.map((w) => el('span', {}, w)));
  const gridEl = el('div', { class: 'cal-grid' });
  const detailEl = el('div', { class: 'cal-detail' }, '点一个日期，看那天做了多少。');

  function monthStat() {
    const prefix = `${year}-${pad2(month)}`;
    let answered = 0;
    let correct = 0;
    let days = 0;
    for (const [date, row] of map) {
      if (!date.startsWith(prefix)) continue;
      answered += row.answered ?? 0;
      correct += row.correct ?? 0;
      if ((row.answered ?? 0) > 0) days += 1;
    }
    if (answered > 0) {
      const rate = Math.round((correct / answered) * 100);
      statEl.textContent = `本月共 ${answered} 题 · 正确率 ${rate}% · ${days} 天有练习`;
    } else {
      statEl.textContent = '这个月还没做过题';
    }
  }

  function pick(key, row) {
    picked = key;
    renderGrid();
    if (!row || (row.answered ?? 0) === 0) {
      detailEl.textContent = key === todayKey ? '今天还没做题。' : '这天没做题。';
      return;
    }
    const [y, m, d] = key.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const rate = rateOf(row);
    detailEl.replaceChildren(
      el('b', {}, `${m} 月 ${d} 日 · 周${WEEK[date.getDay()]}`),
      el('span', {}, ` 做了 ${row.answered} 题，对 ${row.correct} 题，正确率 ${rate}%`),
    );
  }

  function renderGrid() {
    const pad = new Date(year, month - 1, 1).getDay();
    const total = new Date(year, month, 0).getDate();
    const cells = [];
    for (let i = 0; i < pad; i += 1) cells.push(el('span', { class: 'cal-cell blank' }));
    for (let d = 1; d <= total; d += 1) {
      const key = `${year}-${pad2(month)}-${pad2(d)}`;
      const row = map.get(key);
      const answered = row?.answered ?? 0;
      const classes = ['cal-cell'];
      if (answered > 0) classes.push('has');
      if (key === todayKey) classes.push('today');
      if (key === picked) classes.push('picked');
      cells.push(
        el(
          'button',
          {
            class: classes.join(' '),
            type: 'button',
            title: answered > 0 ? `做 ${answered} 题 · 正确率 ${rateOf(row)}%` : '没做题',
            onClick: () => pick(key, row),
          },
          el('span', { class: 'cal-num' }, String(d)),
          answered > 0 ? el('span', { class: 'cal-meta' }, el('i', { class: `cal-dot ${levelOf(rateOf(row))}` }), String(answered)) : null,
        ),
      );
    }
    gridEl.replaceChildren(...cells);
  }

  function renderAll() {
    calTitle.textContent = `${year} 年 ${month} 月`;
    nextBtn.disabled = year > thisYear || (year === thisYear && month >= thisMonth);
    monthStat();
    renderGrid();
    if (!picked) detailEl.textContent = '点一个日期，看那天做了多少。';
  }

  function shiftMonth(delta) {
    const d = new Date(year, month - 1 + delta, 1);
    year = d.getFullYear();
    month = d.getMonth() + 1;
    picked = '';
    renderAll();
  }

  prevBtn.addEventListener('click', () => shiftMonth(-1));
  nextBtn.addEventListener('click', () => shiftMonth(1));

  const mask = el('div', { class: 'day-mask' });
  const box = el(
    'div',
    { class: 'day-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': '日历形式的做题记录' },
    el(
      'div',
      { class: 'day-head' },
      el('b', {}, '每天的记录'),
      el('button', { class: 'day-close', type: 'button', title: '关闭', onClick: () => close() }, '×'),
    ),
    el('div', { class: 'cal-nav' }, prevBtn, calTitle, nextBtn),
    statEl,
    weekEl,
    gridEl,
    detailEl,
    el('p', { class: 'day-tip' }, '只记这台电脑上做过的题，换浏览器就各自独立。'),
  );
  mask.append(box);

  function close() {
    mask.remove();
    document.removeEventListener('keydown', onKey);
  }

  function onKey(event) {
    if (event.key === 'Escape') close();
  }

  mask.addEventListener('click', (event) => {
    if (event.target === mask) close();
  });
  document.addEventListener('keydown', onKey);

  renderAll();
  document.body.append(mask);
}
