/** 试卷记录：一张卷子的历次成绩 + 单次作答的逐题回顾。 */

import { el, formatDuration, formatTime } from './dom.js';
import { EXAM_TOTAL } from '../exam-engine.js';
import { createAnswerSheet } from './answer-sheet.js';
import { buildAskText, copyText } from './quiz-view.js';

function buildItems(paper, questions) {
  const byId = new Map((questions ?? []).map((q) => [q.id, q]));
  return (paper.items ?? []).map((row, i) => {
    const q = byId.get(row.qid);
    if (!q) {
      return {
        id: row.qid,
        no: i + 1,
        subject: '',
        type: 'single',
        stem: '（这道题已经不在题库里了）',
        explain: '',
        options: [],
        correct: new Set(),
      };
    }
    const order = Array.isArray(row.opts) && row.opts.length ? row.opts : q.options.map((o) => o.id);
    const byOpt = new Map(q.options.map((o) => [o.id, o]));
    const opts = order
      .map((oid, k) => {
        const o = byOpt.get(oid);
        return o ? { id: o.id, text: o.text, letter: String.fromCharCode(65 + k) } : null;
      })
      .filter(Boolean);
    return {
      id: q.id,
      no: i + 1,
      subject: q.subject,
      type: q.type,
      stem: q.stem,
      explain: q.explain || '',
      options: opts,
      correct: new Set(q.correct),
    };
  });
}

function paperRuleText(paper) {
  const shares = (paper.groupShares ?? [])
    .map((s) => `${s.title ?? s.short ?? s.group} ${s.percent}%`)
    .join(' / ');
  const flags = [
    `题目${paper.shuffleQuestions ? '随机' : '按序'}`,
    `选项${paper.shuffleOptions ? '重新排' : '按原序'}`,
  ].join(' · ');
  return `${shares || '未记录占比'} · ${flags}`;
}

/** 卷子详情页：卷子一，列历次成绩，可以再做。 */
export function renderPaperRecord({ paper, subjectLabel, onBack, onRedo, onOpenAttempt }) {
  const attempts = (paper.attempts ?? [])
    .map((attempt, index) => ({ attempt, index }))
    .sort((a, b) => (b.attempt.at ?? 0) - (a.attempt.at ?? 0));

  const subjectsEl = el(
    'p',
    { class: 'field-note' },
    `科目：${(paper.subjects ?? []).map((id) => subjectLabel?.(id) ?? id).join('、')}`,
  );

  const attemptsEl =
    attempts.length === 0
      ? el('p', { class: 'field-note' }, '这张卷子还没考过。')
      : el(
          'div',
          { class: 'paper-attempts' },
          ...attempts.map(({ attempt, index }) => {
            return el(
              'button',
              {
                class: 'paper-attempt',
                type: 'button',
                onClick: () => onOpenAttempt?.(index),
              },
              el('span', { class: 'paper-attempt-no' }, `第 ${index + 1} 次`),
              el(
                'span',
                { class: 'paper-attempt-main' },
                el('b', { class: 'paper-attempt-score' }, `${attempt.score ?? 0} 分`),
                el(
                  'span',
                  { class: 'tiny muted' },
                  `${formatTime(attempt.at)} · 用时 ${formatDuration(attempt.durationMs ?? 0)}${attempt.timedOut ? ' · 时间到自动交卷' : ''}`,
                ),
              ),
              el('span', { class: 'history-go' }, '›'),
            );
          }),
        );

  const redoBtn = el(
    'button',
    { class: 'btn btn-primary', type: 'button', onClick: () => onRedo?.() },
    '再做这张卷子',
  );
  if (attempts.length === 0) redoBtn.textContent = '开始考试';
  redoBtn.disabled = !onRedo;

  return el(
    'div',
    {},
    el(
      'header',
      { class: 'study-head record-head' },
      el(
        'div',
        {},
        el('h1', { class: 'study-title' }, paper.name ?? '考试卷'),
        el('p', { class: 'sub' }, `固定 ${EXAM_TOTAL} 题 · 满分 100 分 · 120 分钟`),
      ),
      el('button', { class: 'btn btn-ghost', type: 'button', onClick: () => onBack?.() }, '← 返回'),
    ),
    el(
      'section',
      { class: 'card panel' },
      subjectsEl,
      el('p', { class: 'field-note' }, paperRuleText(paper)),
      el('div', { class: 'paper-record-actions' }, redoBtn),
      el('div', { class: 'section-title' }, '作答记录'),
      attemptsEl,
    ),
  );
}

