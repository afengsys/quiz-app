/**
 * 入口：加载题库 → 首页 → 答题 → 成绩。
 *
 * 视图之间只通过这几个函数往来，不共享 DOM 引用，加新页面时照葫芦画瓢即可。
 */

import { loadBank, loadOutline } from './data-loader.js';
import { QuizSession, pickPool } from './quiz-engine.js';
import { ExamSession, EXAM_DURATION_MS, buildExamPaper } from './exam-engine.js';
import * as store from './storage.js';
import { el } from './ui/dom.js';
import { renderExamSetup } from './ui/exam-setup-view.js';
import { renderExamView } from './ui/exam-view.js';
import { renderPaperRecord, renderExamAttempt } from './ui/exam-record-view.js';
import { renderHome } from './ui/home-view.js';
import { renderQuiz } from './ui/quiz-view.js';
import { renderResult } from './ui/result-view.js';
import { renderStudy } from './ui/study-view.js';
import { renderOutline } from './ui/outline-view.js';
import { renderRecord } from './ui/record-view.js';
import { openDailyPanel } from './ui/daily-view.js';
import { renderSetup } from './ui/setup-view.js';
import { mountWhale } from './ui/whale.js';
import { applyDisplay, openDisplayPanel } from './ui/display-view.js';

const screen = document.getElementById('screen');
const footMeta = document.getElementById('foot-meta');
const footReset = document.getElementById('foot-reset');
const footDisplay = document.getElementById('foot-display');
const whale = mountWhale();

let bank = null;
let outline = null;
let lastConfig = null;
let resumeSource = null;

const BUILD = '11-05 16:00';

applyDisplay();

async function boot() {
  try {
    bank = await loadBank();
  } catch (error) {
    screen.replaceChildren(
      el(
        'div',
        { class: 'empty' },
        el('p', {}, '题库没加载出来。'),
        el('p', { class: 'small' }, String(error.message)),
        el('p', { class: 'small' }, '直接双击 index.html 打不开，要用本地服务器访问（见 README）。'),
      ),
    );
    return;
  }

  try {
    outline = await loadOutline();
  } catch (error) {
    console.warn('大纲没加载出来', error);
  }

  document.body.dataset.build = BUILD;
  if (!document.getElementById('build-stamp')) {
    const stamp = document.createElement('span');
    stamp.id = 'build-stamp';
    stamp.className = 'build-stamp';
    stamp.textContent = BUILD;
    footMeta.parentElement?.appendChild(stamp);
  }
  footMeta.textContent = `共 ${bank.meta.count} 题 · ${(bank.meta.groups ?? []).filter((g) => g.count > 0).map((g) => g.short).join(" · ")}`;
  if (!tryResumeExam()) showHome();
}

const subjectLabel = (id) => bank.meta.subjects.find((s) => s.id === id)?.short ?? id;

function showHome() {
  document.body.classList.remove('quiz-on');
  const state = store.getState();
  screen.replaceChildren(
    renderHome({
      meta: bank.meta,
      state,
      onPractice: showSetup,
      onStudy: showStudy,
      onOutline: showOutline,
      onExam: showExamSetup,
      onOpenRecord: showRecord,
      onOpenPaper: showPaperRecord,
      onOpenDaily: openDailyPanel,
      onImported: showHome,
    }),
  );
}

function showSetup() {
  document.body.classList.remove('quiz-on');
  screen.replaceChildren(
    renderSetup({
      meta: bank.meta,
      questions: bank.questions,
      state: store.getState(),
      onStart: startSession,
      onHome: showHome,
      onShowWbChange: (value) => store.setShowWb(value),
    }),
  );
  window.scrollTo({ top: 0 });
}

function showOutline() {
  document.body.classList.remove('quiz-on');
  if (!outline) {
    screen.replaceChildren(
      el('div', { class: 'empty' }, el('p', {}, '大纲还没加载出来。'), el('p', { class: 'small' }, '刷新一下试试。')),
    );
    return;
  }
  screen.replaceChildren(renderOutline({ outline, onBack: showHome }));
  window.scrollTo({ top: 0 });
}

/** 从「最近记录」点进来，看那一轮的逐题明细 */
function showRecord(entry) {
  document.body.classList.remove('quiz-on');
  screen.replaceChildren(
    renderRecord({
      entry,
      questions: bank.questions,
      subjectLabel: (id) => bank.meta.subjects.find((s) => s.id === id)?.short ?? id,
      onBack: showHome,
      onResume: resumeRound,
    }),
  );
  window.scrollTo({ top: 0 });
}

function showStudy() {
  document.body.classList.remove('quiz-on');
  screen.replaceChildren(
    renderStudy({
      meta: bank.meta,
      questions: bank.questions,
      state: store.getState(),
      onBack: showHome,
    }),
  );
  window.scrollTo({ top: 0 });
}

