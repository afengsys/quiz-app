/** 题库加载。独立成模块，方便以后换接口（比如从后端拉）。 */

export async function loadBank(url = 'data/questions.json') {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data.questions)) throw new Error('题库格式不对');
  return data;
}

/** 大纲数据。和题库分开加载，缺了它也不影响做题。 */
export async function loadOutline(url = 'data/outline.json') {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data.subjects)) throw new Error('大纲格式不对');
  return data;
}
