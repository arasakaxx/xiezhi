export const purposes = ['找資料', '修文法', '翻譯', '產生草稿', '其他'];
export const policies = ['可以', '需聲明', '不可以'];

export function readTask(value) {
  if (
    value?.format !== 'xiezhi-task/1' ||
    typeof value.id !== 'string' ||
    !value.id ||
    typeof value.title !== 'string' ||
    !value.title.trim() ||
    typeof value.note !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value.due) ||
    !Number.isFinite(Date.parse(value.due)) ||
    new Date(value.due).toISOString().slice(0, 10) !== value.due ||
    !purposes.every((p) => policies.includes(value.rules?.[p]))
  )
    throw Error('作業規範檔格式不符');
  return {
    format: value.format,
    id: value.id,
    title: value.title,
    due: value.due,
    rules: Object.fromEntries(purposes.map((p) => [p, value.rules[p]])),
    note: value.note,
  };
}
export function ruleMatch(task, purpose) {
  const rule = task?.rules?.[purpose];
  return (
    { 可以: '符合規範', 需聲明: '規範要求聲明且已聲明', 不可以: '規範不允許' }[rule] ||
    '未提供對應規範'
  );
}
