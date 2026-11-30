import { el } from './dom.js';
import { getUi, setUi } from '../storage.js';

/* 字号档位：用 zoom 整体放大，正文、按钮、间距一起变，不会只放大一半 */
export const SCALES = [
  { value: 0.9, label: '小' },
  { value: 1, label: '标准' },
  { value: 1.15, label: '大' },
  { value: 1.3, label: '特大' },
];

/* 字体档位：都是这台机器上大概率有的中文族 */
export const FONTS = [
  { id: 'system', label: '系统默认', stack: '' },
  { id: 'hei', label: '黑体', stack: '"Microsoft YaHei", "SimHei", "Heiti SC", sans-serif' },
  { id: 'song', label: '宋体', stack: '"SimSun", "Songti SC", "Noto Serif CJK SC", serif' },
  { id: 'kai', label: '楷体', stack: '"KaiTi", "STKaiti", "Kaiti SC", serif' },
  { id: 'yuan', label: '圆体', stack: '"YouYuan", "幼圆", "PingFang SC", sans-serif' },
];

export function applyDisplay(prefs = getUi()) {
  const root = document.documentElement;
  const scale = SCALES.some((s) => s.value === prefs.scale) ? prefs.scale : 1;
  const font = FONTS.find((f) => f.id === prefs.font) ?? FONTS[0];
  root.style.setProperty('--ui-zoom', String(scale));
  if (font.stack) root.style.setProperty('--font-body', font.stack);
  else root.style.removeProperty('--font-body');
}

function chipRow(options, current, onPick) {
  const row = el('div', { class: 'segmented' });
  options.forEach((option) => {
    const value = option.value ?? option.id;
    const button = el(
      'button',
      {
        type: 'button',
        'aria-pressed': String(value === current),
        onClick: () => {
          [...row.children].forEach((node) => node.setAttribute('aria-pressed', String(node === button)));
          onPick(value);
        },
      },
      option.label,
    );
    row.append(button);
  });
  return row;
}

/** 显示设置小窗：改完立刻生效，并记在这台电脑上 */
export function openDisplayPanel() {
  const prefs = getUi();

  const close = () => {
    mask.classList.remove('is-open');
    setTimeout(() => mask.remove(), 160);
  };

  const scaleRow = chipRow(SCALES, prefs.scale, (value) => {
    const next = setUi({ scale: value });
    applyDisplay(next);
    syncFootHint();
  });

  const fontRow = chipRow(FONTS, prefs.font, (value) => {
    const next = setUi({ font: value });
    applyDisplay(next);
    syncFootHint();
  });

  const reset = el(
    'button',
    {
      class: 'btn',
      type: 'button',
      onClick: () => {
        const next = setUi({ scale: 1, font: 'system' });
        applyDisplay(next);
        [...scaleRow.children].forEach((node, i) => node.setAttribute('aria-pressed', String(SCALES[i].value === 1)));
        [...fontRow.children].forEach((node, i) => node.setAttribute('aria-pressed', String(FONTS[i].id === 'system')));
        syncFootHint();
      },
    },
    '恢复默认',
  );

  const box = el(
    'div',
    { class: 'disp-box', role: 'dialog', 'aria-label': '显示设置' },
    el(
      'div',
      { class: 'disp-head' },
      el('b', {}, '显示设置'),
      el('button', { class: 'disp-close', type: 'button', 'aria-label': '关闭', onClick: close }, '×'),
    ),
    el('div', { class: 'disp-row' }, el('span', { class: 'disp-label' }, '字号'), scaleRow),
    el('div', { class: 'disp-row' }, el('span', { class: 'disp-label' }, '字体'), fontRow),
    el('p', { class: 'tiny muted disp-tip' }, '改完立刻生效，记在这台电脑上，换浏览器会各自独立。'),
    el('div', { class: 'disp-foot' }, reset, el('button', { class: 'btn btn-primary', type: 'button', onClick: close }, '完成')),
  );

  const mask = el('div', { class: 'disp-mask', onClick: (event) => event.target === mask && close() }, box);
  document.body.append(mask);
  requestAnimationFrame(() => mask.classList.add('is-open'));

  const onKey = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      document.removeEventListener('keydown', onKey, true);
    }
  };
  document.addEventListener('keydown', onKey, true);

  box.querySelector('.btn-primary')?.focus?.();
}

function syncFootHint() {
  const prefs = getUi();
  const label = SCALES.find((s) => s.value === prefs.scale)?.label ?? '标准';
  const font = FONTS.find((f) => f.id === prefs.font)?.label ?? '系统默认';
  const meta = document.getElementById('foot-display');
  if (meta) meta.title = `字号：${label} · 字体：${font}`;
}
