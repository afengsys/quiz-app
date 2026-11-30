/**
 * 出题 / 判分的核心逻辑。
 *
 * 这里不碰 DOM、不碰 localStorage，只做纯数据变换，方便以后单测、
 * 或者把同一套逻辑搬去小程序 / 命令行。
 */

/** Fisher–Yates 洗牌，返回新数组（不改原数组）。 */
export function shuffle(list, rand = Math.random) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** 从题库里按范围挑题。wrongIds 用于「错题本」。 */
export function pickPool(questions, pool, wrongIds = []) {
  switch (pool) {
    case 'single':
      return questions.filter((q) => q.type === 'single');
    case 'multiple':
      return questions.filter((q) => q.type === 'multiple');
    case 'wrong': {
      const wanted = new Set(wrongIds);
      return questions.filter((q) => wanted.has(q.id));
    }
    default:
      return questions.slice();
  }
}

const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));

export class QuizSession {
  /**
   * @param {Array} questions 原始题目（data/questions.json 里的结构）
   * @param {object} options
   * @param {boolean} [options.shuffleQuestions=true] 打乱题目顺序
   * @param {boolean} [options.shuffleOptions=false]  打乱选项顺序（答案会跟着重新标号）
   * @param {number}  [options.limit=Infinity]        抽取题量
   * @param {Function}[options.rand=Math.random]      注入随机源，方便测试
   */
  constructor(questions, options = {}) {
    const {
      shuffleQuestions = true,
      shuffleOptions = false,
      limit = Infinity,
      rand = Math.random,
    } = options;

    this.rand = rand;
    this.shuffleOptions = shuffleOptions;

    let list = shuffleQuestions ? shuffle(questions, rand) : questions.slice();
    if (Number.isFinite(limit)) list = list.slice(0, limit);

    this.items = list.map((q) => this.#prepare(q));
    /** 按顺序记下每次提交，供结果页回顾 */
    this.records = [];
    /** itemId -> 该题的结果，支持跳回已答的题 */
    this.answers = new Map();
    this.index = 0;
    this.selected = new Set();
    this.submitted = false;
    this.verdict = null;
    this.startedAt = Date.now();
    this.resumedMs = Number(options.resumedMs) > 0 ? Number(options.resumedMs) : 0;
    this.finishedAt = null;
  }

  /** 能不能跳到第 i 题（0 起） */
  canGoTo(i) {
    return Number.isInteger(i) && i >= 0 && i < this.total;
  }

  /**
   * 跳到任意一题；已答过的题会把判定结果一并恢复，
   * 没答过的题清空选择。返回是否跳转成功。
   */
  goTo(i) {
    if (!this.canGoTo(i) || i === this.index) return this.canGoTo(i);
    this.index = i;
    const question = this.current;
    const record = this.answers.get(question.id);
    if (record) {
      this.submitted = true;
      this.selected = new Set(
        question.options.filter((o) => record.selected.includes(o.letter)).map((o) => o.id),
      );
      this.verdict = {
        correct: record.correct,
        correctLetters: record.correctIds.join(''),
        pickedLetters: record.selected.join(''),
      };
    } else {
      this.submitted = false;
      this.selected = new Set();
      this.verdict = null;
    }
    return true;
  }

  /** 某一题的作答状态：'ok' | 'bad' | 'todo' */
  stateOf(i) {
    const item = this.items[i];
    if (!item) return 'todo';
    const record = this.answers.get(item.id);
    if (!record) return 'todo';
    return record.correct ? 'ok' : 'bad';
  }

  #prepare(question) {
    const base = question.options.map((o) => ({ id: o.id, text: o.text }));
    const options = this.shuffleOptions ? shuffle(base, this.rand) : base;
    return {
      id: question.id,
      no: question.no,
      subject: question.subject,
      type: question.type,
      stem: question.stem,
      explain: question.explain || '',
      options: options.map((o, i) => ({ ...o, letter: String.fromCharCode(65 + i) })),
      correct: new Set(question.correct),
    };
  }

  get total() {
    return this.items.length;
  }

  get current() {
    return this.items[this.index] ?? null;
  }

  get isLast() {
    return this.index >= this.total - 1;
  }

  get answeredCount() {
    return this.answers.size;
  }

  get allAnswered() {
    return this.answers.size >= this.total;
  }

  get isFinished() {
    return this.allAnswered;
  }

  get correctCount() {
    return [...this.answers.values()].filter((r) => r.correct).length;
  }

  get percent() {
    if (this.total === 0) return 0;
    return Math.round((this.correctCount / this.total) * 100);
  }

  get elapsedMs() {
    return this.resumedMs + (this.finishedAt ?? Date.now()) - this.startedAt;
  }