/** 错题本次数段：1–3 / 3–5 / 5–10 / 10+ */
function inBand(times, band) {
  if (!band || band === 'all') return true;
  if (band === '1-3') return times >= 1 && times < 3;
  if (band === '3-5') return times >= 3 && times < 5;
  if (band === '5-10') return times >= 5 && times < 10;
  if (band === '10+') return times >= 10;
  return true;
}

function startSession(config) {
  lastConfig = config;
  resumeSource = null;
  const base = bank.questions.filter((q) => config.subjects.includes(q.subject));
  let wrongList = [...store.resolveWrongIds(bank.questions)];
  if (config.pool === 'wrong' && config.wbBand && config.wbBand !== 'all') {
    const stats = store.wrongStatMap();
    wrongList = wrongList.filter((id) => inBand(stats[id]?.in ?? 1, config.wbBand));
  }
  const pool = pickPool(base, config.pool, wrongList);
  const session = new QuizSession(pool, {
    shuffleQuestions: config.shuffleQuestions,
    shuffleOptions: config.shuffleOptions,
    limit: config.limit,
  });
  mountQuiz(session);
}

/** 从「最近记录」里接着做上一轮没做完的题 */
function resumeRound(entry) {
  resumeSource = entry?.at ?? null;
  const ids = entry?.ids ?? [];
  const questions = ids.map((id) => bank.questions.find((q) => q.id === id)).filter(Boolean);
  if (questions.length === 0) {
    window.alert('这一轮的题目在题库里找不到了（题库更新过），只能重开一轮。');
    return;
  }
  const session = new QuizSession(questions, {
    shuffleQuestions: false,
    shuffleOptions: false,
    limit: questions.length,
    resumedMs: entry?.durationMs ?? 0,
  });
  const restored = session.restore(entry.answers ?? []);
  session.jumpToFirstTodo();
  lastConfig = {
    pool: entry.mode ?? 'all',
    subjects: [...new Set(questions.map((q) => q.subject))],
    limit: questions.length,
    shuffleQuestions: false,
    shuffleOptions: false,
  };
  mountQuiz(session, restored);
}

function mountQuiz(session, restored = 0) {
  document.body.classList.add('quiz-on');
  screen.replaceChildren(
    renderQuiz({
      session,
      subjectLabel: (id) => bank.meta.subjects.find((s) => s.id === id)?.short,
      wbStats: store.wrongStatMap(),
      wbStatsNow: () => store.wrongStatMap(),
      showWb: store.getShowWb(),
      autoNext: store.getAutoNext(),
      onAutoNextChange: (value) => store.setAutoNext(value),
      onFinish: finishSession,
      onExit: exitSession,
      onAnswered: (verdict) => {
        store.bumpAnswer(verdict.correct);
        store.markAnswer(verdict.itemId, verdict.correct);
        whale.refresh(true);
      },
      restoredCount: restored,
    }),
  );
  whale.refresh();
  window.scrollTo({ top: 0 });
}

function finishSession(session) {
  document.body.classList.remove('quiz-on');
  if (resumeSource != null) {
    store.dropHistory(resumeSource);
    resumeSource = null;
  }
  store.recordResult({
    total: session.total,
    correct: session.correctCount,
    durationMs: session.durationMs,
    mode: lastConfig?.pool ?? 'all',
    answered: session.answeredCount,
    items: session.records,
    ids: session.itemIds,
    answers: [...session.answers.values()],
    setup: lastConfig,
  });

  // 这轮答对的题，从错题本里划掉
  store.clearWrong(session.records.filter((r) => r.correct).map((r) => r.itemId));

  screen.replaceChildren(
    renderResult({
      session,
      onRestart: () => startSession(lastConfig),
      onHome: showHome,
    }),
  );
  whale.refresh();
  window.scrollTo({ top: 0 });
}

/** 做题中途点「返回」：已作答的部分记一条（标成未做完），然后回首页 */
function exitSession(session) {
  document.body.classList.remove('quiz-on');
  if (session.answeredCount > 0 && resumeSource != null) {
    store.dropHistory(resumeSource);
    resumeSource = null;
  }
  if (session.answeredCount > 0) {
    store.recordResult({
      total: session.total,
      correct: session.correctCount,
      durationMs: session.durationMs,
      mode: lastConfig?.pool ?? 'all',
      answered: session.answeredCount,
      partial: !session.isFinished,
      items: session.records,
      ids: session.itemIds,
      answers: [...session.answers.values()],
      setup: lastConfig,
    });
    store.clearWrong(session.records.filter((r) => r.correct).map((r) => r.itemId));
  }
  showHome();
  whale.refresh();
}

