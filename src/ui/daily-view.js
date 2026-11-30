/** 「今天」那一行的详情：按天列出做过的题数与正确率。 */

import { dailyList, getState } from '../storage.js';
import { el } from './dom.js';

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function parts(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return { y, m, d, week: WEEK[date.getDay()] };
}

function dayLabel(dateStr) {
  const { m, d, week } = parts(dateStr);
  return `${m} 月 ${d} 日 · ${week}`;
}

function rateOf(row) {
  return row.answered > 0 ? Math.round((row.correct / row.answered) * 100) : 0;
}

export function openDailyPanel() {
  const days = dailyList(getState());
  const totalAnswered = days.reduce((sum, d) => sum + d.answered, 0);
  const totalCorrect = days.reduce((sum, d) => sum + d.correct, 0);
  const avg = totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0;

  const rows = days.length
    ? days.map((row) => {
        const rate = rateOf(row);
        return el(
          'li',
          { class: 'day-row' },
          el('span', { class: 'day-date' }, dayLabel(row.date)),
          el('span', { class: 'day-count' }, `${row.answered} 题`),
          el(
            'span',
            { class: 'day-bar' },
            el('i', { style: { width: `${Math.min(100, rate)}%` }, class: rate >= 80 ? 'ok' : rate >= 60 ? 'mid' : 'bad' }),
          ),
          el('span', { class: 'day-rate' }, `${rate}%`),
        );
      })
    : [el('li', { class: 'day-empty' }, '还没有记录，做几题就会按天记在这里。')];

  const mask = el('div', { class: 'day-mask' });
  const box = el(
    'div',
    { class: 'day-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': '每天的做题记录' },
    el(
      'div',
      { class: 'day-head' },
      el('b', {}, '每天的记录'),
      el('button', { class: 'day-close', type: 'button', title: '关闭', onClick: () => close() }, '×'),
    ),
    el(
      'p',
      { class: 'day-sub' },
      days.length ? `${days.length} 天 · 共 ${totalAnswered} 题 · 平均正确率 ${avg}%` : '暂时还没有数据',
    ),
    el('ul', { class: 'day-list' }, rows),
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
  document.body.append(mask);
}
