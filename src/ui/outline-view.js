/**
 * 大纲模式：思维导图 + 逐章知识点。
 *
 * 数据在 data/outline.json，结构是 subjects[] → chapters[] → points[]。
 * 以后加别的科目，只要往 subjects 里再塞一条就行。
 *
 * 交互：导图默认只展开到「章」，点一章就地展开知识点并跳到下面那一节；
 * 点某个知识点直接滚到它的解释并高亮。右下角有回到顶部的按钮。
 */

import { el } from './dom.js';
import { getNote, setNote } from '../storage.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(name, attrs = {}) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

/** 在容器里按实际布局画连线：根 → 章 →（展开的）知识点 */
function drawLines(container) {
  const svg = container.querySelector('.mm-lines');
  if (!svg) return;
  const box = container.getBoundingClientRect();
  const width = container.scrollWidth;
  const height = container.scrollHeight;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  svg.replaceChildren();

  const rootNode = container.querySelector('.mm-root');
  if (!rootNode) return;
  const r = rootNode.getBoundingClientRect();
  const rootAnchor = { x: r.right - box.left, y: r.top - box.top + r.height / 2 };

  const curve = (from, to) => {
    const dx = Math.max(24, (to.x - from.x) / 2);
    return `M ${from.x} ${from.y} C ${from.x + dx} ${from.y}, ${to.x - dx} ${to.y}, ${to.x} ${to.y}`;
  };

  for (const branch of container.querySelectorAll('.mm-branch')) {
    const chapter = branch.querySelector('.mm-chapter');
    if (!chapter) continue;
    const c = chapter.getBoundingClientRect();
    const chapterLeft = { x: c.left - box.left, y: c.top - box.top + c.height / 2 };

    svg.append(svgEl('path', { d: curve(rootAnchor, chapterLeft), class: 'mm-edge mm-edge-main' }));

  }
}

/** 画一次，并在尺寸变化时重画；返回断开监听用的函数 */
function watchLayout(container) {
  const run = () => drawLines(container);
  run();
  const raf = requestAnimationFrame(run);
  const timers = [setTimeout(run, 120), setTimeout(run, 360)];

  let ro = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => run());
    ro.observe(container);
    container.querySelectorAll('.mm-node').forEach((node) => ro.observe(node));
  }
  const onResize = () => run();
  window.addEventListener('resize', onResize);

  return () => {
    cancelAnimationFrame(raf);
    timers.forEach((t) => clearTimeout(t));
    if (ro) ro.disconnect();
    window.removeEventListener('resize', onResize);
  };
}

function mindMap({ subject, expandedId, onChapter, onPoint }) {
  const branches = subject.chapters.map((chapter, index) => {
    const open = chapter.id === expandedId;
    return el(
      'div',
      { class: `mm-branch${open ? ' is-open' : ''}` },
      el(
        'button',
        {
          class: `mm-node mm-chapter${open ? ' is-open' : ''}`,
          type: 'button',
          'aria-expanded': String(open),
          onClick: () => onChapter(chapter),
        },
        el('span', { class: 'mm-index' }, String(index + 1).padStart(2, '0')),
        el('b', {}, chapter.short || chapter.title),
        el('span', { class: 'mm-count' }, String(chapter.points.length)),
      ),
      open
        ? el(
            'div',
            { class: 'mm-points' },
            chapter.points.map((point, pi) =>
              el(
                'button',
                {
                  class: `mm-node mm-point${point.lv ? ' has-lv' : ''}`,
                  type: 'button',
                  title: point.t,
                  onClick: () => onPoint(chapter, pi),
                },
                point.lv ? el('span', { class: 'mm-lv' }, '高') : null,
                point.t,
              ),
            ),
          )
        : null,
    );
  });

  return el(
    'div',
    { class: 'mm' },
    svgEl('svg', { class: 'mm-lines', 'aria-hidden': 'true' }),
    el(
      'div',
      { class: 'mm-root' },
      el('span', { class: 'mm-root-kicker' }, '科目'),
      el('b', {}, subject.title),
    ),
    el('div', { class: 'mm-branches' }, branches),
  );
}