/* ---------------- 考试模式 ---------------- */

function showExamSetup() {
  document.body.classList.remove('quiz-on');
  screen.replaceChildren(
    renderExamSetup({
      meta: bank.meta,
      questions: bank.questions,
      onStart: startExam,
      onHome: showHome,
    }),
  );
  window.scrollTo({ top: 0 });
}

function freshPaper(paper) {
  return store.getPaper(paper.id) ?? paper;
}

function startExam(config) {
  const name = store.nextPaperName();
  const built = buildExamPaper({
    meta: bank.meta,
    questions: bank.questions,
    subjects: config.subjects,
    groupShares: config.groupShares,
    shuffleQuestions: config.shuffleQuestions,
    shuffleOptions: config.shuffleOptions,
    name,
  });
  if (!built.ok) {
    window.alert(built.error);
    return;
  }
  const paper = store.createExamPaper(built.paper);
  startExamAttempt(paper);
}

/** 开考（或从记录里再做同一张卷子）：题目与选项顺序完全按卷子来 */
function startExamAttempt(paper, resume = null) {
  const session = new ExamSession(paper, bank.questions, {
    startedAt: resume?.startedAt || Date.now(),
    index: resume?.index ?? 0,
    selections: resume?.answers ?? {},
  });
  mountExam(session, paper);
}

function mountExam(session, paper) {
  document.body.classList.add('quiz-on');
  store.setExamDraft({
    paperId: paper.id,
    startedAt: session.startedAt,
    index: session.index,
    answers: session.exportSelections(),
  });
  screen.replaceChildren(
    renderExamView({
      session,
      paper,
      subjectLabel,
      onProgress: (progress) => {
        store.setExamDraft({
          paperId: paper.id,
          startedAt: session.startedAt,
          index: progress.index,
          answers: progress.answers,
        });
      },
      onSubmit: (finishedSession, meta) => finishExam(finishedSession, paper, meta?.timedOut),
      onAbandon: () => {
        store.clearExamDraft();
        showHome();
      },
    }),
  );
  whale.refresh();
  window.scrollTo({ top: 0 });
}

/** 刷新/重开后还在考：草稿未过期就接着考；已过 2 小时直接按超时交卷 */
function tryResumeExam() {
  const draft = store.getExamDraft();
  if (!draft) return false;
  const paper = store.getPaper(draft.paperId);
  if (!paper) {
    store.clearExamDraft();
    return false;
  }
  const expired = Date.now() >= (draft.startedAt || 0) + EXAM_DURATION_MS;
  const session = new ExamSession(paper, bank.questions, {
    startedAt: draft.startedAt,
    index: draft.index,
    selections: draft.answers,
  });
  if (expired) {
    finishExam(session, paper, true);
  } else {
    mountExam(session, paper);
  }
  return true;
}

function finishExam(session, paper, timedOut) {
  document.body.classList.remove('quiz-on');
  const attempt = session.grade({ timedOut: !!timedOut });
  store.addExamAttempt(paper.id, attempt);
  store.applyExamOutcome(attempt.records);
  store.clearExamDraft();
  whale.refresh();
  const fresh = freshPaper(paper);
  const index = Math.max(0, (fresh.attempts ?? []).length - 1);
  showExamAttempt(fresh, index);
}

function showPaperRecord(paper) {
  const fresh = freshPaper(paper);
  document.body.classList.remove('quiz-on');
  screen.replaceChildren(
    renderPaperRecord({
      paper: fresh,
      subjectLabel,
      onBack: showHome,
      onRedo: () => startExamAttempt(fresh),
      onOpenAttempt: (index) => showExamAttempt(fresh, index),
    }),
  );
  window.scrollTo({ top: 0 });
}

function showExamAttempt(paper, index) {
  const fresh = freshPaper(paper);
  const attempts = fresh.attempts ?? [];
  const attempt = attempts[index];
  if (!attempt) {
    showPaperRecord(fresh);
    return;
  }
  document.body.classList.remove('quiz-on');
  screen.replaceChildren(
    renderExamAttempt({
      paper: fresh,
      attempt,
      attemptIndex: index,
      questions: bank.questions,
      subjectLabel,
      onBack: () => showPaperRecord(fresh),
      onRedo: () => startExamAttempt(fresh),
    }),
  );
  window.scrollTo({ top: 0 });
}

footDisplay?.addEventListener('click', () => openDisplayPanel());

footReset.addEventListener('click', () => {
  if (!window.confirm('清除本机保存的成绩记录和错题本？')) return;
  store.resetAll();
  whale.refresh();
  showHome();
});

boot();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {
      // 局域网 http 下浏览器不允许注册，忽略即可，不影响正常使用
    });
  });
}
