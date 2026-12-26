/**
 * 考试模式核心：按大类占比抽 100 题组一张卷子，2 小时交卷，交卷后统一判分。
 *
 * 和做题模式的区别：
 * - 卷子抽出来后固定下来（题目与选项顺序都存进卷子），重做同一张卷子时题和选项都不变；
 * - 作答过程中不判对错，交卷时一次性算分；
 * - 满分 100 分（100 题，每题 1 分，多选全对才得分）。
 */

import { shuffle } from './quiz-engine.js';

export const EXAM_TOTAL = 100;
export const EXAM_DURATION_MS = 120 * 60 * 1000;

const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));

/**
 * 校验占比并算出每个大类抽多少题。
 * 占比按 1% = 1 题算（总题量固定 100），必须凑够 100 且不超过选中科目的可用题数。
 */
export function examAllocation({ meta, questions, subjects, groupShares }) {
  const subjectSet = new Set(subjects ?? []);
  if (subjectSet.size === 0) return { ok: false, error: '先勾选至少一个科目。', units: [] };

  const list = (groupShares ?? []).filter((s) => s && Number(s.percent) > 0);
  if (list.length === 0) return { ok: false, error: '先给选中的大类填占比。', units: [] };

  const groups = meta.groups ?? [];
  const subjectGroup = new Map((meta.subjects ?? []).map((s) => [s.id, s.group]));
  const units = [];
  let total = 0;

  for (const share of list) {
    const percent = Number(share.percent);
    if (!Number.isInteger(percent) || percent <= 0) {
      return { ok: false, error: '占比只填 0–100 的整数。', units: [] };
    }
    total += percent;
    const group = groups.find((g) => g.id === share.group);
    const pool = questions.filter(
      (q) => subjectSet.has(q.subject) && subjectGroup.get(q.subject) === share.group,
    );
    units.push({
      group: share.group,
      title: group?.title ?? share.group,
      short: group?.short ?? share.group,
      percent,
      pool: pool.length,
    });
    if (pool.length < percent) {
      return {
        ok: false,
        error: `${group?.title ?? share.group} 按 ${percent}% 要 ${percent} 题，选中的科目里只有 ${pool.length} 题可用。`,
        units,
      };
    }
  }

  if (total !== EXAM_TOTAL) {
    return { ok: false, error: `占比合计 ${total}%，要凑够 100%。`, units };
  }
  return { ok: true, error: '', units };
}

/**
 * 按占比抽题、生成一张新卷子。
 * 返回 { ok, paper } 或 { ok:false, error }。
 */
