/** 试卷记录：一张卷子的历次成绩 + 单次作答的逐题回顾。 */

import { el, formatDuration, formatTime } from './dom.js';
import { EXAM_TOTAL } from '../exam-engine.js';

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

/** 单次考试回顾：得分 + 逐题看对错和解析。 */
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
  const byId = new Map(items.map((it) => [it.id, it]));
  const records = attempt.records ?? [];
  const correctCount = records.filter((r) => r.correct).length;
  const wrongCount = items.length - correctCount;

  const review = items.map((item, i) => {
    const rec = records.find((r) => r.itemId === item.id) ?? {
      selected: [],
      selectedIds: [],
      correctIds: [...(item.correct ?? [])].map((id) => item.options.find((o) => o.id === id)?.letter ?? '').filter(Boolean),
      correct: false,
    };
    const ok = !!rec.correct;
    const chosen = new Set(rec.selectedIds ?? []);
    const correctSet = item.correct ?? new Set();

    const optionsEl = el(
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
    );

    return el(
      'div',
      { class: 'review-item exam-review-item' },
      el('span', { class: `mark ${ok ? 'ok' : 'bad'}` }, ok ? '✓' : '✗'),
      el(
        'div',
        { class: 'body' },
        el('div', { class: 'stem' }, `${i + 1}. ${item.stem}`),
        el(
          'div',
          { class: 'meta' },
          '你的答案 ',
          el('b', {}, rec.selected?.join('') || '—'),
          ' · 正确答案 ',
          el('b', {}, rec.correctIds?.join('') || '—'),
          subjectLabel?.(item.subject) ? ` · ${subjectLabel(item.subject)}` : '',
        ),
        optionsEl,
        item.explain
          ? el(
              'details',
              { class: 'explain' },
              el('summary', {}, '看解析'),
              el('div', { class: 'explain-body' }, item.explain),
            )
          : el('div', { class: 'tiny muted' }, '暂无解析'),
      ),
    );
  });

  return el(
    'div',
    {},
    el(
      'header',
      { class: 'study-head record-head' },
      el(
        'div',
        {},
        el('h1', { class: 'study-title' }, `${paper.name ?? '考试卷'} · 第 ${attemptIndex + 1} 次`),
        el('p', { class: 'sub' }, `${formatTime(attempt.at)} · 用时 ${formatDuration(attempt.durationMs ?? 0)}${attempt.timedOut ? ' · 时间到自动交卷' : ''}`),
      ),
      el('button', { class: 'btn btn-ghost', type: 'button', onClick: () => onBack?.() }, backLabel),
    ),
    el(
      'section',
      { class: 'card result-head exam-result-head' },
      el(
        'div',
        { class: 'exam-score-big' },
        el('b', {}, String(attempt.score ?? 0)),
        el('span', {}, ' / 100 分'),
      ),
      el(
        'div',
        { class: 'result-summary' },
        el('h2', {}, (attempt.score ?? 0) >= 90 ? '稳' : (attempt.score ?? 0) >= 70 ? '还行' : (attempt.score ?? 0) >= 50 ? '还差点意思' : '得再刷一遍'),
        el('p', {}, `答对 ${correctCount} / ${items.length} 题，错 ${Math.max(0, wrongCount)} 题`),
        el('p', {}, `未答 ${Math.max(0, items.length - records.filter((r) => (r.selected ?? []).length > 0).length)} 题`),
      ),
      el(
        'div',
        { class: 'result-actions' },
        el('button', { class: 'btn', type: 'button', onClick: () => onBack?.() }, backLabel),
        el('button', { class: 'btn btn-primary', type: 'button', onClick: () => onRedo?.() }, '再做这张卷子'),
      ),
    ),
    el('div', { class: 'section-title' }, '逐题回顾'),
    el('section', { class: 'card', style: { overflow: 'hidden' } }, review),
  );
}
