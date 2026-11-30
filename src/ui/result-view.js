/** 成绩页：分数环 + 逐题回顾。 */

import { el, formatDuration } from './dom.js';

const R = 58;
const CIRC = 2 * Math.PI * R;

function scoreRing(percent) {
  const offset = CIRC * (1 - percent / 100);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '132');
  svg.setAttribute('height', '132');
  svg.setAttribute('viewBox', '0 0 132 132');

  const track = document.createElementNS(ns, 'circle');
  for (const [k, v] of Object.entries({
    cx: 66, cy: 66, r: R, fill: 'none', stroke: 'currentColor',
    'stroke-width': 10, 'stroke-opacity': 0.12,
  })) track.setAttribute(k, String(v));

  const arc = document.createElementNS(ns, 'circle');
  for (const [k, v] of Object.entries({
    cx: 66, cy: 66, r: R, fill: 'none', stroke: 'currentColor',
    'stroke-width': 10, 'stroke-linecap': 'round',
    'stroke-dasharray': CIRC, 'stroke-dashoffset': offset,
  })) arc.setAttribute(k, String(v));

  svg.append(track, arc);
  return el('div', { class: 'ring' }, svg, el('div', { class: 'val' }, `${percent}`, el('small', {}, '%')));
}

export function renderResult({ session, onRestart, onHome }) {
  const percent = session.percent;
  const wrongCount = session.total - session.correctCount;

  const reviewItems = session.records.map((record, i) => {
    const item = session.items.find((q) => q.id === record.itemId);
    const ok = record.correct;
    return el(
      'div',
      { class: 'review-item' },
      el('span', { class: `mark ${ok ? 'ok' : 'bad'}` }, ok ? '✓' : '✗'),
      el(
        'div',
        { class: 'body' },
        el('div', { class: 'stem' }, `${i + 1}. ${item?.stem ?? ''}`),
        el(
          'div',
          { class: 'meta' },
          `你的答案 `,
          el('b', {}, record.selected.join('') || '—'),
          ' · 正确答案 ',
          el('b', {}, record.correctIds.join('')),
        ),
      ),
    );
  });

  return el(
    'div',
    {},
    el(
      'section',
      { class: 'card result-head' },
      scoreRing(percent),
      el(
        'div',
        { class: 'result-summary' },
        el('h2', {}, percent >= 90 ? '稳' : percent >= 70 ? '还行' : percent >= 50 ? '还差点意思' : '得再刷一遍'),
        el('p', {}, `答对 ${session.correctCount} / ${session.total} 题，错 ${wrongCount} 题`),
        el('p', {}, `用时 ${formatDuration(session.durationMs)}`),
        el('p', { class: 'tiny' }, wrongCount > 0 ? '错题已记进错题本，下次可以单独练。' : '全对，这节可以过了。'),
      ),
      el(
        'div',
        { class: 'result-actions' },
        el('button', { class: 'btn', type: 'button', onClick: onHome }, '回首页'),
        el('button', { class: 'btn btn-primary', type: 'button', onClick: onRestart }, '再来一轮'),
      ),
    ),

    el('div', { class: 'section-title' }, '逐题回顾'),
    el('section', { class: 'card', style: { overflow: 'hidden' } }, reviewItems),
  );
}