export function buildExamPaper({
  meta,
  questions,
  subjects,
  groupShares,
  shuffleQuestions = true,
  shuffleOptions = true,
  name = '卷子一',
  rand = Math.random,
}) {
  const check = examAllocation({ meta, questions, subjects, groupShares });
  if (!check.ok) return { ok: false, error: check.error };

  const subjectSet = new Set(subjects ?? []);
  const subjectGroup = new Map((meta.subjects ?? []).map((s) => [s.id, s.group]));
  const picked = [];

  for (const unit of check.units) {
    const pool = questions.filter(
      (q) => subjectSet.has(q.subject) && subjectGroup.get(q.subject) === unit.group,
    );
    picked.push(...shuffle(pool, rand).slice(0, unit.percent));
  }

  if (picked.length !== EXAM_TOTAL) return { ok: false, error: `抽出来的题目不是 ${EXAM_TOTAL} 道。` };

  const ordered = shuffleQuestions ? shuffle(picked, rand) : picked;
  const items = ordered.map((q) => {
    const ids = q.options.map((o) => o.id);
    return { qid: q.id, opts: shuffleOptions ? shuffle(ids, rand) : ids };
  });

  return {
    ok: true,
    paper: {
      id: `exam-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name,
      createdAt: Date.now(),
      subjects: [...subjectSet],
      groupShares: check.units.map((u) => ({
        group: u.group,
        title: u.title,
        short: u.short,
        percent: u.percent,
      })),
      shuffleQuestions: !!shuffleQuestions,
      shuffleOptions: !!shuffleOptions,
      items,
      attempts: [],
    },
  };
}

/** 考试作答会话：只记录选择，不即时判分；交卷时 grade() 一次性出结果。 */
export class ExamSession {
  constructor(paper, questions, options = {}) {
    const byId = new Map((questions ?? []).map((q) => [q.id, q]));

    this.paper = paper;
    this.items = (paper.items ?? []).map((row, i) => {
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
      const order = Array.isArray(row.opts) && row.opts.length
        ? row.opts
        : q.options.map((o) => o.id);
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

    this.total = this.items.length;
    const rawIndex = Number(options.index);
    this.index = Math.min(
      Math.max(Number.isInteger(rawIndex) ? rawIndex : 0, 0),
      Math.max(0, this.total - 1),
    );

    this.selections = new Map();
    if (options.selections && typeof options.selections === 'object') {
      for (const [qid, ids] of Object.entries(options.selections)) {
        if (Array.isArray(ids) && ids.length) this.selections.set(qid, new Set(ids.filter((x) => typeof x === 'string')));
      }
    }

    this.startedAt = Number(options.startedAt) > 0 ? Number(options.startedAt) : Date.now();
    this.deadline = this.startedAt + EXAM_DURATION_MS;
    this.finishedAt = null;
    this.timedOut = false;
    this.records = [];
  }

  get current() {
    return this.items[this.index] ?? null;
  }

  get isLast() {
    return this.index >= this.total - 1;
  }

  get answeredCount() {
    let n = 0;
    for (const set of this.selections.values()) if (set && set.size) n += 1;
    return n;
  }

  get remainingMs() {
    return Math.max(0, this.deadline - Date.now());
  }

  get elapsedMs() {
    return Math.max(0, (this.finishedAt ?? Date.now()) - this.startedAt);
  }

  get correctCount() {
    return this.records.filter((r) => r.correct).length;
  }

  get percent() {
    if (!this.total) return 0;
    return Math.round((this.correctCount / this.total) * 100);
  }

  get itemIds() {
    return this.items.map((item) => item.id);
  }

  hasAnswer(qid) {
    const set = this.selections.get(qid);
    return !!(set && set.size);
  }

  selectedFor(qid) {
    return this.selections.get(qid) ?? new Set();
  }

  /** 答题卡格子状态：考试里用 'ok' 表示已答（不显示对错） */
  stateOf(i) {
    const item = this.items[i];
    return item && this.hasAnswer(item.id) ? 'ok' : 'todo';
  }

  goTo(i) {
    if (!Number.isInteger(i) || i < 0 || i >= this.total || i === this.index) return false;
    this.index = i;
    return true;
  }

  /** 选 / 取消选一个选项；单选会覆盖，多选可叠加，空选择等于没答 */
  select(optionId) {
    const q = this.current;
    if (!q || !q.options.some((o) => o.id === optionId)) return;
    let set = this.selections.get(q.id);
    if (!set) {
      set = new Set();
      this.selections.set(q.id, set);
    }
    if (q.type === 'single') {
      set.clear();
      set.add(optionId);
    } else if (set.has(optionId)) {
      set.delete(optionId);
    } else {
      set.add(optionId);
    }
    if (set.size === 0) this.selections.delete(q.id);
  }

  /** 导出当前选择，供断点续考用 */
  exportSelections() {
    const out = {};
    for (const [qid, set] of this.selections) {
      if (set && set.size) out[qid] = [...set];
    }
    return out;
  }

  /** 交卷判分：返回一份可直接存进卷子的作答记录 */
  grade({ timedOut = false, now = Date.now() } = {}) {
    const at = timedOut ? Math.min(now, this.deadline) : now;
    const records = this.items.map((q) => {
      const set = this.selectedFor(q.id);
      const selected = q.options.filter((o) => set.has(o.id)).map((o) => o.letter).sort();
      const correctIds = q.options.filter((o) => q.correct.has(o.id)).map((o) => o.letter).sort();
      return {
        itemId: q.id,
        selected,
        selectedIds: q.options.filter((o) => set.has(o.id)).map((o) => o.id),
        correctIds,
        correct: set.size > 0 && sameSet(set, q.correct),
      };
    });
    this.records = records;
    this.finishedAt = at;
    this.timedOut = !!timedOut;
    const score = records.filter((r) => r.correct).length;
    return {
      at,
      startedAt: this.startedAt,
      durationMs: Math.max(0, at - this.startedAt),
      score,
      correct: score,
      total: this.total,
      answered: this.answeredCount,
      timedOut: !!timedOut,
      records,
    };
  }
}
