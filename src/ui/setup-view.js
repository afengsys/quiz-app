/** 做题模式的设置页：先勾科目，再定题型/题量，最后确认开始。 */

import { resolveWrongIds, wrongStatMap, favIds, folderIds, listFolders } from '../storage.js';
import { el } from './dom.js';

const POOLS = [
  { id: 'all', label: '全部题型' },
  { id: 'single', label: '只做单选' },
  { id: 'multiple', label: '只做多选' },
  { id: 'wrong', label: '错题本' },
  { id: 'fav', label: '收藏本' },
];

/** 按「进错题本的次数」再筛一层，用来重做反复错的题 */
const WB_BANDS = [
  { id: 'all', label: '全部次数' },
  { id: '1-3', label: '1–3 次' },
  { id: '3-5', label: '3–5 次' },
  { id: '5-10', label: '5–10 次' },
  { id: '10+', label: '10 次以上' },
];

function inBand(times, band) {
  if (band === 'all') return true;
  if (band === '1-3') return times >= 1 && times < 3;
  if (band === '3-5') return times >= 3 && times < 5;
  if (band === '5-10') return times >= 5 && times < 10;
  if (band === '10+') return times >= 10;
  return true;
}

const LIMITS = [
  { id: 10, label: '10 题' },
  { id: 20, label: '20 题' },
  { id: 50, label: '50 题' },
  { id: 'all', label: '全部' },
  { id: 'custom', label: '自定义' },
];

