import { QueryClient } from '@tanstack/react-query';
export const spaceQueryClient = new QueryClient();
export function SafeAreaTopScrim() { return null; }
// URL に ?clock=10:20 を付けると、東京時間のその時刻として画面を再現する（撮影用）。
const clock = new URLSearchParams(location.search).get('clock');
if (clock && /^\d{1,2}:\d{2}$/.test(clock)) {
  const RealDate = Date;
  const real = RealDate.now();
  const day = new RealDate(real + 9 * 3600000).toISOString().slice(0, 10);
  const offset = RealDate.parse(`${day}T${clock.padStart(5, '0')}:00+09:00`) - real;
  class ClockDate extends RealDate {
    constructor(...args) { if (args.length === 0) super(RealDate.now() + offset); else super(...args); }
    static now() { return RealDate.now() + offset; }
  }
  globalThis.Date = ClockDate;
}
const now = Date.now();
const today = new Date(now + 9 * 3600000).toISOString().slice(0, 10);
const base = { note: '', dueDate: null, dueTime: null, priority: 2, pinned: false, queueOrder: null, estimateMinutes: 30, scheduledDate: null, scheduledTime: null, firstStartedAt: null, startedAt: null, actualMinutes: null, status: 'open', source: 'user', createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), completedAt: null };
const dateAt = offset => new Date(Date.parse(today) + offset * 86400000).toISOString().slice(0, 10);
let todos = [
  ...[25, 45, 0, 70, 30, 55, 20].flatMap((minutes, i) => minutes ? [{
    ...base, id: 20 + i, status: 'done', actualMinutes: minutes,
    title: ['資料の整理', '記事の要約', '', '画面の試作', '買い出し', '実験結果の整理', '朝の予定確認'][i],
    category: ['生活', '学習', '', 'プロジェクト', '生活', '学習', '生活'][i],
    completedAt: new Date(dateAt(i - 6) + 'T00:01:00+09:00').toISOString(),
  }] : []),
  { ...base, id: 1, title: '今日の予定を確認する', category: '生活', pinned: true, queueOrder: 1, estimateMinutes: 15 },
  { ...base, id: 2, dueDate: today, dueTime: '17:00', title: '資料を読み進める', category: '学習', pinned: true, queueOrder: 2, estimateMinutes: 45 },
  { ...base, id: 3, dueDate: dateAt(2), title: 'プロジェクトの作業', category: 'プロジェクト', pinned: true, queueOrder: 3, estimateMinutes: 60 },
  { ...base, id: 9, dueDate: dateAt(5), dueTime: '23:59', title: '長いタスク名の表示確認：企画書の第3章「市場調査」の草稿をレビューコメントに沿って全面的に書き直す', category: '学習', note: '長いメモの確認用。'.repeat(6), estimateMinutes: 120 },
  { ...base, id: 4, dueDate: today, dueTime: '10:00', title: 'メールを確認する', category: '仕事', estimateMinutes: 20 },
  { ...base, id: 5, priority: 1, dueDate: today, dueTime: '19:00', title: '買い物に行く', category: '生活', scheduledDate: today, scheduledTime: '18:00', estimateMinutes: 30 },
];
// URL に ?seed=busy を付けると、実行中・カレンダー予定・件数の多い日を再現する（ウィジェット確認用）。
const busy = new URLSearchParams(location.search).get('seed') === 'busy';
const at = (offsetMinutes) => new Date(now + offsetMinutes * 60000).toISOString();
let calendarEvents = [];
if (busy) {
  todos = todos.map(t => t.id === 1 ? { ...t, startedAt: at(-12), firstStartedAt: at(-12) } : t);
  todos.push(
    { ...base, id: 30, title: '定例ミーティングの準備', category: '学習', pinned: true, queueOrder: 4, estimateMinutes: 30 },
    { ...base, id: 31, title: '提案資料を見直す', category: '仕事', pinned: true, queueOrder: 5, estimateMinutes: 40, priority: 1 },
    { ...base, id: 32, title: '洗濯物を片付ける', category: '生活', estimateMinutes: 15 },
    { ...base, id: 33, title: '読みたい記事をまとめる', category: '学習', estimateMinutes: 25 },
  );
  calendarEvents = [
    { id: 1, externalId: 'e1', calendarName: 'main', title: '定例会', location: '会議室A', category: '学習', startAt: new Date(today + 'T13:00:00+09:00').toISOString(), endAt: new Date(today + 'T14:30:00+09:00').toISOString(), allDay: false, syncedAt: at(0) },
    { id: 2, externalId: 'e2', calendarName: 'main', title: '燃えるゴミの日', location: null, category: '生活', startAt: new Date(today + 'T00:00:00+09:00').toISOString(), endAt: new Date(today + 'T23:59:00+09:00').toISOString(), allDay: true, syncedAt: at(0) },
  ];
}
// ?seed=empty で未完了タスクのない状態を再現する。
if (new URLSearchParams(location.search).get('seed') === 'empty') todos = todos.filter(t => t.status === 'done');
// 実績の積み上げ（サーバーの bankRun 相当）。
const bank = t => t.startedAt
  ? { ...t, startedAt: null, actualMinutes: (t.actualMinutes ?? 0) + Math.floor((Date.now() - Date.parse(t.startedAt)) / 60000) }
  : t;