  get durationMs() {
    return this.elapsedMs;
  }

  get failedIds() {
    return [...this.answers.values()].filter((r) => !r.correct).map((r) => r.itemId);
  }

  /** 本轮题目顺序（保存/恢复用） */
  get itemIds() {
    return this.items.map((item) => item.id);
  }

  /**
   * 把上一轮存下来的作答装回本轮（用于「接着做」）。
   * 只认能对上的题：题型、选项变了就跳过，不硬塞。
   */
  restore(saved = []) {
    const byId = new Map(this.items.map((item) => [item.id, item]));
    let restored = 0;
    for (const row of saved) {
      const item = row?.itemId ? byId.get(row.itemId) : null;
      if (!item) continue;
      const selected = (row.selectedIds ?? []).filter((id) => item.options.some((o) => o.id === id));
      if (selected.length === 0) continue;
      const letters = (ids) =>
        item.options
          .filter((o) => ids.includes(o.id))
          .map((o) => o.letter)
          .sort();
      const record = {
        itemId: item.id,
        selected: letters(selected),
        correctIds: letters([...item.correct]),
        correct: Boolean(row.correct),
        selectedIds: selected,
      };
      this.answers.set(item.id, record);
      this.records.push(record);
      restored += 1;
    }
    this.records.sort((a, b) => this.itemIds.indexOf(a.itemId) - this.itemIds.indexOf(b.itemId));
    this.syncCurrent();
    return restored;
  }

  /** 把当前题的状态对齐到 answers（恢复后或跳题后调用） */
  syncCurrent() {
    const question = this.current;
    if (!question) return;
    const record = this.answers.get(question.id);
    if (record) {
      this.submitted = true;
      this.verdict = {
        correct: record.correct,
        correctLetters: record.correctIds.join(''),
        pickedLetters: record.selected.join(''),
      };
      this.selected = new Set(
        question.options.filter((o) => record.selected.includes(o.letter)).map((o) => o.id),
      );
    } else {
      this.submitted = false;
      this.verdict = null;
      this.selected = new Set();
    }
  }

  /** 跳到第一道还没答的题，没有就停在当前 */
  jumpToFirstTodo() {
    const i = this.items.findIndex((item) => !this.answers.has(item.id));
    if (i >= 0 && i !== this.index) this.goTo(i);
    this.syncCurrent();
    return i;
  }

  /** 选中 / 取消选中一个选项。单选会覆盖，多选可叠加。 */
  toggle(optionId) {
    if (this.submitted) return;
    const question = this.current;
    if (!question) return;
    if (question.type === 'single') {
      this.selected = new Set([optionId]);
    } else if (this.selected.has(optionId)) {
      this.selected.delete(optionId);
    } else {
      this.selected.add(optionId);
    }
  }

  /** 键盘快捷选择：按字母 A/B/C/D 或数字 1/2/3/4。 */
  toggleByLetter(letter) {
    const question = this.current;
    if (!question || this.submitted) return;
    const target = question.options.find(
      (o) => o.letter === letter || String(question.options.indexOf(o) + 1) === letter,
    );
    if (target) this.toggle(target.id);
  }

  /** 提交本题，返回判定结果；重复调用返回上一次结果。 */
  submit() {
    if (this.submitted) return this.verdict;
    const question = this.current;
    if (!question || this.selected.size === 0) return null;

    const correct = sameSet(this.selected, question.correct);
    const record = {
      itemId: question.id,
      selected: question.options
        .filter((o) => this.selected.has(o.id))
        .map((o) => o.letter)
        .sort(),
      selectedIds: question.options.filter((o) => this.selected.has(o.id)).map((o) => o.id),
      correctIds: question.options
        .filter((o) => question.correct.has(o.id))
        .map((o) => o.letter)
        .sort(),
      correct,
    };
    this.records.push(record);
    this.answers.set(question.id, record);
    this.submitted = true;
    this.verdict = {
      correct,
      correctLetters: this.#correctLetters(question),
      pickedLetters: record.selected.join(''),
    };
    return this.verdict;
  }

  /** 下一题；最后一题之后，若还有没答的就跳过去，否则标记结束。 */
  next() {
    if (!this.submitted) return false;
    if (!this.isLast) return this.goTo(this.index + 1);
    const firstTodo = this.items.findIndex((q) => !this.answers.has(q.id));
    if (firstTodo >= 0) return this.goTo(firstTodo);
    this.finishedAt = Date.now();
    return false;
  }

  #correctLetters(question) {
    return question.options
      .filter((o) => question.correct.has(o.id))
      .map((o) => o.letter)
      .sort()
      .join('');
  }
}
