/**
 * 答题卡：一题一格，点格子就跳到那道题。
 *
 * 做题模式和背题模式共用一个组件，各自只管提供：
 *   getTotal()  一共有多少题
 *   stateOf(i)  'ok' | 'bad' | 'todo'
 *   getActive() 当前停在第几题（0 起），没有就返回 -1
 *   onPick(i)   点了第 i 题要做什么
 */

import { el } from './dom.js';

const LEGEND = [
  ['ok', '答对'],
  ['bad', '答错'],
  ['cur', '当前'],
  ['todo', '未做'],
];

export function createAnswerSheet({
  getTotal,
  stateOf,
  getActive,
  onPick,
  title = '答题卡',
  legend = true,
  legendItems,
  countText,
}) {
  const countEl = el('span', { class: 'sheet-count' }, '');
  const fabCount = el('span', { class: 'sheet-fab-count' }, '');
  const grid = el('div', { class: 'sheet-grid' });

  const closeBtn = el(
    'button',
    { class: 'sheet-close', type: 'button', 'aria-label': '收起答题卡' },
    '×',
  );
  closeBtn.addEventListener('click', () => close());

  const panel = el(
    'div',
    { class: 'sheet-panel', hidden: true },
    el('div', { class: 'sheet-head' }, el('b', {}, title), countEl, closeBtn),
    grid,
    legend
      ? el(
          'div',
          { class: 'sheet-legend' },
          (legendItems ?? LEGEND).map(([kind, label]) =>
            el('span', { class: 'sheet-key' }, el('i', { class: kind }), label),
          ),
        )
      : null,
  );

  const fab = el(
    'button',
    { class: 'sheet-fab', type: 'button', title: '打开答题卡，可以随便跳题' },
    el('span', {}, title),
    fabCount,
  );
  fab.addEventListener('click', () => toggle());

  function cellState(i) {
    const state = stateOf(i);
    const active = getActive?.() === i;
    return `sheet-cell ${state}${active ? ' cur' : ''}`;
  }

  function refresh() {
    const total = getTotal();
    const active = getActive?.() ?? -1;
    const cells = [];
    let answered = 0;
    for (let i = 0; i < total; i += 1) {
      const state = stateOf(i);
      if (state !== 'todo') answered += 1;
      const node = el('button', { class: cellState(i), type: 'button', dataset: { index: i } }, String(i + 1));
      node.addEventListener('click', () => {
        close();
        onPick?.(i);
      });
      cells.push(node);
    }
    grid.replaceChildren(...cells);
    const text = total ? (countText ? countText(answered, total) : `${answered} / ${total}`) : '没有题目';
    countEl.textContent = text;
    fabCount.textContent = total ? text : '';
    if (active >= 0) {
      const node = grid.children[active];
      if (node) node.scrollIntoView({ block: 'nearest' });
    }
  }

  function open() {
    refresh();
    panel.hidden = false;
    fab.setAttribute('aria-expanded', 'true');
  }

  function close() {
    panel.hidden = true;
    fab.setAttribute('aria-expanded', 'false');
  }

  function toggle() {
    if (panel.hidden) open();
    else close();
  }

  refresh();

  return { fab, panel, refresh, open, close, toggle };
}