export function renderSetup({ meta, questions, state, onStart, onHome, onShowWbChange }) {
  const wrongIds = resolveWrongIds(questions, state);
  const wbStats = wrongStatMap(state);

  // 默认一个科目都不勾：先进页面先看「马克思主义理论」的科目，点哪个勾哪个
  const DEFAULT_GROUP = 'marx';
  const groupList = meta.groups ?? [];
  let activeGroup = groupList.some((g) => g.id === DEFAULT_GROUP)
    ? DEFAULT_GROUP
    : (groupList[0]?.id ?? DEFAULT_GROUP);
  const selected = new Set();

  const config = {
    pool: 'all',
    wbBand: 'all',
    limit: 20,
    custom: 30,
    shuffleQuestions: true,
    showWb: !!state?.settings?.showWb,
    shuffleOptions: false,
    // 题号区间（只有单选一个科目时可用）
    from: '',
    to: '',
    // 收藏本里再按夹子筛（空 = 全部收藏）
    folder: '',
  };

  /** 题号区间是否可用：只勾了一个科目才放开 */
  function rangeActive() {
    return selected.size === 1;
  }

  function rangeOf() {
    if (!rangeActive()) return null;
    const from = Math.floor(Number(config.from));
    const to = Math.floor(Number(config.to));
    const hasFrom = Number.isFinite(from) && from > 0;
    const hasTo = Number.isFinite(to) && to > 0;
    if (!hasFrom && !hasTo) return null;
    return { from: hasFrom ? from : null, to: hasTo ? to : null };
  }

  /** 当前选中的科目里、符合题型范围的题 */
  function candidates() {
    let base = questions.filter((q) => selected.has(q.subject));
    if (config.pool === 'fav') {
      const fav = favIds(state);
      base = base.filter((q) => fav.has(q.id));
      if (config.folder) {
        const inside = folderIds(config.folder, state);
        base = base.filter((q) => inside.has(q.id));
      }
    } else if (config.pool === 'single') {
      base = base.filter((q) => q.type === 'single');
    } else if (config.pool === 'multiple') {
      base = base.filter((q) => q.type === 'multiple');
    } else if (config.pool === 'wrong') {
      base = base.filter((q) => {
        if (!wrongIds.has(q.id)) return false;
        const times = wbStats[q.id]?.in ?? 1;
        return inBand(times, config.wbBand);
      });
    }
    const range = rangeOf();
    if (range) {
      base = base.filter((q) => (range.from == null || q.no >= range.from) && (range.to == null || q.no <= range.to));
    }
    return base;
  }

  /** 实际会抽多少题；自定义数量超过候选时按候选数算 */
  function effectiveLimit(pool) {
    if (config.limit === 'all') return pool;
    if (config.limit === 'custom') {
      const n = Math.floor(Number(config.custom));
      if (!Number.isFinite(n) || n <= 0) return pool;
      return Math.min(n, pool);
    }
    return Math.min(Number(config.limit), pool);
  }

  const hint = el('div', { class: 'hint' }, '');
  const startBtn = el('button', { class: 'btn btn-primary', type: 'button' }, '确认开始答题');
  startBtn.addEventListener('click', () => {
    if (selected.size === 0) return;
    const pool = candidates().length;
    if (pool === 0) return;
    const range = rangeOf();
    onStart?.({
      ...config,
      subjects: [...selected],
      limit: effectiveLimit(pool),
      from: range?.from ?? null,
      to: range?.to ?? null,
    });
  });

  function updateHint() {
    if (selected.size === 0) {
      hint.textContent = '先在上面勾选要刷的科目（点大类可切换科目列表，点两次大类是全选/全不选）。';
      startBtn.disabled = true;
      return;
    }
    const list = candidates();
    if (list.length === 0) {
      if (config.pool === 'wrong') {
        hint.textContent =
          config.wbBand === 'all'
            ? '选的科目里还没有错题（做错一题就会进本子）。'
            : '这个次数段里没有题，换一段或选「全部次数」。';
      } else if (config.pool === 'fav') {
        hint.textContent = config.folder
          ? '这个收藏夹里还没有题，换「全部收藏」或者先往夹子里加题。'
          : '选的科目里还没有收藏（点题目右边的「收藏」就会进来）。';
      } else if (rangeOf()) {
        const r = rangeOf();
        hint.textContent = `第 ${r.from ?? '…'}–${r.to ?? '…'} 题里没有题目，改一下区间。`;
      } else {
        hint.textContent = '这个范围没有题目，换个科目或题型试试。';
      }
      startBtn.disabled = true;
      return;
    }
    const n = effectiveLimit(list.length);
    const bandLabel = WB_BANDS.find((b) => b.id === config.wbBand)?.label ?? '全部次数';
    let scope = `${list.length} 题`;
    if (config.pool === 'wrong') scope = `错题本（${bandLabel}）里 ${list.length} 题`;
    else if (config.pool === 'fav') scope = `${config.folder ? '收藏夹' : '收藏本'}里 ${list.length} 题`;
    hint.textContent = `本次 ${n} 题 · ${scope}里抽 · ${
      config.shuffleQuestions ? '顺序随机' : '按题库顺序'
    } · ${config.shuffleOptions ? '选项也打乱' : '选项固定'}`;
    startBtn.disabled = false;
  }

  /** 大类 → 科目：先勾大类，下面才列出这一类里有题库的科目 */
  const groupRow = el('div', { class: 'segmented' });
  const subjectRow = el('div', { class: 'segmented subject-chips' });
  const subjectField = el(
    'div',
    { class: 'field subject-field' },
    el('label', {}, '科目'),
    subjectRow,
  );
  const noteEl = el('p', { class: 'field-note', hidden: true }, '');

  function activeGroupObj() {
    return groupList.find((g) => g.id === activeGroup) ?? groupList[0] ?? null;
  }

  function paintSubjects() {
    const group = activeGroupObj();
    if (!group || group.subjects.length === 0) {
      subjectField.hidden = true;
      subjectRow.replaceChildren();
      return;
    }
    subjectField.hidden = false;
    const chips = [];
    for (const subject of meta.subjects.filter((s) => s.group === group.id)) {
      const on = selected.has(subject.id);
      chips.push(
        el(
          'button',
          {
            type: 'button',
            'aria-pressed': String(on),
            title: `${subject.title}（共 ${subject.count} 题）`,
            onClick: () => {
              if (on) selected.delete(subject.id);
              else selected.add(subject.id);
              paintAll();
            },
          },
          `${subject.short} · ${subject.count}`,
        ),
      );
    }
    subjectRow.replaceChildren(...chips);
  }

  function paintGroups() {
    groupRow.replaceChildren(
      ...groupList.map((group) => {
        const active = group.id === activeGroup;
        const empty = group.subjects.length === 0;
        const picked = group.subjects.filter((id) => selected.has(id)).length;
        const label = empty
          ? group.title
          : `${group.title} · ${group.count}${active && picked ? `（已选 ${picked}）` : ''}`;
        const btn = el('button', { type: 'button', 'aria-pressed': String(active) }, label);
        if (empty) btn.title = '这个大类的题库还没加';
        btn.addEventListener('click', () => {
          if (empty) {
            noteEl.hidden = false;
            noteEl.textContent = `${group.title}的题库还没加进来，先把已有的大类练熟。`;
            return;
          }
          if (active) {
            // 点已激活的大类：整类全选 / 全不选
            const allOn = group.subjects.every((id) => selected.has(id));
            for (const id of group.subjects) {
              if (allOn) selected.delete(id);
              else selected.add(id);
            }
          } else {
            // 切到另一个大类：科目列表换过去，勾选清空，避免跨大类混选
            activeGroup = group.id;
            selected.clear();
          }
          noteEl.hidden = true;
          paintAll();
        });
        return btn;
      }),
    );
  }

  function paintAll() {
    paintGroups();
    paintSubjects();
    syncFields();
    updateHint();
  }

  function segmented(options, currentId, onPick, disabledIds = []) {
    const group = el('div', { class: 'segmented' });
    for (const option of options) {
      const btn = el('button', { type: 'button', 'aria-pressed': String(option.id === currentId) }, option.label);
      if (disabledIds.includes(option.id)) {
        btn.disabled = true;
        btn.title = '错题本还是空的';
      }
      btn.addEventListener('click', () => {
        onPick(option.id);
        for (const child of group.children) child.setAttribute('aria-pressed', 'false');
        btn.setAttribute('aria-pressed', 'true');
        updateHint();
      });
      group.appendChild(btn);
    }
    return group;
  }

  const customInput = el('input', {
    class: 'limit-input',
    type: 'number',
    min: '1',
    step: '1',
    inputmode: 'numeric',
    value: String(config.custom),
    'aria-label': '自定义题目数量',
    onInput: (e) => {
      const n = Math.floor(Number(e.target.value));
      config.custom = Number.isFinite(n) && n > 0 ? n : 0;
      updateHint();
    },
  });
  const customWrap = el('label', { class: 'limit-custom', hidden: true }, customInput, el('span', {}, '题'));

  const bandRow = segmented(WB_BANDS, config.wbBand, (id) => {
    config.wbBand = id;
  });
  const wbField = el('div', { class: 'field', hidden: true }, el('label', {}, '进入错题本次数'), bandRow);

  // 题号区间：只勾了一个科目时才出现（用户要求）
  const rangeFrom = el('input', {
    class: 'limit-input',
    type: 'number',
    min: '1',
    step: '1',
    inputmode: 'numeric',
    placeholder: '起',
    'aria-label': '起始题号',
    onInput: (e) => {
      config.from = e.target.value;
      updateHint();
    },
  });
  const rangeTo = el('input', {
    class: 'limit-input',
    type: 'number',
    min: '1',
    step: '1',
    inputmode: 'numeric',
    placeholder: '止',
    'aria-label': '结束题号',
    onInput: (e) => {
      config.to = e.target.value;
      updateHint();
    },
  });
  const rangeField = el(
    'div',
    { class: 'field', hidden: true },
    el('label', {}, '题号区间'),
    el('div', { class: 'range-row' }, rangeFrom, el('span', { class: 'range-sep' }, '—'), rangeTo),
    el('p', { class: 'field-note' }, '只勾一个科目时可用，不填就是不限。'),
  );

  // 收藏本 → 按收藏夹再筛一层
  const folderRow = el('div', { class: 'segmented' });
  const folderField = el('div', { class: 'field', hidden: true }, el('label', {}, '收藏夹'), folderRow);

  function paintFolders() {
    const current = config.folder;
    const chips = [
      el(
        'button',
        {
          type: 'button',
          'aria-pressed': String(!current),
          onClick: () => {
            config.folder = '';
            paintFolders();
            updateHint();
          },
        },
        '全部收藏',
      ),
    ];
    for (const f of listFolders(state)) {
      chips.push(
        el(
          'button',
          {
            type: 'button',
            'aria-pressed': String(current === f.id),
            title: `${f.name}（${f.items.length} 题）`,
            onClick: () => {
              config.folder = f.id;
              paintFolders();
              updateHint();
            },
          },
          `${f.name} · ${f.items.length}`,
        ),
      );
    }
    folderRow.replaceChildren(...chips);
  }

  /** 切换题型后，把下面几栏该露的露、该收的收 */
  function syncFields() {
    wbField.hidden = config.pool !== 'wrong';
    folderField.hidden = config.pool !== 'fav';
    rangeField.hidden = !rangeActive();
    if (config.pool !== 'fav') config.folder = '';
    if (config.pool === 'fav') paintFolders();
  }

  paintAll();

  return el(
    'div',
    {},
    el(
      'header',
      { class: 'study-head' },
      el(
        'div',
        {},
        el('h1', { class: 'study-title' }, '做题模式'),
        el('p', { class: 'sub' }, '先说要练哪几科，再定题型和题量，最后确认。'),
      ),
      el('button', { class: 'btn btn-ghost', type: 'button', onClick: () => onHome?.() }, '← 返回'),
    ),

    el(
      'section',
      { class: 'card panel' },
      el(
        'div',
        { class: 'field' },
        el('label', {}, '大类（可多选）'),
        groupRow,
        noteEl,
      ),
      subjectField,
      rangeField,
      el(
        'div',
        { class: 'field' },
        el('label', {}, '题型范围'),
        segmented(POOLS, config.pool, (id) => {
          config.pool = id;
          syncFields();
        }),
      ),
      wbField,
      folderField,
      el(
        'div',
        { class: 'field' },
        el('label', {}, '题目数量'),
        el(
          'div',
          { class: 'limit-row' },
          segmented(LIMITS, config.limit, (id) => {
            config.limit = id;
            customWrap.hidden = id !== 'custom';
            if (id === 'custom') requestAnimationFrame(() => customInput.focus());
          }),
          customWrap,
        ),
      ),
      el(
        'label',
        { class: 'checkline' },
        el('input', {
          type: 'checkbox',
          checked: config.shuffleQuestions,
          onChange: (e) => {
            config.shuffleQuestions = e.target.checked;
            updateHint();
          },
        }),
        '打乱题目顺序',
        el('small', {}, '每轮抽题顺序随机'),
      ),
      el(
        'label',
        { class: 'checkline' },
        el('input', {
          type: 'checkbox',
          checked: config.shuffleOptions,
          onChange: (e) => {
            config.shuffleOptions = e.target.checked;
            updateHint();
          },
        }),
        '打乱选项顺序',
        el('small', {}, 'ABCD 会重新标号，答案跟着走'),
      ),
      el(
        'label',
        { class: 'checkline' },
        el('input', {
          type: 'checkbox',
          checked: config.showWb,
          onChange: (e) => {
            config.showWb = e.target.checked;
            onShowWbChange?.(config.showWb);
          },
        }),
        '显示错题本标记',
        el('small', {}, '标题旁标出「错 N · 对 M」，默认关着，避免提前提示这题错过'),
      ),
      el('div', { class: 'start-row' }, hint, startBtn),
    ),
  );
}