/** 单次考试回顾：单题翻页 + 答题卡（答对绿、答错红），点题号跳转。 */
export function renderExamAttempt({
  paper,
  attempt,
  attemptIndex,
  questions,
  subjectLabel,
  onBack,
  backLabel = '← 返回试卷记录',
  onRedo,
}) {
  const items = buildItems(paper, questions);
  const records = attempt.records ?? [];
  const recordOf = (item) => records.find((r) => r.itemId === item.id);
  const correctCount = records.filter((r) => r.correct).length;
  const unansweredCount = Math.max(
    0,
    items.length - records.filter((r) => (r.selected ?? []).length > 0).length,
  );
  const wrongCount = Math.max(0, items.length - correctCount - unansweredCount);

  let index = 0;
  const counterEl = el('span', { class: 'count' });
  const bodyEl = el('div');

  const sheet = createAnswerSheet({
    getTotal: () => items.length,
    stateOf: (i) => (recordOf(items[i])?.correct ? 'ok' : 'bad'),
    getActive: () => index,
    onPick: (i) => jumpTo(i),
    title: '答题卡',
    legendItems: [
      ['ok', '答对'],
      ['bad', '答错'],
      ['cur', '当前'],
    ],
    countText: () => `答对 ${correctCount} / ${items.length}`,
  });

  const sheetChip = el(
    'button',
    { class: 'sheet-chip', type: 'button', onClick: () => sheet.toggle() },
    '答题卡',
  );

  function fallbackRecord(item) {
    return {
      selected: [],
      selectedIds: [],
      correctIds: [...(item.correct ?? [])]
        .map((id) => item.options.find((o) => o.id === id)?.letter ?? '')
        .filter(Boolean),
      correct: false,
    };
  }

  function reviewQuestion(item, i) {
    const rec = recordOf(item) ?? fallbackRecord(item);
    const ok = !!rec.correct;
    const chosen = new Set(rec.selectedIds ?? []);
    const correctSet = item.correct ?? new Set();

    const optionsEl = item.options.length
      ? el(
          'div',
          { class: 'exam-review-options' },
          ...item.options.map((o) => {
            const isCorrect = correctSet.has(o.id);
            const isPicked = chosen.has(o.id);
            const cls = `exam-review-option${isCorrect ? ' is-correct' : ''}${isPicked && !isCorrect ? ' is-picked' : ''}`;
            return el(
              'div',
              { class: cls },
              el('span', { class: 'key' }, o.letter),
              el('span', { class: 'text' }, o.text),
              isPicked ? el('span', { class: 'tiny' }, '你选的') : null,
              isCorrect ? el('span', { class: 'tiny' }, '正确答案') : null,
            );
          }),
        )
      : el('div', { class: 'tiny muted' }, '选项缺失');

    const askBtn = el(
      'button',
      { class: 'btn btn-ask', type: 'button', title: '把这道题复制下来，粘到和阿鲸的聊天里问' },
      '问阿鲸',
    );
    askBtn.addEventListener('click', async () => {
      const ok = await copyText(
        buildAskText(
          item,
          {
            pickedLetters: rec.selected?.join('') ?? '',
            correctLetters: rec.correctIds?.join('') ?? '',
          },
          subjectLabel?.(item.subject) ?? '',
        ),
      );
      askBtn.textContent = ok ? '已复制 ✓' : '复制失败';
      askBtn.classList.toggle('ok', ok);
      window.setTimeout(() => {
        askBtn.textContent = '问阿鲸';
        askBtn.classList.remove('ok');
      }, 1800);
    });

    return el(
      'section',
      { class: 'card question exam-question review-question' },
      el(
        'div',
        { class: 'q-title' },
        el('span', { class: 'idx' }, `#${i + 1}`),
        el('span', { class: `tag ${item.type}` }, item.type === 'multiple' ? '多选题' : '单选题'),
        subjectLabel?.(item.subject) ? el('span', { class: 'tiny muted' }, subjectLabel(item.subject)) : null,
        el('span', { class: `mark ${ok ? 'ok' : 'bad'}` }, ok ? '✓' : '✗'),
      ),
      el('p', { class: 'q-stem' }, item.stem),
      optionsEl,
      el(
        'div',
        { class: 'meta' },
        '你的答案 ',
        el('b', {}, rec.selected?.join('') || '—'),
        ' · 正确答案 ',
        el('b', {}, rec.correctIds?.join('') || '—'),
      ),
      item.explain
        ? el(
            'details',
            { class: 'explain' },
            el('summary', {}, '看解析'),
            el('div', { class: 'explain-body' }, item.explain),
          )
        : el('div', { class: 'tiny muted' }, '暂无解析'),
      el('div', { class: 'ask-row' }, askBtn),
    );
  }

  function jumpTo(i) {
    if (i < 0 || i >= items.length) return;
    index = i;
    draw();
  }

  function draw() {
    const item = items[index];
    if (!item) return;
    counterEl.textContent = `第 ${index + 1} / ${items.length} 题`;

    const prevBtn = el(
      'button',
      { class: 'btn nav-prev', type: 'button', onClick: () => jumpTo(index - 1) },
      '← 上一题',
    );
    prevBtn.disabled = index === 0;

    const last = index === items.length - 1;
    const nextBtn = el(
      'button',
      {
        class: `btn nav-next${last ? ' btn-primary' : ''}`,
        type: 'button',
        onClick: () => {
          if (last) onBack?.();
          else jumpTo(index + 1);
        },
      },
      last ? '返回试卷记录' : '下一题 →',
    );

    const navEl = el(
      'div',
      { class: 'quiz-nav' },
      prevBtn,
      el('span', { class: 'nav-hint' }, '答题卡可跳题 · 对错已标'),
      nextBtn,
    );

    bodyEl.replaceChildren(reviewQuestion(item, index), navEl);
    sheet.refresh();
  }

  function onKey(event) {
    const target = event.target;
    const tag = target?.tagName;
    if (tag === 'TEXTAREA' || (tag === 'INPUT' && target.type !== 'checkbox') || target?.isContentEditable) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      jumpTo(index - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      jumpTo(index + 1);
    }
  }

  const root = el(
    'div',
    { class: 'quiz-root exam-root review-root' },
    el(
      'div',
      { class: 'quiz-head exam-head' },
      el(
        'button',
        { class: 'quiz-exit', type: 'button', title: backLabel, onClick: () => onBack?.() },
        backLabel,
      ),
      el('b', { class: 'exam-paper-name' }, `${paper.name ?? '考试卷'} · 第 ${attemptIndex + 1} 次`),
      counterEl,
      sheetChip,
      el('span', { class: 'spacer' }),
      el('span', { class: 'tiny muted review-score' }, `得分 ${attempt.score ?? 0} / 100`),
    ),
    el(
      'div',
      { class: 'review-sub tiny muted' },
      `${formatTime(attempt.at)} · 用时 ${formatDuration(attempt.durationMs ?? 0)}${attempt.timedOut ? ' · 时间到自动交卷' : ''} · 答对 ${correctCount} · 错 ${Math.max(0, wrongCount)} · 未答 ${unansweredCount}`,
      onRedo
        ? el('button', { class: 'btn btn-mini', type: 'button', onClick: () => onRedo?.() }, '再做这张卷子')
        : null,
    ),
    bodyEl,
    sheet.fab,
    sheet.panel,
  );

  root.addEventListener('keydown', onKey);
  draw();
  window.scrollTo({ top: 0 });
  return root;
}
