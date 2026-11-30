/**
 * 入口：加载题库 → 首页 → 答题 → 成绩。
 *
 * 视图之间只通过这几个函数往来，不共享 DOM 引用，加新页面时照葫芦画瓢即可。
 */

import { loadBank, loadOutline } from './data-loader.js';
import { QuizSession, pickPool } from './quiz-engine.js';
import * as store from './storage.js';
import { el } from './ui/dom.js';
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
  showHome();
}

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
      onOpenRecord: showRecord,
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
