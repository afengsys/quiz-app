/** 答题界面：一次一题，选完提交即出判定。 */

import { el, formatDuration } from './dom.js';
import { createAnswerSheet } from './answer-sheet.js';
import {
  getNote,
  setNote,
  isFav,
  toggleFav,
  listFolders,
  folderIds,
  createFolder,
  renameFolder,
  deleteFolder,
  toggleInFolder,
} from '../storage.js';

const letters = 'ABCDEF';

/** 把这题整理成一段话，粘到和阿鲸的聊天里就能直接问 */
export function buildAskText(question, verdict, subjectText) {
  const lines = [];
  if (subjectText) lines.push(`【刷题站·${subjectText}】`);
  else lines.push('【刷题站】');
  lines.push(`#${question.no} ${question.type === 'multiple' ? '多选题' : '单选题'}`);
  lines.push(`题目：${question.stem}`);
  for (const option of question.options) {
    lines.push(`${option.letter}. ${option.text}`);
  }
  if (verdict) {
    if (verdict.pickedLetters) lines.push(`我选：${verdict.pickedLetters}`);
    if (verdict.correctLetters) lines.push(`正确答案：${verdict.correctLetters}`);
  }
  if (question.explain) lines.push(`解析：${question.explain}`);
  lines.push('');
  lines.push('阿鲸，这题帮我讲一下。');
  return lines.join('\n');
}