function chapterCard(chapter, index, subjectId, onNote) {
  const details = el(
    'details',
    { class: 'ol-chapter', open: index < 2, 'data-chapter': chapter.id },
    el(
      'summary',
      {},
      el('span', { class: 'ol-no' }, String(index + 1).padStart(2, '0')),
      el('b', { class: 'ol-title' }, chapter.title),
      el('span', { class: 'ol-count' }, `${chapter.points.length} 个知识点`),
    ),
    el('p', { class: 'ol-summary' }, chapter.summary),
    chapter.exam && chapter.exam.length
      ? el(
          'div',
          { class: 'ol-exam' },
          chapter.exam.map((item) => el('span', { class: 'ol-tag' }, item)),
        )
      : null,
    el(
      'ul',
      { class: 'ol-points' },
      chapter.points.map((point, pi) => {
        const key = `${subjectId}:${chapter.id}:${point.t}`;
        const saved = getNote(key);
        const has = !!saved;
        const noteEl = el('div', { class: `ol-note${saved ? '' : ' is-empty'}` }, saved);
        const pencil = svgEl('svg', { viewBox: '0 0 24 24', class: 'note-icon', 'aria-hidden': 'true' });
        pencil.append(
          svgEl('path', { d: 'M4 20h4l9.5-9.5-4-4L4 16v4z' }),
          svgEl('path', { d: 'M13.5 6.5l4 4' }),
        );
        return el(
          'li',
          { class: `ol-point${point.lv ? ' has-lv' : ''}`, 'data-point': String(pi) },
          el('b', {}, point.lv ? el('em', { class: 'ol-lv', title: '高级（三级）加餐，中级不考' }, point.lv) : null, point.t),
          el('span', {}, point.d),
          noteEl,
          el(
            'button',
            {
              class: `note-btn${has ? ' has-note' : ''}`,
              type: 'button',
              title: has ? '改笔记' : '记笔记',
              'aria-label': '记笔记',
              onClick: (event) => {
                event.stopPropagation();
                onNote({ key, title: point.t, chapter: chapter.title, button: event.currentTarget, noteEl });
              },
            },
            pencil,
          ),
        );
      }),
    ),
  );
  return details;
}

