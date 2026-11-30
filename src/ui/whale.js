/** 右下角的 DS 娘：点一下看今天刷了多少题。 */

import { el } from './dom.js';
import { todayStats } from '../storage.js';

// 单文件版由 build_single.py 注入 WHALE_IMG（内联的 data URI），多文件版走相对路径
const WHALE_ART = (typeof WHALE_IMG !== 'undefined' && WHALE_IMG) || 'assets/whale-girl.png';

/**
 * 挂到 body 上，跨视图常驻。
 * 返回 { refresh, open, close, toggle }。
 */
export function mountWhale() {
  let state = todayStats();
  let open = false;

  const numEl = el('b', { class: 'whale-num' }, '0');
  const subEl = el('div', { class: 'whale-sub' }, '今日还没开始');
  const rateEl = el('span', { class: 'whale-rate' }, '—');

  const bubble = el(
    'div',
    { class: 'whale-bubble', role: 'status', 'aria-live': 'polite' },
    el('div', { class: 'whale-title' }, '今日刷题'),
    el('div', { class: 'whale-main' }, numEl, el('span', { class: 'whale-unit' }, '题')),
    subEl,
    el('div', { class: 'whale-row' }, el('span', { class: 'whale-tag' }, '正确率'), rateEl),
  );

  const dots = el(
    'div',
    { class: 'whale-dots', 'aria-hidden': 'true' },
    el('i'),
    el('i'),
    el('i'),
  );

  const btn = el('button', {
    class: 'whale-btn',
    type: 'button',
    'aria-label': '查看今日刷题数',
    title: '今日刷题数',
    onClick: (event) => {
      event.stopPropagation();
      setOpen(!open);
    },
  });
  const pic = el('img', { class: 'whale-pic', src: WHALE_ART, alt: '', draggable: 'false' });
  btn.appendChild(pic);

  const wrap = el('div', { class: 'whale' }, bubble, dots, btn);
  document.body.appendChild(wrap);

  function paint() {
    numEl.textContent = String(state.answered);
    if (state.answered === 0) {
      subEl.textContent = '今日还没开始';
      rateEl.textContent = '—';
      return;
    }
    const rate = Math.round((state.correct / state.answered) * 100);
    subEl.textContent = `答对 ${state.correct} 题`;
    rateEl.textContent = `${rate}%`;
  }

  function setOpen(next) {
    open = next;
    bubble.classList.toggle('open', open);
    dots.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
  }

  function refresh(animate = false) {
    state = todayStats();
    paint();
    if (animate) {
      btn.classList.remove('bump');
      void btn.offsetWidth;
      btn.classList.add('bump');
    }
  }

  document.addEventListener('click', (event) => {
    if (open && !wrap.contains(event.target)) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(false);
  });

  paint();

  return {
    refresh,
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!open),
  };
}