// URL に ?delay=2000 を付けると読み込み表示を確認できる。
const loadDelay = Number(new URLSearchParams(location.search).get('delay')) || 0;
export function createActionClient() { return new Proxy({}, { get(_, action) { return async (args = {}) => {
  if (action === 'listTodos' && loadDelay) await new Promise(r => setTimeout(r, loadDelay));
  if (action === 'listTodos') return { today, todos: [...todos], calendarEvents, calendarSyncedAt: new Date(now).toISOString() };
  if (action === 'refreshTodos') return { started: false };
  if (action === 'addTodo') todos.push({ ...base, ...Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined)), id: Date.now() });
  else if (action === 'deleteTodo') todos = todos.filter(t => t.id !== args.id);
  else if (action === 'updateTodo') {
    todos = todos.map(t => t.id === args.id ? { ...t, ...args } : t);
    return { ok: todos.some(t => t.id === args.id) };
  }
  else if (action === 'setTodoDone' || action === 'finishTodo') {
    const done = action === 'finishTodo' || args.done;
    todos = todos.map(t => t.id !== args.id ? t : {
      ...t, status: done ? 'done' : 'open', completedAt: done ? new Date().toISOString() : null,
      pinned: !done && args.restoreQueueOrder != null,
      queueOrder: done ? null : args.restoreQueueOrder ?? null,
      actualMinutes: t.startedAt ? (t.actualMinutes ?? 0) + Math.floor((Date.now() - Date.parse(t.startedAt)) / 60000) : t.actualMinutes,
      startedAt: null,
    });
    return { ok: true };
  }
  else if (action === 'startTodo') todos = todos.map(t => t.id === args.id
    ? { ...t, startedAt: new Date().toISOString(), firstStartedAt: t.firstStartedAt || new Date().toISOString() }
    : bank(t));
  else if (action === 'pauseTodo') todos = todos.map(t => t.id === args.id ? bank(t) : t);
  else if (action === 'moveInQueue') {
    const queue = todos.filter(t => t.pinned && t.status === 'open').sort((a, b) => (a.queueOrder ?? a.id) - (b.queueOrder ?? b.id));
    const i = queue.findIndex(t => t.id === args.id);
    const j = args.direction === 'up' ? i - 1 : i + 1;
    if (i < 0 || !queue[j]) return { ok: false };
    [queue[i], queue[j]] = [queue[j], queue[i]];
    const order = new Map(queue.map((t, n) => [t.id, n + 1]));
    todos = todos.map(t => order.has(t.id) ? { ...t, queueOrder: order.get(t.id) } : t);
    return { ok: true };
  }
  return {};
}; } }); }