export function renderOutline({ outline, onBack }) {
  const subjects = outline.subjects || [];
  const root = el('div', { class: 'outline' });
  let current = subjects[0];
  let expandedId = null;
  let stopLayout = null;

  const head = el(
    'header',
    { class: 'outline-head' },
    el('h1', {}, '大纲模式'),
    el('p', { class: 'sub' }, '先看骨架，再抠细节。点导图上的章展开知识点，再点知识点直接跳到解释。'),
    el('button', { class: 'btn', type: 'button', onClick: () => onBack?.() }, '← 返回'),
  );

  const tabs = el('div', { class: 'ol-tabs' });
  const body = el('div', { class: 'ol-body' });
  const mapHost = el('div', { class: 'mm-scroll' });
  const chaptersHost = el('div', { class: 'ol-chapters' });

  const backToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    // 有些环境（减少动效 / 合成滚动）smooth 不生效，兜底直接跳
    setTimeout(() => {
      if (window.scrollY > 4) window.scrollTo(0, 0);
    }, 450);
  };

  const toTop = el(
    'button',
    { class: 'to-top', type: 'button', title: '回到顶部', 'aria-label': '回到顶部', onClick: backToTop },
    (() => {
      const icon = svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', class: 'to-top-icon' });
      icon.append(
        svgEl('path', { d: 'M12 20.2V5.6', class: 'to-top-shaft' }),
        svgEl('path', { d: 'M5.4 12.2 12 5.6l6.6 6.6', class: 'to-top-head' }),
      );
      return icon;
    })(),
  );

  const findCard = (chapterId) => chaptersHost.querySelector(`[data-chapter="${chapterId}"]`);


  function revealPoint(chapter, index) {
    const card = findCard(chapter.id);
    if (!card) return;
    card.open = true;
    const row = card.querySelector(`[data-point="${index}"]`);
    if (!row) return;
    const top = row.getBoundingClientRect().top + window.scrollY - 96;
    window.scrollTo({ top, behavior: 'smooth' });
    row.classList.remove('is-focus');
    // 重新触发高亮动画
    void row.offsetWidth;
    row.classList.add('is-focus');
    setTimeout(() => row.classList.remove('is-focus'), 2600);
  }

  function openNote({ key, title, chapter, button, noteEl }) {
    const input = el('textarea', {
      class: 'note-input',
      rows: '8',
      placeholder: '写点自己的话，只存在这台电脑上…',
    });
    input.value = getNote(key);

    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      mask.remove();
      document.removeEventListener('keydown', onKey);
    };
    const save = (text) => {
      const value = setNote(key, text);
      button.classList.toggle('has-note', !!value);
      button.title = value ? '改笔记' : '记笔记';
      noteEl.textContent = value;
      noteEl.classList.toggle('is-empty', !value);
      close();
    };
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        save(input.value);
      }
    };

    const mask = el(
      'div',
      { class: 'note-mask' },
      el(
        'div',
        { class: 'note-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': '记笔记' },
        el(
          'div',
          { class: 'note-head' },
          el('b', {}, '记笔记'),
          el('span', { class: 'note-sub' }, `${chapter} · ${title}`),
          el('button', { class: 'note-close', type: 'button', 'aria-label': '关闭', onClick: close }, '✕'),
        ),
        input,
        el(
          'div',
          { class: 'note-foot' },
          el('span', { class: 'note-tip' }, 'Ctrl/⌘ + Enter 保存 · Esc 关闭'),
          el('button', { class: 'btn note-del', type: 'button', onClick: () => save('') }, '删除'),
          el('button', { class: 'btn btn-primary note-save', type: 'button', onClick: () => save(input.value) }, '保存'),
        ),
      ),
    );
    mask.addEventListener('click', (event) => {
      if (event.target === mask) close();
    });
    document.addEventListener('keydown', onKey);
    root.append(mask);
    setTimeout(() => input.focus(), 30);
  }

  function renderMap() {
    if (stopLayout) stopLayout();
    const mm = mindMap({
      subject: current,
      expandedId,
      onChapter: (chapter) => {
        const willOpen = expandedId !== chapter.id;
        expandedId = willOpen ? chapter.id : null;
        renderMap();
        if (willOpen) {
          const card = findCard(chapter.id);
          if (card) card.open = true;
        }
      },
      onPoint: (chapter, pi) => revealPoint(chapter, pi),
    });
    mapHost.replaceChildren(mm);
    stopLayout = watchLayout(mm);
  }

  function paint() {
    const totalPoints = current.chapters.reduce((sum, ch) => sum + ch.points.length, 0);
    tabs.replaceChildren(
      ...subjects.map((subject) =>
        el(
          'button',
          {
            class: 'ol-tab',
            type: 'button',
            'aria-pressed': String(subject.id === current.id),
            onClick: () => {
              current = subject;
              expandedId = subject.chapters[0]?.id || null;
              paint();
            },
          },
          subject.title,
        ),
      ),
      el('span', { class: 'ol-meta' }, `${current.chapters.length} 章 · ${totalPoints} 个知识点`),
    );

    chaptersHost.replaceChildren(
      ...current.chapters.map((chapter, index) => chapterCard(chapter, index, current.id, openNote)),
    );

    body.replaceChildren(
      el('p', { class: 'ol-intro' }, current.intro),
      el(
        'section',
        { class: 'card ol-map' },
        el(
          'div',
          { class: 'ol-map-head' },
          el('b', {}, '思维导图'),
          el('span', { class: 'ol-hint' }, '点章节展开知识点，再点知识点跳过去'),
        ),
        mapHost,
      ),
      chaptersHost,
    );

    renderMap();
  }

  paint();
  root.append(head, tabs, body, toTop);

  return root;
}
