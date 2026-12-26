/** 考试模式设置页：自由勾选大类和科目，按大类设占比（1% = 1 题），固定 100 题 / 100 分 / 120 分钟。 */

import { el } from './dom.js';
import { examAllocation, EXAM_TOTAL } from '../exam-engine.js';

function equalize(ids) {
  const next = {};
  const n = ids.length;
  if (!n) return next;
  const base = Math.floor(100 / n);
  let rest = 100 - base * n;
  ids.forEach((id, i) => {
    next[id] = base + (i < rest ? 1 : 0);
  });
  return next;
}

export function renderExamSetup({ meta, questions, onStart, onHome }) {
  const groupList = (meta.groups ?? []).filter((g) => g.count > 0 && (g.subjects ?? []).length);
  const subjectGroup = new Map((meta.subjects ?? []).map((s) => [s.id, s.group]));

  const selected = new Set();
  let shares = {};
  let shuffleOptions = true;
  let shuffleQuestions = true;

  const activeIds = () => groupList.filter((g) => g.subjects.some((id) => selected.has(id))).map((g) => g.id);
  const activeGroups = () => groupList.filter((g) => g.subjects.some((id) => selected.has(id)));

  function poolSize(group) {
    return questions.filter((q) => selected.has(q.subject) && subjectGroup.get(q.subject) === group.id).length;
  }

  /** 大类勾选集合变了才重新平分占比；只在同一大类里加减科目时保留用户填的占比 */
  function selectionChanged() {
    const ids = activeIds();
    const prevIds = Object.keys(shares);
    const sameSet = ids.length === prevIds.length && ids.every((id) => prevIds.includes(id));
    if (!sameSet) shares = equalize(ids);
    else shares = Object.fromEntries(ids.map((id) => [id, shares[id] ?? 0]));
    paintGroups();
    paintShares();
    updateHint();
  }

  // ---- 大类 + 科目（可以跨大类任选） ----
  const groupsBox = el('div', { class: 'exam-groups' });

  function paintGroups() {
    const rows = groupList.map((group) => {
      const subjects = group.subjects;
      const picked = subjects.filter((id) => selected.has(id)).length;
      const all = picked === subjects.length && picked > 0;
      const some = picked > 0 && !all;

      const cb = el('input', { type: 'checkbox' });
      cb.checked = all;
      cb.indeterminate = some;
      cb.addEventListener('change', () => {
        if (cb.checked) for (const id of subjects) selected.add(id);
        else for (const id of subjects) selected.delete(id);
        selectionChanged();
      });

      const head = el(
        'label',
        { class: 'exam-group-head' },
        cb,
        el('span', { class: 'exam-group-name' }, group.title),
        el('span', { class: 'muted small' }, `${group.count} 题`),
      );

      const chips = el(
        'div',
        { class: 'segmented subject-chips' },
        ...subjects.map((subjectId) => {
          const subject = (meta.subjects ?? []).find((s) => s.id === subjectId);
          if (!subject) return null;
          const on = selected.has(subjectId);
          return el(
            'button',
            {
              type: 'button',
              'aria-pressed': String(on),
              title: `${subject.title}（共 ${subject.count} 题）`,
              onClick: () => {
                if (on) selected.delete(subjectId);
                else selected.add(subjectId);
                selectionChanged();
              },
            },
            `${subject.short} · ${subject.count}`,
          );
        }),
      );

      return el('div', { class: 'exam-group' }, head, chips);
    });
    groupsBox.replaceChildren(...rows);
  }

  // ---- 大类占比 ----
  const shareRowsEl = el('div');
  const sumEl = el('span', { class: 'exam-sum' }, '合计 0%');
  const avgBtn = el(
    'button',
    {
      class: 'btn btn-ghost btn-mini',
      type: 'button',
      onClick: () => {
        shares = equalize(activeIds());
        paintShares();
        updateHint();
      },
    },
    '平均分配',
  );
  const shareFoot = el('div', { class: 'exam-share-foot' }, sumEl, avgBtn);
  const shareNote = el(
    'p',
    { class: 'field-note' },
    `共 ${EXAM_TOTAL} 题、满分 100 分，占比 1% 就是 1 题；各大类合计必须等于 100%。`,
  );
  const shareField = el(
    'div',
    { class: 'field' },
    el('label', {}, '大类题目占比'),
    shareRowsEl,
    shareFoot,
    shareNote,
  );

  function paintShares() {
    const groups = activeGroups();
    if (groups.length === 0) {
      shareRowsEl.replaceChildren(el('p', { class: 'field-note' }, '先勾选科目，再填占比。'));
      shareFoot.hidden = true;
      return;
    }
    shareFoot.hidden = false;
    const rows = groups.map((group) => {
      const input = el('input', {
        class: 'limit-input exam-share-input',
        type: 'number',
        min: '0',
        max: '100',
        step: '1',
        inputmode: 'numeric',
        value: String(shares[group.id] ?? 0),
        'aria-label': `${group.title}占比`,
      });
      const approx = el('span', { class: 'tiny muted' });
      const avail = el('span', { class: 'tiny muted' }, `可选科目共 ${poolSize(group)} 题`);
      input.addEventListener('input', () => {
        let n = Math.floor(Number(input.value));
        if (!Number.isFinite(n)) n = 0;
        n = Math.min(100, Math.max(0, n));
        shares[group.id] = n;
        approx.textContent = `≈ ${n} 题`;
        updateHint();
      });
      const paintApprox = () => {
        const n = Number(shares[group.id] ?? 0);
        approx.textContent = `≈ ${n} 题`;
      };
      paintApprox();
      return el(
        'div',
        { class: 'exam-share-row' },
        el('span', { class: 'exam-share-name' }, group.title),
        input,
        el('span', { class: 'exam-share-pct' }, '%'),
        approx,
        avail,
      );
    });
    shareRowsEl.replaceChildren(...rows);
  }

  // ---- 固定规则 + 打乱开关 ----
  const optBox = el('input', { type: 'checkbox' });
  optBox.checked = shuffleOptions;
  optBox.addEventListener('change', () => {
    shuffleOptions = optBox.checked;
    updateHint();
  });

  const qBox = el('input', { type: 'checkbox' });
  qBox.checked = shuffleQuestions;
  qBox.addEventListener('change', () => {
    shuffleQuestions = qBox.checked;
    updateHint();
  });

  const hint = el('div', { class: 'hint' }, '');
  const startBtn = el('button', { class: 'btn btn-primary', type: 'button' }, '开始考试');
  startBtn.addEventListener('click', () => {
    if (selected.size === 0) return;
    const groupShares = activeGroups().map((g) => ({ group: g.id, percent: shares[g.id] ?? 0 }));
    const check = examAllocation({
      meta,
      questions,
      subjects: [...selected],
      groupShares,
    });
    if (!check.ok) return;
    onStart?.({
      subjects: [...selected],
      groupShares,
      shuffleQuestions,
      shuffleOptions,
    });
  });

  function updateHint() {
    const groupShares = activeGroups().map((g) => ({ group: g.id, percent: shares[g.id] ?? 0 }));
    const sum = groupShares.reduce((acc, s) => acc + (Number.isFinite(Number(s.percent)) ? Number(s.percent) : 0), 0);
    sumEl.textContent = `合计 ${sum}%`;
    sumEl.classList.toggle('bad', sum !== 100);

    if (selected.size === 0) {
      hint.textContent = '先勾选要考的科目；大类可以自由多选。';
      startBtn.disabled = true;
      return;
    }
    const check = examAllocation({
      meta,
      questions,
      subjects: [...selected],
      groupShares,
    });
    if (!check.ok) {
      hint.textContent = check.error;
      startBtn.disabled = true;
      return;
    }
    hint.textContent = `已选 ${selected.size} 科 · 本次 ${EXAM_TOTAL} 题 · 满分 100 分 · 时间 120 分钟`;
    startBtn.disabled = false;
  }

  paintGroups();
  paintShares();
  updateHint();

  return el(
    'div',
    {},
    el(
      'header',
      { class: 'study-head' },
      el(
        'div',
        {},
        el('h1', { class: 'study-title' }, '考试模式'),
        el('p', { class: 'sub' }, '选大类和科目，给每个大类分占比；100 题、满分 100 分、120 分钟，交卷后统一出答案。'),
      ),
      el('button', { class: 'btn btn-ghost', type: 'button', onClick: () => onHome?.() }, '← 返回'),
    ),
    el(
      'section',
      { class: 'card panel' },
      el(
        'div',
        { class: 'field' },
        el('label', {}, '科目（可跨大类自由多选）'),
        groupsBox,
      ),
      shareField,
      el(
        'p',
        { class: 'field-note exam-fixed-note' },
        `固定规则：${EXAM_TOTAL} 题 · 满分 100 分（每题 1 分，多选全对才得分）· 120 分钟 · 时间到自动交卷。`,
      ),
      el(
        'label',
        { class: 'checkline' },
        optBox,
        '打乱选项顺序',
        el('small', {}, '出卷时把每道题的 ABCD 重新排好，重做同一张卷子时顺序不变'),
      ),
      el(
        'label',
        { class: 'checkline' },
        qBox,
        '打乱题目顺序',
        el('small', {}, '100 道题的先后顺序随机'),
      ),
      el('div', { class: 'start-row' }, hint, startBtn),
    ),
  );
}