/** 复制到剪贴板：localhost 下 clipboard API 一般可用，不行就用老办法兜底 */
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 落到下面的兜底 */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function renderQuiz({ session, onFinish, onAnswered, autoNext = false, onAutoNextChange, subjectLabel, onExit, wbStats = {}, wbStatsNow, showWb = false }) {
  const root = el('div', { class: 'quiz-root' });

  let autoNextOn = autoNext;
  let autoTimer = 0;
  let pendingIndex = -1;
  let lastCorrect = false;
  let cursor = -1;
  /** 当前打开的笔记小窗（切题时先关掉） */
  let noteMask = null;

  const timerEl = el('span', { class: 'timer' }, '00:00');
  const counterEl = el('span', { class: 'count' });

  const autoInput = el('input', {
    type: 'checkbox',
    onChange: (event) => {
      autoNextOn = event.target.checked;
      onAutoNextChange?.(autoNextOn);
      if (autoNextOn) maybeAutoNext();
      else clearAuto();
    },
  });
  autoInput.checked = autoNextOn;
  const autoSwitch = el(
    'label',
    { class: 'switch', title: '答对后自动进入下一题（单选多选都算，答错不跳）' },
    autoInput,
    el('span', { class: 'track' }),
    el('span', { class: 'label-text' }, '答对自动下一题'),
  );

  const barEl = el('i', { style: { width: '0%' } });
  const bodyEl = el('div');

  const sheet = createAnswerSheet({
    getTotal: () => session.total,
    stateOf: (i) => session.stateOf(i),
    getActive: () => session.index,
    onPick: (i) => jumpTo(i),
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
      title: '退出这一轮，回到首页',
      onClick: () => {
        if (!session.isFinished && session.answeredCount > 0) {
          const ok = window.confirm(
            `已经做了 ${session.answeredCount} / ${session.total} 题。返回首页会把这一轮记进「最近记录」（标注未做完），确定退出吗？`,
          );
          if (!ok) return;
        }
        cleanup();
        onExit?.(session);
      },
    },
    '← 返回',
  );

  const timerId = window.setInterval(() => {
    timerEl.textContent = formatDuration(session.elapsedMs);
  }, 500);

  function cleanup() {
    window.clearInterval(timerId);
    clearAuto();
    document.removeEventListener('keydown', onKey);
  }

  function clearAuto() {
    if (autoTimer) {
      window.clearTimeout(autoTimer);
      autoTimer = 0;
    }
    pendingIndex = -1;
  }

  /** 答对 + 开着开关 + 不是最后一题 → 稍等一会儿自己翻页（单选多选都算） */
  function maybeAutoNext() {
    clearAuto();
    const question = session.current;
    if (!autoNextOn || !session.submitted || !lastCorrect || !question) return;
    if (session.isLast) return;

    const index = session.index;
    pendingIndex = index;
    autoTimer = window.setTimeout(() => {
      autoTimer = 0;
      if (pendingIndex !== index) return;
      if (session.index !== index || !session.submitted) return;
      goNext();
    }, 760);
  }

  function finish() {
    cleanup();
    onFinish(session);
  }

  function jumpTo(index) {
    clearAuto();
    closeNote();
    if (!session.goTo(index)) return;
    draw();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function goNext() {
    clearAuto();
    closeNote();
    const hasNext = session.next();
    if (!hasNext) {
      finish();
      return;
    }
    draw();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /** 收藏夹面板：列出所有夹子，可把本题加入/移出、改名、删除、新建。 */
  function buildFolderPanel(question) {
    const panel = el('div', { class: 'folder-panel', hidden: true });
    let renaming = null;

    function paint() {
      const folders = listFolders();
      const rows = folders.map((f) => {
        if (renaming === f.id) {
          const input = el('input', { class: 'folder-new', type: 'text', value: f.name, maxlength: '20' });
          const ok = el(
            'button',
            {
              class: 'btn btn-mini',
              type: 'button',
              onClick: () => {
                renameFolder(f.id, input.value);
                renaming = null;
                paint();
              },
            },
            '确定',
          );
          const cancel = el(
            'button',
            {
              class: 'btn btn-mini btn-ghost',
              type: 'button',
              onClick: () => {
                renaming = null;
                paint();
              },
            },
            '取消',
          );
          return el('div', { class: 'folder-row' }, input, ok, cancel);
        }
        const inside = folderIds(f.id).has(question.id);
        return el(
          'div',
          { class: 'folder-row' },
          el(
            'button',
            {
              class: `btn btn-mini${inside ? ' on' : ''}`,
              type: 'button',
              onClick: () => {
                toggleInFolder(f.id, question.id);
                paint();
              },
            },
            `${inside ? '✓ ' : ''}${f.name} · ${f.items.length}`,
          ),
          el(
            'button',
            {
              class: 'icon-btn',
              type: 'button',
              title: '改名',
              onClick: () => {
                renaming = f.id;
                paint();
              },
            },
            '✎',
          ),
          el(
            'button',
            {
              class: 'icon-btn',
              type: 'button',
              title: '删掉这个夹子（题和收藏都不动）',
              onClick: () => {
                deleteFolder(f.id);
                paint();
              },
            },
            '×',
          ),
        );
      });
      const input = el('input', { class: 'folder-new', type: 'text', placeholder: '新夹子名字', maxlength: '20' });
      const addBtn = el(
        'button',
        {
          class: 'btn btn-mini',
          type: 'button',
          onClick: () => {
            const name = input.value.trim();
            if (!name) return;
            createFolder(name);
            paint();
          },
        },
        '建夹子',
      );
      panel.replaceChildren(
        el('p', { class: 'folder-hint' }, '收藏夹和收藏本分开：进夹子不会自动进收藏本。'),
        ...(rows.length ? rows : [el('p', { class: 'folder-hint' }, '还没有夹子，先建一个。')]),
        el('div', { class: 'folder-new-row' }, input, addBtn),
      );
    }

    paint();
    return panel;
  }

  function draw() {
    const question = session.current;
    if (!question) return;
    cursor = -1;

    counterEl.textContent = `第 ${session.index + 1} / ${session.total} 题`;
    barEl.style.width = `${(session.answeredCount / session.total) * 100}%`;

    const isMulti = question.type === 'multiple';
    const optionNodes = question.options.map((option) =>
      el(
        'button',
        {
          class: 'option',
          type: 'button',
          'aria-pressed': String(session.selected.has(option.id)),
          dataset: { option: option.id },
          onClick: () => {
            if (session.submitted) return;
            session.toggle(option.id);
            syncSelection();
            // 单选：点中即判定，不用再按「提交」
            if (!isMulti) submitCurrent();
          },
        },
        el('span', { class: 'key' }, option.letter),
        el('span', { class: 'text' }, option.text),
      ),
    );

    const submitBtn = isMulti
      ? el('button', { class: 'btn btn-primary', type: 'button', onClick: onAction }, '提交本题')
      : null;
    if (submitBtn) submitBtn.disabled = session.selected.size === 0;

    // 单选没有提交按钮，判定前这一行整块藏起来，判定后再显示「判定 + 下一题」
    const actionRow = el('div', { class: isMulti ? 'actions' : 'actions pending-only' });
    if (isMulti) {
      actionRow.append(submitBtn, el('span', { class: 'spacer' }));
    }

    const statNow = ((typeof wbStatsNow === 'function' ? wbStatsNow() : wbStats) || {})[question.id];
    const card = el(
      'section',
      { class: 'card question' },
      el(
        'div',
        { class: 'q-title' },
        el('span', { class: 'idx' }, `#${question.no}`),
        el('span', { class: `tag ${question.type}` }, isMulti ? '多选题' : '单选题'),
        subjectLabel?.(question.subject) ? el('span', { class: 'tiny muted' }, subjectLabel(question.subject)) : null,
        (showWb || session.submitted) && statNow
          ? el(
              'span',
              {
                class: 'wb-badge',
                title: `进错题本 ${statNow.in ?? 0} 次，之后答对 ${statNow.out ?? 0} 次`,
              },
              `错 ${statNow.in ?? 0} · 对 ${statNow.out ?? 0}`,
            )
          : null,
        el('span', { class: 'tiny muted' }, isMulti ? '选出全部正确选项' : '只有一个正确答案'),
      ),
      el('p', { class: 'q-stem' }, question.stem),
      el('div', { class: 'options', dataset: { kind: question.type } }, optionNodes),
      actionRow,
    );

    // 右下角笔记按钮：点开一个小窗，写本题的笔记（存在本地，按题目 id 分开）
    const noteKey = `quiz:${question.id}`;
    const hasNote = !!getNote(noteKey);
    const noteFab = el(
      'button',
      {
        class: `q-note-fab${hasNote ? ' has-note' : ''}`,
        type: 'button',
        title: hasNote ? '看/改这道题的笔记' : '给这道题记笔记',
        'aria-label': '记笔记',
        onClick: (event) => {
          event.stopPropagation();
          openNote(question, noteFab);
        },
      },
      '✎ 笔记',
    );
    // 「问阿鲸」：答前答后都能点，把这题复制到剪贴板
    const askBtn = el(
      'button',
      {
        class: 'btn btn-ask',
        type: 'button',
        title: '把这道题复制下来，粘到和阿鲸的聊天里问',
      },
      '问阿鲸',
    );
    askBtn.addEventListener('click', async () => {
      const verdict = session.submitted ? session.verdict : null;
      const ok = await copyText(buildAskText(question, verdict, subjectLabel?.(question.subject)));
      askBtn.textContent = ok ? '已复制 ✓' : '复制失败';
      askBtn.classList.toggle('ok', ok);
      window.setTimeout(() => {
        askBtn.textContent = '问阿鲸';
        askBtn.classList.remove('ok');
      }, 1800);
    });
    // 收藏本 / 收藏夹：两套分开，进夹子不会自动进收藏本
    const folderPanel = buildFolderPanel(question);
    const favNow = isFav(question.id);
    const favBtn = el(
      'button',
      { class: `btn btn-fav${favNow ? ' on' : ''}`, type: 'button', title: '收进收藏本' },
      favNow ? '★ 已收藏' : '☆ 收藏',
    );
    favBtn.addEventListener('click', () => {
      const on = toggleFav(question.id);
      favBtn.textContent = on ? '★ 已收藏' : '☆ 收藏';
      favBtn.classList.toggle('on', on);
    });
    const folderBtn = el(
      'button',
      { class: 'btn btn-folder', type: 'button', title: '收进/移出收藏夹' },
      '收藏夹',
    );
    folderBtn.addEventListener('click', () => {
      folderPanel.hidden = !folderPanel.hidden;
    });
    card.append(el('div', { class: 'ask-row' }, favBtn, folderBtn, askBtn));
    card.append(folderPanel);

    card.append(noteFab);

    const finished = session.allAnswered;
    const navEl = el(
      'div',
      { class: 'quiz-nav' },
      el('button', { class: 'btn nav-prev', type: 'button', onClick: () => jumpTo(session.index - 1) }, '← 上一题'),
      el('span', { class: 'nav-hint' }, '↑↓ 选 · 0 确定 · 5 勾选 · 1–4 直选（NumLock 开）'),
      el(
        'button',
        {
          class: `btn nav-next${finished ? ' btn-primary' : ''}`,
          type: 'button',
          onClick: () => (session.allAnswered ? finish() : jumpTo(session.index + 1)),
        },
        finished ? '查看结果' : '下一题 →',
      ),
    );
    navEl.querySelector('.nav-prev').disabled = session.index === 0;
    navEl.querySelector('.nav-next').disabled = !finished && session.index >= session.total - 1;

    bodyEl.replaceChildren(card, navEl);
    syncSelection();
    if (session.submitted && session.verdict) reveal(session.verdict);
    sheet.refresh();

    function syncSelection() {
      for (const node of card.querySelectorAll('.option')) {
        node.setAttribute('aria-pressed', String(session.selected.has(node.dataset.option)));
      }
      if (submitBtn) submitBtn.disabled = session.selected.size === 0 || session.submitted;
    }
  }

  /** 提交本题 → 判定 →（按设置）自动翻页 */
  function submitCurrent() {
    if (session.submitted) return;
    const verdict = session.submit();
    if (!verdict) return;
    lastCorrect = verdict.correct;
    onAnswered?.({ ...verdict, itemId: session.current?.id });
    reveal(verdict);
    sheet.refresh();
    maybeAutoNext();
  }

  /** 「提交本题」/「下一题」点下去 */
  function onAction() {
    if (!session.submitted) {
      submitCurrent();
      return;
    }
    goNext();
  }

  /** 底部条右键：全部答完变「查看结果」，否则「下一题」 */
  function syncNav() {
    const next = bodyEl.querySelector('.nav-next');
    if (!next) return;
    const doneAll = session.allAnswered;
    next.textContent = doneAll ? '查看结果' : '下一题 →';
    next.classList.toggle('btn-primary', doneAll);
    next.disabled = !doneAll && session.index >= session.total - 1;
    const prev = bodyEl.querySelector('.nav-prev');
    if (prev) prev.disabled = session.index === 0;
  }

  function reveal(verdict) {
    const question = session.current;
    const card = bodyEl.querySelector('.question');
    const submitBtn = card.querySelector('.btn-primary');

    for (const node of card.querySelectorAll('.option')) {
      const id = node.dataset.option;
      const isCorrect = question.correct.has(id);
      const isPicked = session.selected.has(id);
      node.classList.add('locked');
      if (isCorrect) node.classList.add('correct');
      else if (isPicked) node.classList.add('wrong');
      node.disabled = true;
    }

    // 答对也把正确选项字母写出来：截屏发人时能直接对字母，不用靠颜色猜。
    // 答错再补上「你选了」哪些，两边字母并排，一眼能看出差在哪。
    // correctLetters / pickedLetters 都由选项当前的 letter 拼成，选项打乱时就是打乱后的顺序。
    const detail = verdict.correct
      ? `全部选对 · 正确选项 ${verdict.correctLetters}`
      : `正确答案 ${verdict.correctLetters} · 你选了 ${verdict.pickedLetters}`;
    const verdictEl = el(
      'div',
      { class: `verdict ${verdict.correct ? 'ok' : 'bad'}` },
      el('span', {}, verdict.correct ? '✓ 答对了' : '✗ 答错了'),
      el('span', { class: 'detail' }, detail),
    );

    // 判定之后错题本标记不再是提示，开关关着也要把情况摆出来（数字取回答后的最新值）
    const titleRow = card.querySelector('.q-title');
    const liveStats = typeof wbStatsNow === 'function' ? wbStatsNow() || {} : wbStats;
    const stat = liveStats[question.id];
    if (stat && titleRow && !titleRow.querySelector('.wb-badge')) {
      titleRow.append(
        el(
          'span',
          {
            class: 'wb-badge',
            title: `进错题本 ${stat.in ?? 0} 次，之后答对 ${stat.out ?? 0} 次`,
          },
          `错 ${stat.in ?? 0} · 对 ${stat.out ?? 0}`,
        ),
      );
    }

    const row = card.querySelector('.actions');
    row.classList.remove('pending-only');

    if (question.explain) {
      card.append(
        el(
          'div',
          { class: 'explain' },
          el('span', { class: 'explain-tag' }, '解析'),
          el('div', { class: 'explain-text' }, question.explain),
        ),
      );
    }
    // askBtn 是在 draw() 里建的，reveal() 拿不到那个变量，得从卡片里把同一个节点找回来（这样点击事件还在）
    const askBtn = card.querySelector('.btn-ask');
    row.replaceChildren(
      verdictEl,
      el('span', { class: 'spacer' }),
      ...(askBtn ? [askBtn] : []),
    );
    submitBtn?.remove();
    syncNav();
    row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  /** 打开本题的笔记小窗；保存后同步右下角按钮的高亮。 */
  function openNote(question, button) {
    closeNote();
    const key = `quiz:${question.id}`;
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
      if (noteMask === mask) noteMask = null;
      document.removeEventListener('keydown', onKey);
    };
    const save = (text) => {
      const value = setNote(key, text);
      button.classList.toggle('has-note', !!value);
      button.title = value ? '看/改这道题的笔记' : '给这道题记笔记';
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
        { class: 'note-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': '题目笔记' },
        el(
          'div',
          { class: 'note-head' },
          el('b', {}, '题目笔记'),
          el(
            'span',
            { class: 'note-sub' },
            `#${question.no} · ${question.type === 'multiple' ? '多选题' : '单选题'}`,
          ),
          el('button', { class: 'note-close', type: 'button', 'aria-label': '关闭', onClick: close }, '✕'),
        ),
        input,
        el(
          'div',
          { class: 'note-foot' },
          el('span', { class: 'note-tip' }, 'Ctrl/⌘ + Enter 保存 · Esc 关闭'),
          el('button', { class: 'btn note-del', type: 'button', onClick: () => save('') }, '删除'),
          el(
            'button',
            { class: 'btn btn-primary note-save', type: 'button', onClick: () => save(input.value) },
            '保存',
          ),
        ),
      ),
    );
    mask.addEventListener('click', (event) => {
      if (event.target === mask) close();
    });
    document.addEventListener('keydown', onKey);
    root.append(mask);
    noteMask = mask;
    setTimeout(() => input.focus(), 30);
  }

  /** 关掉还没保存的笔记小窗（切题时调用） */
  function closeNote() {
    if (noteMask) {
      noteMask.remove();
      noteMask = null;
    }
  }

  /** 方向键选中的那个选项（只是高亮，没提交） */
  function paintCursor() {
    const nodes = [...bodyEl.querySelectorAll('.option')];
    nodes.forEach((node, i) => {
      node.classList.toggle('is-cursor', !session.submitted && i === cursor);
    });
    if (!session.submitted && nodes[cursor]) {
      nodes[cursor].scrollIntoView({ block: 'nearest' });
    }
  }

  function paintSelected() {
    for (const node of bodyEl.querySelectorAll('.option')) {
      node.setAttribute('aria-pressed', String(session.selected.has(node.dataset.option)));
    }
  }

  /** 按序号选一个选项（0 起）；单选选中即判定 */
  function pickByIndex(i) {
    const question = session.current;
    if (!question || session.submitted) return false;
    const option = question.options[i];
    if (!option) return false;
    cursor = i;
    paintCursor();
    session.toggle(option.id);
    paintSelected();
    if (question.type !== 'multiple') {
      submitCurrent();
      return true;
    }
    const btn = bodyEl.querySelector('.actions .btn-primary');
    if (btn) btn.disabled = session.selected.size === 0;
    return true;
  }

  function onKey(event) {
    // 笔记窗的输入框里打字时，别让 A–F、数字、回车这些答题快捷键抢按键
    const target = event.target;
    const tag = target?.tagName;
    if (tag === 'TEXTAREA' || (tag === 'INPUT' && target.type !== 'checkbox') || target?.isContentEditable) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    // 左右箭头：上一题 / 下一题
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

    const code = event.code || '';
    const question = session.current;

    // 上下：在选项之间移动光标，不再滚动页面
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      if (!question || session.submitted) return;
      event.preventDefault();
      const total = question.options.length;
      const step = event.key === 'ArrowUp' ? -1 : 1;
      if (cursor < 0) cursor = step > 0 ? 0 : total - 1;
      else cursor = (cursor + step + total) % total;
      paintCursor();
      return;
    }

    // 小键盘 0：确定光标那一项（单选即判定；多选只勾/取消，回车或「提交本题」再交卷）
    if (code === 'Numpad0' || event.key === '0') {
      if (!question) return;
      event.preventDefault();
      if (session.submitted) return;
      if (cursor < 0) cursor = 0;
      const option = question.options[cursor];
      if (!option) return;
      if (question.type === 'multiple') {
        pickByIndex(cursor);
        return;
      }
      if (!session.selected.has(option.id)) session.toggle(option.id);
      paintSelected();
      submitCurrent();
      return;
    }

    // 小键盘 5（NumLock 关时是 Clear）：勾/取消光标那一项，不动别的
    if (code === 'Numpad5' || code === 'Clear') {
      if (!question || session.submitted) return;
      if (cursor < 0) cursor = 0;
      event.preventDefault();
      pickByIndex(cursor);
      return;
    }

    // 小键盘 1–4：直接选 A–D
    const numpad = /^Numpad([1-9])$/.exec(code);
    const digit = /^Digit([1-9])$/.exec(code);
    const numeric = numpad || digit;
    if (numeric) {
      if (pickByIndex(Number(numeric[1]) - 1)) {
        event.preventDefault();
        return;
      }
    }

    const key = event.key.toUpperCase();

    if (event.key === 'Enter') {
      const btn = bodyEl.querySelector('.actions .btn-primary');
      const navNext = bodyEl.querySelector('.nav-next');
      if (btn && !btn.disabled) {
        event.preventDefault();
        btn.click();
      } else if (session.submitted && navNext && !navNext.disabled) {
        event.preventDefault();
        navNext.click();
      } else if (session.submitted) {
        // 已经判定过：回车 = 下一题（全部答完则为看结果）
        event.preventDefault();
        if (session.allAnswered) finish();
        else goNext();
      }
      return;
    }

    if (!question || session.submitted) return;
    const index = letters.indexOf(key);
    if (index >= 0) {
      event.preventDefault();
      pickByIndex(index);
    }
  }

  root.append(
    el(
      'div',
      { class: 'quiz-head' },
      exitBtn,
      counterEl,
      sheetChip,
      autoSwitch,
      el('span', { class: 'spacer' }),
      timerEl,
    ),
    el('div', { class: 'progress' }, barEl),
    bodyEl,
    sheet.fab,
    sheet.panel,
  );

  draw();
  document.addEventListener('keydown', onKey);

  return root;
}
