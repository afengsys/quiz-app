/** 考试作答页：只选答案不判对错，倒计时 2 小时，交卷后统一出答案。 */

import { el, formatDuration } from './dom.js';
import { createAnswerSheet } from './answer-sheet.js';

const letters = 'ABCDEFGH';

export function renderExamView({ session, paper, subjectLabel, onProgress, onSubmit, onAbandon }) {
  const root = el('div', { class: 'quiz-root exam-root' });
  let done = false;
  let timerId = 0;

  const timerEl = el('span', { class: 'timer exam-timer' }, '');
  const counterEl = el('span', { class: 'count' });
  const barEl = el('i', { style: { width: '0%' } });
  const bodyEl = el('div');

  const sheet = createAnswerSheet({
    getTotal: () => session.total,
    stateOf: (i) => session.stateOf(i),
    getActive: () => session.index,
    onPick: (i) => jumpTo(i),
    title: '答题卡',
    legendItems: [
      ['ok', '已答'],
      ['cur', '当前'],
      ['todo', '未答'],
    ],
  });

  const sheetChip = el(
    'button',
    { class: 'sheet-chip', type: 'button', onClick: () => sheet.toggle() },
    '答题卡',
  );

  const exitBtn = el(
    'button',
    {
      class: 'quiz-exit',
      type: 'button',
      title: '放弃这场考试，不记成绩',
      onClick: () => {
        if (done) return;
        const ok = window.confirm('放弃这场考试？这次不会记成绩。');
        if (!ok) return;
        done = true;
        cleanup();
        onAbandon?.();
      },
    },
    '← 放弃',
  );

  const submitBtn = el(
    'button',
    { class: 'btn btn-mini btn-submit-exam', type: 'button', onClick: () => submitNow(false) },
    '交卷',
  );

  const timerIdHolder = { id: 0 };

  function cleanup() {
    if (timerIdHolder.id) {
      window.clearInterval(timerIdHolder.id);
      timerIdHolder.id = 0;
    }
    document.removeEventListener('keydown', onKey);
  }

  function paintTimer() {
    const left = session.remainingMs;
    timerEl.textContent = `剩余 ${formatDuration(left)}`;
    timerEl.classList.toggle('urgent', left <= 5 * 60 * 1000);
    if (left <= 0 && !done) submitNow(true);
  }

  function submitNow(timedOut) {
    if (done) return;
    if (!timedOut) {
      const missed = session.total - session.answeredCount;
      const msg = missed > 0 ? `还有 ${missed} 题没答，确定交卷？` : '确定交卷？';
      if (!window.confirm(msg)) return;
    }
    done = true;
    cleanup();
    onSubmit?.(session, { timedOut: !!timedOut });
  }

  function saveProgress() {
    onProgress?.({
      index: session.index,
      answers: session.exportSelections(),
    });
  }

  function jumpTo(index) {
    if (!session.goTo(index)) return;
    draw();
    saveProgress();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function refreshSelection() {
    const q = session.current;
    if (!q) return;
    const picks = session.selectedFor(q.id);
    for (const node of bodyEl.querySelectorAll('.option')) {
      node.setAttribute('aria-pressed', String(picks.has(node.dataset.option)));
    }
    barEl.style.width = `${(session.answeredCount / Math.max(1, session.total)) * 100}%`;
    sheet.refresh();
    saveProgress();
  }

  function draw() {
    const q = session.current;
    if (!q) return;
    counterEl.textContent = `第 ${session.index + 1} / ${session.total} 题`;
    barEl.style.width = `${(session.answeredCount / Math.max(1, session.total)) * 100}%`;
    const picks = session.selectedFor(q.id);
    const isMulti = q.type === 'multiple';

    const optionNodes = q.options.map((option) =>
      el(
        'button',
        {
          class: 'option',
          type: 'button',
          'aria-pressed': String(picks.has(option.id)),
          dataset: { option: option.id },
          onClick: () => {
            if (done) return;
            session.select(option.id);
            refreshSelection();
          },
        },
        el('span', { class: 'key' }, option.letter),
        el('span', { class: 'text' }, option.text),
      ),
    );

    const card = el(
      'section',
      { class: 'card question exam-question' },
      el(
        'div',
        { class: 'q-title' },
        el('span', { class: 'idx' }, `#${session.index + 1}`),
        el('span', { class: `tag ${q.type}` }, isMulti ? '多选题' : '单选题'),
        subjectLabel?.(q.subject) ? el('span', { class: 'tiny muted' }, subjectLabel(q.subject)) : null,
        el('span', { class: 'tiny muted' }, isMulti ? '可多选，交卷后统一判' : '单选，交卷后统一判'),
      ),
      el('p', { class: 'q-stem' }, q.stem),
      el('div', { class: 'options', dataset: { kind: q.type } }, optionNodes),
    );

    const prevBtn = el(
      'button',
      { class: 'btn nav-prev', type: 'button', onClick: () => jumpTo(session.index - 1) },
      '← 上一题',
    );
    prevBtn.disabled = session.index === 0;

    const nextBtn = el(
      'button',
      {
        class: `btn nav-next${session.isLast ? ' btn-primary' : ''}`,
        type: 'button',
        onClick: () => {
          if (session.isLast) submitNow(false);
          else jumpTo(session.index + 1);
        },
      },
      session.isLast ? '交卷' : '下一题 →',
    );

    const navEl = el(
      'div',
      { class: 'quiz-nav' },
      prevBtn,
      el('span', { class: 'nav-hint' }, '答题卡可跳题 · 交卷后统一出答案'),
      nextBtn,
    );

    bodyEl.replaceChildren(card, navEl);
    sheet.refresh();
  }

  /** 键盘：A–F / 数字选选项，左右箭头翻页（不自动交卷） */
  function onKey(event) {
    const target = event.target;
    const tag = target?.tagName;
    if (tag === 'TEXTAREA' || (tag === 'INPUT' && target.type !== 'checkbox') || target?.isContentEditable) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (done) return;

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      jumpTo(session.index - 1);
      return;
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      jumpTo(session.index + 1);
      return;
    }

    const q = session.current;
    if (!q) return;

    const numpad = /^Numpad([1-9])$/.exec(event.code || '');
    const digit = /^Digit([1-9])$/.exec(event.code || '');
    const key = event.key.toUpperCase();
    let idx = -1;
    if (numpad) idx = Number(numpad[1]) - 1;
    else if (digit) idx = Number(digit[1]) - 1;
    else if (letters.includes(key)) idx = letters.indexOf(key);

    if (idx >= 0 && q.options[idx]) {
      event.preventDefault();
      session.select(q.options[idx].id);
      refreshSelection();
    }
  }

  root.append(
    el(
      'div',
      { class: 'quiz-head exam-head' },
      exitBtn,
      el('b', { class: 'exam-paper-name' }, paper?.name ?? '考试'),
      counterEl,
      sheetChip,
      el('span', { class: 'spacer' }),
      timerEl,
      submitBtn,
    ),
    el('div', { class: 'progress' }, barEl),
    bodyEl,
    sheet.fab,
    sheet.panel,
  );

  draw();
  paintTimer();
  timerIdHolder.id = window.setInterval(paintTimer, 500);
  timerId = timerIdHolder.id;
  document.addEventListener('keydown', onKey);

  return root;
}
