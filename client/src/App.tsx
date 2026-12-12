import { DateJump, EmptyState, JumpToNow, UsageGuide, todayLabel, shiftDateKey } from "./TimelineControls";
import { useLayoutEffect, useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import {
  CATEGORIES,
  DAY_SECTIONS,
  categoryColor,
  daysUntil,
  eventMinutes,
  eventOnDate,
  dueLabel,
  formatMinutes,
  sectionIndexFor,
  scheduledAt,
  sectionStartLabel,
  shortDate,
  spentMinutes,
  tokyoClockLabel,
  tokyoDateKey,
  tokyoTimestamp,
  urgency,
  type CalendarEvent,
  type Todo,
} from "./todo";

const FIELDS = actionFields<typeof Actions>();

const taskGrid =
  "grid grid-cols-[28px_minmax(0,1fr)_34px_32px_36px_36px_28px] items-center gap-x-0.5 px-1 sm:grid-cols-[28px_minmax(0,1fr)_64px_64px_60px_60px_36px] sm:gap-x-1.5 sm:px-2";

export type Tab = "timeline" | "task" | "due" | "review";
type Filter = "all" | "today" | "week" | "done";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "timeline", label: "タイムライン" },
  { id: "task", label: "タスク" },
  { id: "due", label: "締切" },
  { id: "review", label: "レビュー" },
];

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "すべて" },
  { id: "today", label: "今日" },
  { id: "week", label: "今週" },
  { id: "done", label: "完了" },
];

const CATEGORY_SHORT: Record<string, string> = {
  仕事: "仕事",
  学習: "学習",
  プロジェクト: "PJ",
  生活: "生活",
  その他: "他",
};

/** "01.仕事" — numbered project label, TaskChute-style. */
function categoryLabel(category: string): string {
  const index = CATEGORIES.indexOf(category as (typeof CATEGORIES)[number]);
  return `${String(index >= 0 ? index + 1 : 9).padStart(2, "0")}.${category}`;
}

/** Achromatic urgency: white for overdue/today, light gray when soon. */
function urgencyColor(todo: Todo, today: string): string {
  const level = urgency(todo, today);
  if (level === "overdue" || level === "today") return "var(--alert)";
  if (level === "soon") return "var(--link)";
  return "var(--dim)";
}

/** Asia/Tokyo "HH:MM" for a timestamp. */
const clockLabel = tokyoClockLabel;

/** Live elapsed "12:34" (or "1:02:03") for the running task. */
function elapsedLabel(todo: Todo, now: number): string {
  const banked = (todo.actualMinutes ?? 0) * 60;
  const current = todo.startedAt ? Math.max(0, Math.floor((now - Date.parse(todo.startedAt)) / 1000)) : 0;
  const total = banked + current;
  const hh = Math.floor(total / 3600);
  const mm = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return hh > 0 ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Minutes as a duration clock "01:30", like the section totals. */
function durationClock(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Hours with one decimal, "30.9h". */
function hoursLabel(minutes: number): string {
  return `${(minutes / 60).toFixed(1)}h`;
}

/** Asia/Tokyo "YYYY-MM-DD" key for a timestamp. */
const localDateKey = tokyoDateKey;

const inputClass =
  "w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--link)]";

/** Start / pause / finish / reorder mutations shared by all rows. */
function useTodoActions(onChanged: () => void, onNotice: (message: string) => void) {
  const fail = () => onNotice("更新できませんでした。もう一度お試しください。");
  const start = useMutation({
    mutationFn: (id: number) => api.startTodo({ id }),
    onSuccess: onChanged,
    onError: fail,
  });
  const pause = useMutation({
    mutationFn: (id: number) => api.pauseTodo({ id }),
    onSuccess: onChanged,
    onError: fail,
  });
  const [recent, setRecent] = useState<{ id: number; order?: number } | null>(null);
  const undo = useMutation({
    mutationFn: async ({ id, order }: { id: number; order?: number }) => {
      const result = await api.setTodoDone({ id, done: false, restoreQueueOrder: order });
      if (!result.ok) throw new Error("reopen failed");
    },
    onSuccess: (_, item) => {
      setRecent(current => current === item ? null : current);
      onChanged();
    },
    onError: fail,
  });
  useEffect(() => {
    if (!recent || undo.isPending) return;
    const timer = window.setTimeout(() => setRecent(null), 8000);
    return () => window.clearTimeout(timer);
  }, [recent, undo.isPending]);
  const finish = useMutation({
    mutationFn: async (todo: Todo) => {
      const result = await api.finishTodo({ id: todo.id });
      if (!result.ok) throw new Error("finish failed");
    },
    onSuccess: (_, todo) => {
      setRecent({ id: todo.id, order: todo.pinned ? todo.queueOrder ?? todo.id : undefined });
      onChanged();
    },
    onError: fail,
  });
  const move = useMutation({
    mutationFn: (args: { id: number; direction: "up" | "down" }) => api.moveInQueue(args),
    onSuccess: onChanged,
    onError: fail,
  });
  const busy = undo.isPending || start.isPending || pause.isPending || finish.isPending || move.isPending;
  return { start, pause, finish, move, busy, recent, undo };
}

type TodoActions = ReturnType<typeof useTodoActions>;

interface QueuePlanItem {
  todo: Todo;
  /** Planned start (actual start while running); null once an estimate is missing. */
  startAt: number | null;
  finishAt: number | null;
  spent: number;
  remaining: number | null;
}

type TimelineItem =
  | {
      kind: "todo";
      todo: Todo;
      startAt: number | null;
      finishAt: number | null;
      /** Minutes counted toward the section total (actuals done, remaining planned). */
      minutes: number;
      plan?: QueuePlanItem;
    }
  | {
      kind: "calendar";
      event: CalendarEvent;
      startAt: number;
      finishAt: number | null;
      minutes: number;
    };

export function App() {
  const queryClient = useQueryClient();
  const todosQuery = useQuery({
    queryKey: ["todos"],
    queryFn: () => api.listTodos({}),
  });
  const [tab, setTab] = useState<Tab>("timeline");
  const [marker, setMarker] = useState<HTMLLIElement | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const [dayOffset, setDayOffset] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
  const [categoryFilter, setCategoryFilter] = useState("すべて");
  const [detail, setDetail] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [dueRange, setDueRange] = useState("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const composer = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [showAllCandidates, setShowAllCandidates] = useState(false);
  const [notice, showNotice] = useState<{ message: string } | null>(null);
  const setNotice = (message: string) => showNotice({ message });
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => showNotice(null), 4800);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useLayoutEffect(() => {
    if (adding) composer.current?.querySelector("input")?.focus();
  }, [adding]);
  useLayoutEffect(() => {
    if (searchOpen) searchInput.current?.focus();
  }, [searchOpen]);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["todos"] });
  const actions = useTodoActions(invalidate, setNotice);

  const refresh = useMutation({
    mutationFn: () => api.refreshTodos({}),
    onSuccess: (result) =>
      setNotice(
        result.started
          ? "見直しを始めました。少し待ってから開き直してください。"
          : "見直しを始められませんでした。時間をおいてお試しください。",
      ),
    onError: () => setNotice("見直しを始められませんでした。時間をおいてお試しください。"),
  });

  const data = todosQuery.data;
  const today = tokyoDateKey(now);
  const lastDay = useRef(today);
  useEffect(() => {
    if (lastDay.current === today) return;
    lastDay.current = today;
    void queryClient.invalidateQueries({ queryKey: ["todos"] });
  }, [today, queryClient]);
  const all = data?.todos ?? [];
  const openAll = all.filter((todo) => todo.status === "open");
  const doneAll = all.filter((todo) => todo.status === "done");
  const recentDone = actions.recent && doneAll.find(todo => todo.id === actions.recent?.id);
  const inCategory = (item: { category: string }) =>
    categoryFilter === "すべて" || item.category === categoryFilter;
  const open = openAll.filter(inCategory);
  const done = doneAll.filter(inCategory);
  const queue = open.filter((todo) => todo.pinned);
  const rest = open.filter((todo) => !todo.pinned);
  // Fixed placements already sit on their day's timeline, so they are not
  // candidates for today's queue.
  const candidates = rest.filter((todo) => !todo.scheduledDate);
  const running = openAll.find((todo) => todo.startedAt) ?? null;
  const focusTask = running ?? queue[0];
  const overdueCount = openAll.filter((todo) => urgency(todo, today) === "overdue").length;
  const todayCount = openAll.filter((todo) => urgency(todo, today) === "today").length;

  // Timeline: planned starts cascade from now through the queue's estimates.
  let cursor: number | null = now;
  const plan: QueuePlanItem[] = queue.map((todo) => {
    const spent = spentMinutes(todo, now);
    const remaining =
      todo.estimateMinutes !== null ? Math.max(todo.estimateMinutes - spent, 0) : null;
    const startAt = todo.startedAt ? Date.parse(todo.startedAt) : cursor;
    cursor =
      cursor !== null && remaining !== null
        ? (todo.startedAt ? now : cursor) + remaining * 60000
        : null;
    return { todo, startAt, finishAt: cursor, spent, remaining };
  });
  const planById = new Map(plan.map((item) => [item.todo.id, item]));
  const queueFinishAt = plan.length > 0 ? cursor : null;
  const queueRemaining = plan.reduce((sum, item) => sum + (item.remaining ?? 0), 0);
  const queueMissingEstimate = plan.filter((item) => item.remaining === null).length;

  const doneToday = doneAll.filter(
    (todo) =>
      todo.completedAt &&
      tokyoDateKey(Date.parse(todo.completedAt)) === tokyoDateKey(now),
  );
  const actualToday =
    doneToday.reduce((sum, todo) => sum + (todo.actualMinutes ?? 0), 0) +
    (running ? spentMinutes(running, now) : 0);
  const remainingEstimate = openAll.reduce((sum, todo) => {
    if (todo.estimateMinutes === null) return sum;
    return sum + Math.max(todo.estimateMinutes - spentMinutes(todo, now), 0);
  }, 0);
  const totalEstimate =
    openAll.reduce((sum, todo) => sum + (todo.estimateMinutes ?? 0), 0) +
    doneToday.reduce((sum, todo) => sum + (todo.estimateMinutes ?? 0), 0);
  const totalCount = openAll.length + doneToday.length;

  const categoryRemaining = CATEGORIES.map((category) => ({
    category,
    minutes: openAll
      .filter((todo) => todo.category === category && todo.estimateMinutes !== null)
      .reduce(
        (sum, todo) =>
          sum + Math.max((todo.estimateMinutes ?? 0) - spentMinutes(todo, now), 0),
        0,
      ),
  }));

  const searchQuery = search.normalize("NFKC").trim().toLowerCase();
  const terms = searchQuery.split(/\s+/);
  const matchesSearch = (todo: Todo) => {
    if (!searchQuery) return true;
    const text = [todo.title, todo.note, todo.category].join(" ").normalize("NFKC").toLowerCase();
    return terms.every(term => text.includes(term));
  };
  const openSearched = open.filter(matchesSearch);
  const deadlines = tab === "due" ? openSearched.slice().sort((a, b) =>
    (a.dueDate ?? "9999-12-31").localeCompare(b.dueDate ?? "9999-12-31") ||
    (a.dueTime ?? "24:00").localeCompare(b.dueTime ?? "24:00")
  ) : [];
  const ranges = [
    { id: "all", label: "すべて", items: deadlines },
    { id: "today", label: "今日まで", items: deadlines.filter(t => t.dueDate && t.dueDate <= today) },
    { id: "week", label: "翌日〜7日後", items: deadlines.filter(t => t.dueDate && t.dueDate > today && daysUntil(t.dueDate, today) <= 7) },
    { id: "none", label: "期限なし", items: deadlines.filter(t => !t.dueDate) },
  ];
  const filteredDeadlines = ranges.find(range => range.id === dueRange)?.items ?? deadlines;
  const doneSearched = done.filter(matchesSearch);
  const restSearched = rest.filter(matchesSearch);
  const planSearched = plan.filter((item) => matchesSearch(item.todo));

  const nextDue =
    [...openAll]
      .filter((todo) => todo.dueDate)
      .sort((a, b) =>
        `${a.dueDate} ${a.dueTime ?? "23:59"}`.localeCompare(`${b.dueDate} ${b.dueTime ?? "23:59"}`),
      )[0] ?? null;
  const currentSection = sectionIndexFor(now);

  const visible =
    filter === "done"
      ? doneSearched
      : filter === "today"
        ? openSearched.filter((todo) => todo.dueDate && daysUntil(todo.dueDate, today) <= 0)
        : filter === "week"
          ? openSearched.filter((todo) => todo.dueDate && daysUntil(todo.dueDate, today) <= 7)
          : openSearched;

  const resultCount = tab === "due" ? filteredDeadlines.length
    : visible.length + (filter === "all" ? doneSearched.length : 0);
  const hasFilter = categoryFilter !== "すべて" || (tab === "due" ? dueRange !== "all" : filter !== "all");

  const groupByUrgency = (items: Todo[]) =>
    [
      {
        label: "期限切れ・今日",
        alert: true,
        items: items.filter((t) => t.dueDate && daysUntil(t.dueDate, today) <= 0),
      },
      {
        label: "明日から7日間",
        alert: false,
        items: items.filter(
          (t) => t.dueDate && daysUntil(t.dueDate, today) >= 1 && daysUntil(t.dueDate, today) <= 7,
        ),
      },
      {
        label: "それ以降",
        alert: false,
        items: items.filter((t) => t.dueDate && daysUntil(t.dueDate, today) > 7),
      },
      { label: "期限なし", alert: false, items: items.filter((t) => !t.dueDate) },
    ].filter((group) => group.items.length > 0);

  // Day timeline: completed items at their actual times, the queue cascading
  // from now, fixed placements (scheduledDate/Time) and mirrored calendar
  // events at their times, and timed deadlines at their due time, grouped
  // into sections A-H.
  const selectedDate = today ? shiftDateKey(today, dayOffset) : "";
  const doneItem = (todo: Todo): TimelineItem => {
    const finishAt = todo.completedAt ? Date.parse(todo.completedAt) : null;
    const minutes = todo.actualMinutes ?? 0;
    const startAt = todo.firstStartedAt
      ? Date.parse(todo.firstStartedAt)
      : finishAt !== null
        ? finishAt - minutes * 60000
        : null;
    return {
      kind: "todo",
      todo,
      startAt,
      finishAt,
      minutes,
      plan: { todo, startAt, finishAt, spent: minutes, remaining: null },
    };
  };
  const calendarItems: TimelineItem[] = (data?.calendarEvents ?? [])
    .filter((event) => selectedDate && eventOnDate(event, selectedDate) && inCategory(event))
    .map((event) => ({
      kind: "calendar" as const,
      event,
      startAt: event.allDay
        ? tokyoTimestamp(selectedDate)
        : Date.parse(event.startAt),
      finishAt: event.allDay ? null : Date.parse(event.endAt),
      minutes: eventMinutes(event),
    }));
  const scheduledItems: TimelineItem[] = open
    .filter((todo) => todo.scheduledDate === selectedDate)
    .map((todo) => {
      const startAt = scheduledAt(todo);
      const spent = spentMinutes(todo, now);
      const finishAt =
        startAt !== null && todo.estimateMinutes !== null
          ? startAt + todo.estimateMinutes * 60000
          : null;
      return {
        kind: "todo" as const,
        todo,
        startAt,
        finishAt,
        minutes: todo.estimateMinutes ?? 0,
        plan: {
          todo,
          startAt,
          finishAt,
          spent,
          remaining:
            todo.estimateMinutes !== null ? Math.max(todo.estimateMinutes - spent, 0) : null,
        },
      };
    });
  const scheduledIds = new Set(
    scheduledItems.flatMap((item) => (item.kind === "todo" ? [item.todo.id] : [])),
  );
  const calendarStartTimes = new Set(
    calendarItems.flatMap((item) =>
      item.kind === "calendar" && !item.event.allDay ? [item.startAt] : [],
    ),
  );
  const dueItem = (todo: Todo): TimelineItem => {
    const startAt = todo.dueTime
      ? tokyoTimestamp(selectedDate, todo.dueTime ?? "00:00")
      : null;
    const finishAt =
      startAt !== null && todo.estimateMinutes !== null
        ? startAt + todo.estimateMinutes * 60000
        : null;
    return {
      kind: "todo",
      todo,
      startAt,
      finishAt,
      minutes: todo.estimateMinutes ?? 0,
      plan: { todo, startAt, finishAt, spent: spentMinutes(todo, now), remaining: null },
    };
  };
  // A timed deadline that starts exactly when a calendar event starts is the
  // same commitment (e.g. a meeting to-do and its calendar event), so the
  // calendar row stands for it on the timeline; the to-do stays in the lists.
  const dueItems = open
    .filter(
      (todo) =>
        todo.dueDate === selectedDate &&
        !scheduledIds.has(todo.id) &&
        !(todo.dueTime && calendarStartTimes.has(tokyoTimestamp(selectedDate, todo.dueTime ?? "00:00"))),
    )
    .map(dueItem);
  const timelineItems: TimelineItem[] =
    dayOffset < 0
      ? [
          ...done
            .filter((todo) => todo.completedAt && localDateKey(Date.parse(todo.completedAt)) === selectedDate)
            .map(doneItem),
          ...calendarItems,
          ...scheduledItems,
        ]
      : dayOffset > 0
        ? [...scheduledItems, ...calendarItems, ...dueItems]
        : [
            ...done
              .filter(
                (todo) =>
                  todo.completedAt && localDateKey(Date.parse(todo.completedAt)) === localDateKey(now),
              )
              .map(doneItem),
            ...plan.map((item) => ({
              kind: "todo" as const,
              todo: item.todo,
              startAt: item.startAt,
              finishAt: item.finishAt,
              minutes: item.remaining ?? 0,
              plan: item,
            })),
            ...scheduledItems.filter(
              (item) => item.kind === "todo" && !item.todo.pinned,
            ),
            ...calendarItems,
            ...dueItems.filter((item) => item.kind === "todo" && item.todo.dueTime),
          ];
  timelineItems.sort((a, b) => (a.startAt ?? Infinity) - (b.startAt ?? Infinity));
  const placedItems = timelineItems.filter((item) => item.startAt !== null);
  const unplacedItems = timelineItems.filter((item) => item.startAt === null);
  const sectionItems = DAY_SECTIONS.map((_, index) =>
    placedItems.filter((item) => item.startAt !== null && sectionIndexFor(item.startAt) === index),
  );
  const sectionTotals = sectionItems.map((items) =>
    items.reduce((sum, item) => sum + item.minutes, 0),
  );
  // Keep the current section visible even between two scheduled blocks.
  const anchors = sectionItems.flatMap((items, index) =>
    items.length || (placedItems.length && dayOffset === 0 && index === currentSection) ? [index] : [],
  );
  const finishLimit = tokyoTimestamp(today, "22:30");
  const finishLate = queueFinishAt !== null && queueFinishAt > finishLimit;

  const rowProps = { today, now, detail, actions, onChanged: invalidate, onNotice: setNotice };

  const columnHeaders = (
    <div
      aria-hidden
      className={`${taskGrid} column-labels pb-1.5 text-[11px] font-medium text-[var(--dim)] sm:text-xs`}
    >
      <span />
      <span>タスク</span>
      <span>見積</span>
      <span>実績</span>
      <span>開始</span>
      <span>終了</span>
      <span />
    </div>
  );

  // Timeline body: section pills A-H with rows, a 現在 marker in time order,
  // then unplaced / candidate tasks the user can drop onto the timeline.
  let markerPlaced = false;
  const nowMarker = (
    <li ref={setMarker} tabIndex={-1} key="now-marker" aria-label={`現在 ${clockLabel(now)}`} className="relative flex items-center gap-2 py-1 pl-[13px] pr-2">
      <span aria-hidden className="z-10 h-[9px] w-[9px] shrink-0 rounded-full bg-[var(--spot)]" />
      <span className="text-xs font-bold tabular-nums text-[var(--spot)]">現在 {clockLabel(now)}</span>
      <span aria-hidden className="h-px flex-1 bg-[var(--spot)] opacity-60" />
    </li>
  );
  const timelineBody = (
    <>
      {placedItems.length === 0 && unplacedItems.length === 0 && (
        <EmptyState
          text={
            dayOffset < 0
              ? "この日に完了したToDoはありません。"
              : dayOffset > 0
                ? "この日の予定はありません。"
                : "今日の予定はまだありません。"
          }
        />
      )}
      {anchors.map((index, position) => {
        const section = DAY_SECTIONS[index];
        if (!section) return null;
        const items = sectionItems[index] ?? [];
        const previous = anchors[position - 1];
        const gap = previous === undefined ? [] : DAY_SECTIONS.slice(previous + 1, index);
        const first = gap[0];
        const last = gap[gap.length - 1];
        const total = sectionTotals[index] ?? 0;
        return (
          <div key={section.id} className="timeline-block">
            {first && last && (
              <details className="timeline-gap" key={`${selectedDate}-${first.id}`}>
                <summary>
                  <span>{sectionStartLabel(first)}〜{sectionStartLabel(section)}</span>
                  <span>{first.id}{first !== last && `–${last.id}`} · 開始予定なし</span>
                  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16">
                    <path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                </summary>
                <div>
                  {gap.map(part => (
                    <p key={part.id}>{sectionStartLabel(part)}　{part.id}　{part.label}</p>
                  ))}
                </div>
              </details>
            )}
            <section className="task-group mt-3">
              <h2 className="time-band" aria-current={dayOffset === 0 && index === currentSection ? "time" : undefined}>
                <span className="band-letter">{section.id}</span>
                <span className="band-time">{sectionStartLabel(section)}〜</span>
                <span className="band-label" title={section.label}>
                  {section.label}
                </span>
                {items.length > 0 && (
                  <span className="band-total">{items.length}件{total > 0 && ` · ${formatMinutes(total)}`}</span>
                )}
              </h2>
              <ul>
                {items.flatMap((item) => {
                  const rows = [];
                  if (
                    dayOffset === 0 && index === currentSection &&
                    !markerPlaced &&
                    item.startAt !== null &&
                    item.startAt >= now - 1000 &&
                    !(item.kind === "todo" && item.todo.status === "done")
                  ) {
                    markerPlaced = true;
                    rows.push(nowMarker);
                  }
                  rows.push(
                    item.kind === "calendar" ? (
                      <CalendarRow key={`calendar-${item.event.id}`} event={item.event} now={now} />
                    ) : (
                      <TaskRow
                        key={item.todo.id}
                        todo={item.todo}
                        plan={item.plan}
                        hideQueueLabel
                        {...rowProps}
                      />
                    ),
                  );
                  return rows;
                })}
                {dayOffset === 0 && index === currentSection && !markerPlaced && nowMarker}
              </ul>
            </section>
          </div>
        );
      })}
      {unplacedItems.length > 0 && (
        <Section label="時刻未定" meta={`${unplacedItems.length}件`}>
          {unplacedItems
            .filter((item): item is Extract<TimelineItem, { kind: "todo" }> => item.kind === "todo")
            .map((item) => (
            <TaskRow
              key={item.todo.id}
              todo={item.todo}
              plan={item.plan}
              hideQueueLabel
              rowFooter={
                dayOffset === 0 ? (
                  <CandidateActions todo={item.todo} mode="estimate" onChanged={invalidate} onNotice={setNotice} />
                ) : undefined
              }
              {...rowProps}
            />
          ))}
        </Section>
      )}
      {dayOffset === 0 && candidates.length > 0 && (
        <>
          <Section label="未配置" meta={`${candidates.length}件`}>
            {(showAllCandidates ? candidates : candidates.slice(0, 6)).map((todo) => (
              <TaskRow
                key={todo.id}
                todo={todo}
                hideQueueLabel
                rowFooter={
                  <CandidateActions todo={todo} mode="pin" onChanged={invalidate} onNotice={setNotice} />
                }
                {...rowProps}
              />
            ))}
          </Section>
          {candidates.length > 6 && (
            <button
              type="button"
              aria-expanded={showAllCandidates}
              onClick={() => setShowAllCandidates(!showAllCandidates)}
              className="mt-2 px-2 text-[13px] font-medium text-[var(--link)]"
            >
              {showAllCandidates ? "候補を閉じる" : `ほか${candidates.length - 6}件の候補を表示`}
            </button>
          )}
        </>
      )}
    </>
  );

  return (
    <div className="todo-app min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="#101012" />

      {/* Near-black header bar: name, tabs, help / refresh. */}
      <header className="sticky top-0 z-20 bg-[var(--navy)] text-white">
        <div className="mx-auto flex w-full max-w-5xl items-stretch px-3 sm:px-6">
          <nav className="flex items-stretch" aria-label="表示切り替え">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={tab === item.id}
                onClick={() => {
                  if (tab !== item.id) setAdding(false);
                  setTab(item.id);
                  const main = mainRef.current;
                  main?.parentElement?.scrollIntoView({ block: "start" });
                  if (tab !== item.id && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
                    const direction = TABS.findIndex(t => t.id === item.id) > TABS.findIndex(t => t.id === tab) ? 1 : -1;
                    main?.animate(
                      [{ opacity: 0.5, transform: `translateX(${direction * 10}px)` },
                       { opacity: 1, transform: "translateX(0)" }],
                      { duration: 220, easing: "ease-out" },
                    );
                  }
                }}
                className={`relative shrink-0 whitespace-nowrap px-2 py-3 text-sm min-[430px]:px-3 min-[430px]:text-[15px] sm:px-5 ${
                  tab === item.id ? "font-semibold text-white" : "text-white/60"
                }`}
              >
                {item.label}
                {item.id === "due" && overdueCount + todayCount > 0 && (
                  <sup className="due-count" aria-label={`期限切れ${overdueCount}件、今日が期限${todayCount}件`}>
                    {Math.min(99, overdueCount + todayCount)}{overdueCount + todayCount > 99 ? "+" : ""}
                  </sup>
                )}
                {tab === item.id && (
                  <span aria-hidden className="tab-mark absolute inset-x-2 bottom-0 h-[3px] bg-white" />
                )}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-label="使い方"
              aria-haspopup="dialog"
              onClick={() => setHelpOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/50 text-[15px] font-semibold"
            >
              <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                <circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.5v.2" />
              </svg>
            </button>
            <button
              type="button"
              aria-label="エージェントに見直してもらう"
              onClick={() => refresh.mutate()}
              disabled={refresh.isPending}
              className="flex h-9 w-9 items-center justify-center rounded-full text-lg disabled:opacity-40"
            >
              <span aria-hidden className={refresh.isPending ? "animate-spin" : ""}>↻</span>
            </button>
          </div>
        </div>
      </header>

      <main ref={mainRef} className="mx-auto w-full max-w-5xl px-3 pb-10 sm:px-6">
        {helpOpen && (
          <UsageGuide tab={tab} dayOffset={dayOffset} onClose={() => setHelpOpen(false)} />
        )}
        {todosQuery.isPending ? (
          <div className="loading-list" role="status">
            <span className="sr-only">読み込み中</span>
            {[0, 1, 2, 3].map(n => <div key={n} aria-hidden="true" />)}
          </div>
        ) : todosQuery.isError ? (
          <div className="py-16 text-center">
            <p className="text-base">読み込めませんでした。</p>
            <button
              type="button"
              onClick={() => todosQuery.refetch()}
              className="mt-3 rounded-md bg-[var(--primary)] px-5 py-2.5 text-sm font-medium text-[var(--on-primary)]"
            >
              もう一度読み込む
            </button>
          </div>
        ) : (
          <>
            {tab === "timeline" && dayOffset === 0 && focusTask && (
              <section className="focus-task" role="region" key={focusTask.id} aria-label={running ? "実行中" : "次のタスク"}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs tabular-nums">
                    <span style={{ color: categoryColor(focusTask.category) }}>{focusTask.category}</span>
                    {running ? (
                      <span className="live">実行中 · {elapsedLabel(running, now)}</span>
                    ) : <span>次のタスク</span>}
                    {focusTask.estimateMinutes != null && <span>見積 {formatMinutes(focusTask.estimateMinutes)}</span>}
                  </div>
                  <p className="mt-1 break-words text-lg font-semibold leading-tight">{focusTask.title}</p>
                </div>
                {running && (
                  <button disabled={actions.busy} onClick={() => actions.pause.mutate(running.id)}>中断</button>
                )}
                <button disabled={actions.busy} onClick={() => running
                  ? actions.finish.mutate(running)
                  : actions.start.mutate(focusTask.id)}>
                  {running ? "完了" : "開始"}
                </button>
              </section>
            )}
            <section data-view={tab} className="summary mt-3 grid grid-cols-2 gap-2 lg:grid-cols-3" aria-label="概要">
              <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 sm:px-4">
                <div className="grid grid-cols-3 text-center">
                  {[
                    { label: "全て", count: totalCount, hours: totalEstimate },
                    { label: "消化", count: doneToday.length, hours: actualToday },
                    { label: "残り", count: openAll.length, hours: remainingEstimate },
                  ].map((cell) => (
                    <div key={cell.label}>
                      <p className="text-xs text-[var(--dim)]">{cell.label}</p>
                      <p className="text-[20px] font-semibold leading-tight tabular-nums sm:text-[22px]">
                        {cell.count}
                      </p>
                      <p className="text-xs tabular-nums text-[var(--dim)]">
                        {hoursLabel(cell.hours)}
                      </p>
                    </div>
                  ))}
                </div>
                <div
                  className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--border)]"
                  role="progressbar"
                  aria-label="今日の消化率"
                  aria-valuemin={0}
                  aria-valuemax={Math.max(totalCount, 1)}
                  aria-valuenow={doneToday.length}
                >
                  <div
                    className="h-full rounded-full bg-[var(--primary)]"
                    style={{
                      width: totalCount > 0 ? `${(doneToday.length / totalCount) * 100}%` : "0%",
                    }}
                  />
                </div>
              </div>

              <div className="flex min-w-0 flex-col items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-center sm:px-4">
                <p className="text-xs text-[var(--dim)]">
                  {queue.length > 0 ? "キュー終了予定" : "次の締切"}
                </p>
                <p
                  className={`mt-1 text-[24px] font-semibold leading-none tabular-nums sm:text-[26px] ${
                    finishLate ||
                    (queue.length === 0 && nextDue && urgency(nextDue, today) !== "later")
                      ? "text-[var(--alert)]"
                      : ""
                  }`}
                >
                  {queueFinishAt !== null
                    ? clockLabel(queueFinishAt)
                    : queue.length === 0 && nextDue
                      ? dueLabel(nextDue, today)
                      : "--:--"}
                </p>
                <p className="mt-1.5 line-clamp-2 max-w-full break-words text-xs tabular-nums text-[var(--dim)]">
                  {queue.length > 0 ? (
                    <>
                      {queue.length}件
                      {queueRemaining > 0 && <span className="whitespace-nowrap">・残り {formatMinutes(queueRemaining)}</span>}
                      {queueMissingEstimate > 0 && <>・見積未設定 {queueMissingEstimate}件</>}
                      {finishLate && (
                        <span className="font-semibold text-[var(--alert)]">・22:30を過ぎます</span>
                      )}
                    </>
                  ) : nextDue?.dueDate ? (
                    <>
                      {shortDate(nextDue.dueDate, today)}
                      {nextDue.dueTime ? ` ${nextDue.dueTime}` : ""}・{nextDue.title}
                    </>
                  ) : (
                    "キューは空です"
                  )}
                </p>
              </div>

              <div className="hidden rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-3 sm:px-4 lg:block">
                {tab === "timeline" ? (
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 whitespace-nowrap text-[12px] tabular-nums sm:text-[13px]">
                    {[[0, 4], [1, 5], [2, 6], [3, 7]].flatMap((pair) =>
                      pair.map((index) => {
                        const section = DAY_SECTIONS[index];
                        if (!section) return null;
                        const isCurrent = dayOffset === 0 && index === currentSection;
                        return (
                          <p key={section.id} className="flex items-baseline justify-between gap-2">
                            <span
                              className={`font-semibold ${isCurrent ? "text-[var(--link)]" : ""}`}
                              aria-label={isCurrent ? `セクション${section.id}（現在）` : undefined}
                            >
                              {section.id}
                              {isCurrent ? " ●" : ""}
                            </span>
                            <span className={isCurrent ? "font-semibold" : "text-[var(--dim)]"}>
                              {durationClock(sectionTotals[index] ?? 0)}
                            </span>
                          </p>
                        );
                      }),
                    )}
                  </div>
                ) : (
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 whitespace-nowrap text-[12px] tabular-nums sm:text-[13px]">
                  {categoryRemaining.map(({ category, minutes }) => (
                    <p key={category} className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold" style={{ color: categoryColor(category) }}>
                        {CATEGORY_SHORT[category] ?? category}
                      </span>
                      <span className="text-[var(--dim)]">{durationClock(minutes)}</span>
                    </p>
                  ))}
                  <p className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold text-[var(--dim)]">計</span>
                    <span className="text-[var(--dim)]">{durationClock(remainingEstimate)}</span>
                  </p>
                </div>
                )}
              </div>

            </section>

            <div className="view-controls">
              {tab === "timeline" ? (
                <div className="day-picker">
                  <button aria-label="前日" onClick={() => setDayOffset(dayOffset - 1)}>
                    <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M12 4 6 10l6 6" /></svg>
                  </button>
                  <DateJump selected={selectedDate} today={today} todos={all}
                    events={data?.calendarEvents} category={categoryFilter}
                    onPick={date => setDayOffset(daysUntil(date, today))} />
                  <button aria-label="翌日" onClick={() => setDayOffset(dayOffset + 1)}>
                    <svg aria-hidden="true" viewBox="0 0 20 20"><path d="m8 4 6 6-6 6" /></svg>
                  </button>
                  {dayOffset !== 0 && <button className="return-today" onClick={() => setDayOffset(0)}>今日</button>}
                </div>
              ) : (
                <strong>{tab === "review" ? "完了したタスク" : todayLabel(today)}</strong>
              )}
              <label className="category-picker">
                <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M2 5h16M5 10h10M8 15h4" /></svg>
                <span aria-hidden="true" style={{ color: categoryFilter === "すべて" ? undefined : categoryColor(categoryFilter) }}>
                  {categoryFilter}
                </span>
                <select aria-label="分類で絞り込む" value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)}>
                  <option value="すべて">すべての分類</option>
                  {CATEGORIES.map(category => <option key={category} value={category}>{categoryLabel(category)}</option>)}
                </select>
              </label>
              {(tab === "task" || tab === "due") && (
                <button aria-label="検索" aria-expanded={searchOpen} onClick={() => {
                  if (searchOpen) setSearch("");
                  setSearchOpen(!searchOpen);
                }}>
                  <svg aria-hidden="true" viewBox="0 0 20 20">
                    <circle cx="8" cy="8" r="6" /><path d="m12.5 12.5 5.5 5.5" />
                  </svg>
                </button>
              )}
              <button className="memo-toggle" aria-label="メモ表示" title="メモ表示" aria-pressed={detail} onClick={() => setDetail(!detail)}>
                <svg aria-hidden="true" viewBox="0 0 20 20">
                  <path d="M4 2.5h12a1 1 0 0 1 1 1V12l-5 5H4a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1ZM12 17v-5h5M6.5 6h7M6.5 9h5" />
                </svg>
              </button>
              {tab !== "review" && (
                <button className="add-toggle" aria-label="新規タスク" aria-expanded={adding}
                  onClick={() => setAdding(!adding)}>
                  <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M10 3v14M3 10h14" /></svg>
                </button>
              )}
            </div>
            <div className="view-extras flex flex-wrap items-center gap-x-3 gap-y-2 px-1">
              {tab === "timeline" && !data?.calendarSyncedAt && (
                <p className="text-xs text-[var(--dim)]">カレンダー未同期（↻で同期）</p>
              )}
              {tab === "task" && (
                <div className="flex overflow-hidden rounded-md border border-[var(--border)]">
                  {FILTERS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={filter === item.id}
                      onClick={() => setFilter(item.id)}
                      className={`whitespace-nowrap px-2.5 py-1 text-xs sm:text-[13px] ${
                        filter === item.id
                          ? "bg-[var(--primary)] font-semibold text-[var(--on-primary)]"
                          : "bg-[var(--surface)] text-[var(--dim)]"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
              {searchOpen && (tab === "task" || tab === "due") && (
                <div className="task-search">
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7">
                    <circle cx="8" cy="8" r="6" /><path d="m12.5 12.5 5.5 5.5" />
                  </svg>
                  <input ref={searchInput} type="search" aria-label="ToDoを検索"
                    placeholder="タスク名・メモ・分類" value={search}
                    onChange={event => setSearch(event.target.value)} />
                  {(searchQuery || hasFilter) && <output aria-live="polite">{resultCount}件</output>}
                  {search && (
                    <button aria-label="検索語を消す" onClick={() => {
                      setSearch("");
                      searchInput.current?.focus();
                    }}>×</button>
                  )}
                </div>
              )}
              {(tab === "task" || tab === "due") && hasFilter && (
                <button className="reset-filters" onClick={() => {
                  setCategoryFilter("すべて");
                  if (tab === "due") setDueRange("all");
                  else setFilter("all");
                }}>絞り込みを解除</button>
              )}
              {running && (tab !== "timeline" || dayOffset !== 0) && (
                <p className="text-[13px] font-semibold tabular-nums text-[var(--spot)]">
                  実行中：{running.title}（{elapsedLabel(running, now)}
                  {running.estimateMinutes !== null && <> / 見積{running.estimateMinutes}分</>}）
                </p>
              )}
            </div>
            {tab !== "review" && (
              <div ref={composer} hidden={!adding}>
                <AddForm
                  key={tab === "timeline" ? selectedDate : "list"}
                  pinnedDefault={tab === "timeline" && dayOffset === 0}
                  scheduledDateDefault={tab === "timeline" && dayOffset > 0 ? selectedDate : undefined}
                  onAdded={() => { setAdding(false); invalidate(); }}
                  onNotice={setNotice}
                />
              </div>
            )}
            {tab === "review" ? (
              <Review done={done} rowProps={rowProps} />
            ) : tab === "timeline" ? (
              <>
                {columnHeaders}
                {timelineBody}
              </>
            ) : (
              <>
                {tab === "due" && (
                  <div className="deadline-ranges" role="group" aria-label="期限で絞り込む">
                    {ranges.map(range => (
                      <button key={range.id} aria-pressed={dueRange === range.id}
                        onClick={() => setDueRange(range.id)}>
                        {range.label}<strong>{range.items.length}</strong>
                      </button>
                    ))}
                  </div>
                )}
                {columnHeaders}

                {tab === "due" ? (
                  filteredDeadlines.length === 0 ? (
                    <EmptyState
                      text="この条件に合う未完了のタスクはありません。"
                    />
                  ) : (
                    groupByUrgency(filteredDeadlines).map((group) => (
                      <Section key={group.label} label={group.label} alert={group.alert}>
                        {group.items.map((todo) => (
                          <TaskRow
                            key={todo.id}
                            todo={todo}
                            plan={planById.get(todo.id)}
                            {...rowProps}
                          />
                        ))}
                      </Section>
                    ))
                  )
                ) : filter !== "all" ? (
                  visible.length === 0 ? (
                    <EmptyState
                      text={
                        searchQuery ? "検索に合うタスクはありません。" : filter === "done"
                          ? "完了したToDoはまだありません。"
                          : filter === "today"
                            ? "今日までのToDoはありません。"
                            : "今週のToDoはありません。"
                      }
                    />
                  ) : (
                    <Section
                      label={FILTERS.find((item) => item.id === filter)?.label ?? ""}
                      meta={`${visible.length}件`}
                    >
                      {visible.map((todo) => (
                        <TaskRow
                          key={todo.id}
                          todo={todo}
                          plan={planById.get(todo.id)}
                          {...rowProps}
                        />
                      ))}
                    </Section>
                  )
                ) : openSearched.length === 0 && doneSearched.length === 0 ? (
                  <EmptyState
                    text={
                      searchQuery
                        ? "検索に合うToDoはありません。"
                        : "タスクはありません。"
                    }
                  />
                ) : (
                  <>
                    {planSearched.length > 0 && (
                      <Section
                        label="今日のキュー"
                        meta={searchQuery ? `${planSearched.length}件` : `${clockLabel(now)}〜${queueRemaining > 0 ? `（${hoursLabel(queueRemaining)}）` : ""} ${queue.length}件`}
                      >
                        {planSearched.map((item) => {
                          const index = plan.indexOf(item);
                          return (
                          <TaskRow
                            key={item.todo.id}
                            todo={item.todo}
                            plan={item}
                            queueIndex={index}
                            queueLength={plan.length}
                            {...rowProps}
                          />
                          );
                        })}
                      </Section>
                    )}
                    {groupByUrgency(restSearched).map((group) => (
                      <Section key={group.label} label={group.label} alert={group.alert}>
                        {group.items.map((todo) => (
                          <TaskRow key={todo.id} todo={todo} {...rowProps} />
                        ))}
                      </Section>
                    ))}
                    {doneSearched.length > 0 && (
                      <Section label="完了済み" meta={`${doneSearched.length}件`}>
                        {(searchQuery || hasFilter ? doneSearched : doneSearched.slice(0, 5)).map((todo) => (
                          <TaskRow key={todo.id} todo={todo} {...rowProps} />
                        ))}
                      </Section>
                    )}
                    {!searchQuery && !hasFilter && doneSearched.length > 5 && (
                      <button className="w-full py-3 text-sm" onClick={() => {
                        setFilter("done");
                        mainRef.current?.parentElement?.scrollIntoView({ block: "start" });
                      }}>完了済みをすべて表示（{doneSearched.length}件）</button>
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}
      </main>
      {notice && (
        <div role="status" className={`completion-bar app-notice fixed z-30 ${recentDone ? "bottom-safe-offset-20" : "bottom-safe-offset-4"}`}>
          <p>{notice.message}</p>
          <button aria-label="通知を閉じる" onClick={() => showNotice(null)}>×</button>
        </div>
      )}
      {marker && !notice && !helpOpen && !adding && !recentDone && <JumpToNow marker={marker} />}
      {recentDone && actions.recent && (
        <div key={recentDone.id} className="completion-bar fixed bottom-safe-offset-4 z-30" role="status">
          <span aria-hidden="true">✓</span>
          <span className="min-w-0 truncate">{recentDone.title}</span>
          <span>完了</span>
          <button disabled={actions.undo.isPending}
            onClick={() => actions.recent && actions.undo.mutate(actions.recent)}>
            {actions.undo.isPending ? "処理中" : "取り消す"}
          </button>
        </div>
      )}

    </div>
  );
}

/** Gray pill section bar over a plain row list. */
function Section({
  label,
  meta,
  right,
  alert = false,
  children,
}: {
  label: string;
  meta?: string;
  right?: string;
  alert?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="task-group mt-3">
      <h2
        className={`flex items-baseline gap-2 rounded-full px-3 py-1 text-[12px] font-medium sm:gap-2.5 sm:px-4 sm:text-[13px] ${
          alert
            ? "bg-[var(--alert)] font-semibold text-[var(--on-primary)]"
            : "section-band"
        }`}
      >
        {meta && <span className="shrink-0 tabular-nums">{meta}</span>}
        <span className="min-w-0 truncate">{label}</span>
        {right && <span className="ml-auto shrink-0 tabular-nums">{right}</span>}
      </h2>
      <ul>{children}</ul>
    </section>
  );
}

interface RowProps {
  today: string;
  now: number;
  detail: boolean;
  actions: TodoActions;
  onChanged: () => void;
  onNotice: (message: string) => void;
}

/** One mirrored calendar event on the timeline: 予定 chip, estimate = its
 *  length, actual = elapsed so far, exact start/end. Not completable here;
 *  it follows the calendar on the next sync. */
function CalendarRow({ event, now }: { event: CalendarEvent; now: number }) {
  const color = categoryColor(event.category);
  const minutes = eventMinutes(event);
  const startAt = Date.parse(event.startAt);
  const endAt = Date.parse(event.endAt);
  const actual = event.allDay
    ? null
    : now >= endAt
      ? minutes
      : now > startAt
        ? Math.floor((now - startAt) / 60000)
        : null;
  const ongoing = !event.allDay && now >= startAt && now < endAt;
  return (
    <li
      className="task-line relative border-b border-[var(--border)]"
      style={ongoing ? { background: "color-mix(in srgb, var(--link) 7%, transparent)" } : undefined}
    >
      <span aria-hidden className="absolute bottom-0 left-[17px] top-0 w-px bg-[var(--border)] sm:left-[21px]" />
      <div className={`${taskGrid} task-grid relative py-2.5`}>
        <span
          aria-hidden
          className="z-10 flex h-[22px] w-[22px] shrink-0 items-center justify-center justify-self-center self-center rounded-full border-2 text-[11px] font-bold"
          style={{ borderColor: color, background: "var(--bg)", color }}
        >
          ◷
        </span>
        <span className="min-w-0">
          <span className="flex flex-wrap items-baseline gap-x-2 text-xs leading-tight" style={{ color }}>
            <span className="whitespace-nowrap font-medium">{categoryLabel(event.category)}</span>
            <span className="whitespace-nowrap font-semibold text-[var(--link)]">
              予定{event.calendarName ? `・${event.calendarName.trim()}` : ""}
            </span>
            {ongoing && <span className="font-bold text-[var(--link)]">進行中</span>}
            {event.location && <span className="text-[var(--dim)]">{event.location}</span>}
          </span>
          <span className="block break-words text-[14px] font-medium leading-snug sm:text-[15px]" style={{ color }}>
            {event.title}
          </span>
        </span>
        <div className="row-metrics">
          <span className="whitespace-nowrap text-[12px] tabular-nums sm:text-[14px]">
            <span className="metric-label">予定</span>
            {event.allDay ? <span className="text-[var(--dim)]">終日</span> : `${minutes}分`}
          </span>
          <span className={`whitespace-nowrap text-[12px] tabular-nums sm:text-[14px] ${ongoing ? "font-bold text-[var(--link)]" : ""}`}>
            <span className="metric-label">実績</span>
            {actual !== null && actual > 0 ? `${actual}分` : <span className="text-[var(--dim)]">—</span>}
          </span>
          <span className="whitespace-nowrap text-[12px] tabular-nums sm:text-[14px]">
            <span className="metric-label">開始</span>
            {event.allDay ? <span className="text-[var(--dim)]">終日</span> : clockLabel(startAt)}
          </span>
          <span className="whitespace-nowrap text-[12px] tabular-nums sm:text-[14px]">
            <span className="metric-label">終了</span>
            {event.allDay ? <span className="text-[var(--dim)]">—</span> : clockLabel(endAt)}
          </span>
        </div>
        <span />
      </div>
    </li>
  );
}

const actionPaths = {
  start: "M6 3l11 7-11 7Z",
  pause: "M7 4v12M13 4v12",
  finish: "M3 10l5 5 9-10",
  add: "M3 5h10M3 10h6M3 15h6M15 9v8M11 13h8",
  remove: "M3 5h12M3 10h6M3 15h6M11 13h7",
  up: "M10 17V3M4 9l6-6 6 6",
  down: "M10 3v14M4 11l6 6 6-6",
  date: "M3 5h14v12H3ZM6 3v4M14 3v4M3 9h14M8 13h4M10 11v4",
  edit: "M3 17l1-4L14 3l3 3L7 16ZM12 5l3 3",
  delete: "M3 5h14M8 5V3h4v2M5 5l1 12h8l1-12M8 9v5M12 9v5",
};

function ActionIcon({ name }: { name: keyof typeof actionPaths }) {
  return (
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none"
      stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={actionPaths[name]} />
    </svg>
  );
}

function DeadlineEditor({ todo, today, onClose, onChanged }: {
  todo: Todo;
  today: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [date, setDate] = useState(todo.dueDate ?? "");
  const [time, setTime] = useState(todo.dueTime ?? "");
  useLayoutEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  const save = useMutation({
    mutationFn: async () => {
      const result = await api.updateTodo({
        id: todo.id, dueDate: date || null, dueTime: date && time ? time : null,
      });
      if (!result.ok) throw new Error("update failed");
    },
    onSuccess: () => {
      onClose();
      onChanged();
    },
  });
  const presets = [
    { label: "今日", value: today },
    { label: "明日", value: shiftDateKey(today, 1) },
    { label: "1週間後", value: shiftDateKey(today, 7) },
  ];
  if (todo.dueDate) {
    const next = shiftDateKey(todo.dueDate, 1);
    if (!presets.some(item => item.value === next)) presets.push({ label: "期限＋1日", value: next });
  }
  const unchanged = date === (todo.dueDate ?? "") && (!date || time === (todo.dueTime ?? ""));
  return (
    <dialog className="date-sheet deadline-editor" ref={dialog} aria-label="期限の設定"
      onCancel={event => save.isPending ? event.preventDefault() : onClose()}>
      <form onSubmit={event => {
        event.preventDefault();
        if (!unchanged && !save.isPending) save.mutate();
      }}>
        <fieldset disabled={save.isPending}>
          <legend>期限の設定</legend>
          <p className="truncate text-sm text-[var(--dim)]">{todo.title}</p>
          <div className="deadline-presets">
            {presets.map(item => (
              <button key={item.value} type="button" aria-pressed={date === item.value}
                onClick={() => setDate(item.value)}>{item.label}</button>
            ))}
          </div>
          <div className="deadline-fields">
            <label>期限日<input type="date" value={date} onChange={event => setDate(event.target.value)} /></label>
            <label>時刻<input type="time" disabled={!date} value={date ? time : ""}
              onChange={event => setTime(event.target.value)} /></label>
          </div>
          {save.isError && <p role="alert">期限を保存できませんでした。</p>}
          <div className="deadline-actions">
          <button type="button" className="clear-date" disabled={!date}
            onClick={() => { setDate(""); setTime(""); }}>期限なし</button>
            <button type="button" onClick={onClose}>キャンセル</button>
            <button type="submit" disabled={unchanged}>{save.isPending ? "保存中" : "保存"}</button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}

function TaskRow({
  todo,
  plan,
  queueIndex,
  queueLength,
  hideQueueLabel = false,
  rowFooter,
  today,
  now,
  detail,
  actions,
  onChanged,
  onNotice,
}: {
  todo: Todo;
  plan?: QueuePlanItem;
  queueIndex?: number;
  queueLength?: number;
  hideQueueLabel?: boolean;
  rowFooter?: React.ReactNode;
} & RowProps) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const isDone = todo.status === "done";
  const running = todo.startedAt !== null;
  const color = categoryColor(todo.category);
  const spent = spentMinutes(todo, now);

  const toggle = useMutation({
    mutationFn: () => api.setTodoDone({ id: todo.id, done: false }),
    onSuccess: onChanged,
    onError: () => onNotice("更新できませんでした。もう一度お試しください。"),
  });
  const pin = useMutation({
    mutationFn: () => api.updateTodo({ id: todo.id, pinned: !todo.pinned }),
    onSuccess: onChanged,
    onError: () => onNotice("更新できませんでした。もう一度お試しください。"),
  });
  const [editingDeadline, setEditingDeadline] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.deleteTodo({ id: todo.id }),
    onSuccess: () => {
      onNotice(`「${todo.title}」を削除しました。`);
      onChanged();
    },
    onError: () => onNotice("削除できませんでした。もう一度お試しください。"),
  });

  if (editing) {
    return (
      <li>
        <EditForm
          todo={todo}
          onDone={() => {
            setEditing(false);
            setExpanded(false);
            onChanged();
          }}
          onCancel={() => setEditing(false)}
          onNotice={onNotice}
        />
      </li>
    );
  }

  const scheduledStartAt = scheduledAt(todo);
  const startCell = running && todo.startedAt
    ? clockLabel(Date.parse(todo.startedAt))
    : (isDone || spent > 0) && todo.firstStartedAt
      ? clockLabel(Date.parse(todo.firstStartedAt))
      : plan?.startAt != null
        ? clockLabel(plan.startAt)
        : scheduledStartAt !== null
          ? clockLabel(scheduledStartAt)
          : null;
  const finishCell = isDone && todo.completedAt
    ? clockLabel(Date.parse(todo.completedAt))
    : plan?.finishAt != null
      ? clockLabel(plan.finishAt)
      : scheduledStartAt !== null && todo.estimateMinutes !== null
        ? clockLabel(scheduledStartAt + todo.estimateMinutes * 60000)
        : null;

  const actionButton = "text-[13px] font-medium disabled:opacity-40";

  return (
    <li
      className="task-line relative border-b border-[var(--border)]"
      style={running ? { background: "color-mix(in srgb, var(--spot) 6%, transparent)" } : undefined}
    >
      {/* Timeline line through the check circles. */}
      <span aria-hidden className="absolute bottom-0 left-[17px] top-0 w-px bg-[var(--border)] sm:left-[21px]" />
      <div className={`${taskGrid} task-grid relative py-2.5`}>
        <button
          type="button"
          aria-label={isDone ? `「${todo.title}」を未完了に戻す` : `「${todo.title}」を完了にする`}
          aria-pressed={isDone}
          onClick={() => isDone ? toggle.mutate() : actions.finish.mutate(todo)}
          disabled={toggle.isPending || actions.busy || actions.undo.isPending}
          className="z-10 flex h-8 min-h-8 w-7 shrink-0 items-center justify-center self-center"
        >
          <span
            aria-hidden
            className="flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 text-[12px] font-bold"
            style={
              isDone
                ? { borderColor: color, background: color, color: "#fff" }
                : { borderColor: color, background: "var(--bg)", color: "transparent" }
            }
          >
            {running ? (
              <span className="h-2 w-2 rounded-full bg-[var(--spot)]" />
            ) : (
              "✓"
            )}
          </span>
        </button>

        <div className="task-copy min-w-0">
          <span
            className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-tight"
            style={{ color }}
          >
            <span className="whitespace-nowrap font-medium">{categoryLabel(todo.category)}</span>
            {running && <span className="font-bold text-[var(--spot)]">実行中</span>}
            {todo.pinned && !isDone && !running && !hideQueueLabel && (
              <span className="font-semibold text-[var(--spot)]">今日のキュー</span>
            )}
            {todo.scheduledDate && todo.scheduledTime && !isDone && (
              <span className="task-meta text-[var(--link)]">
                <svg viewBox="0 0 16 16" role="img" aria-label="配置">
                  <title>配置</title>
                  <circle cx="8" cy="8" r="6.3" /><path d="M8 4v4l3 1.5" />
                </svg>
                {hideQueueLabel ? todo.scheduledTime : `${shortDate(todo.scheduledDate, today)} ${todo.scheduledTime}`}
              </span>
            )}
            {todo.priority === 1 && !isDone && (
              <span className="task-meta text-[var(--spot)]">
                <svg viewBox="0 0 16 16" role="img" aria-label="優先度高">
                  <title>優先度高</title>
                  <path d="M3 14V2" /><path fill="currentColor" d="M3 2h10l-2 3.5L13 9H3Z" />
                </svg>
              </span>
            )}
            {todo.dueDate && !isDone && (
              <span
                className="task-meta"
                style={{ color: urgencyColor(todo, today) }}
              >
                <svg viewBox="0 0 16 16" role="img" aria-label="締切">
                  <title>締切</title>
                  <rect x="1.8" y="3" width="12.4" height="11" rx="2" />
                  <path d="M5 1.5v3m6-3v3M2 6.5h12" />
                </svg>
                <span>{shortDate(todo.dueDate, today)}{todo.dueTime ? ` ${todo.dueTime}` : ""}</span>
                <span>{dueLabel(todo, today)}</span>
              </span>
            )}
            {isDone && todo.completedAt && (
              <span className="tabular-nums text-[var(--dim)]">
                {new Date(todo.completedAt).toLocaleDateString("ja-JP", {
                  timeZone: "Asia/Tokyo",
                  month: "numeric",
                  day: "numeric",
                })}{" "}
                完了
              </span>
            )}
            {todo.source === "assistant" && detail && (
              <span className="text-[var(--dim)]">エージェントが追加</span>
            )}
          </span>
          <span
            className={`block break-words text-[14px] font-medium leading-snug sm:text-[15px] ${isDone ? "opacity-60" : ""}`}
          >
            {todo.title}
          </span>
          {detail && todo.note && (
            <span className="mt-0.5 block text-[13px] leading-relaxed text-[var(--dim)]">
              {todo.note}
            </span>
          )}
        </div>

        <div className="row-metrics">
          <span className="whitespace-nowrap text-[12px] tabular-nums sm:text-[14px]">
            <span className="metric-label">見積</span>
            {todo.estimateMinutes !== null ? (
              `${todo.estimateMinutes}分`
            ) : (
              <span className="text-[11px] text-[var(--dim)] sm:text-[13px]">未設定</span>
            )}
          </span>
          <span
            className={`whitespace-nowrap text-[12px] tabular-nums sm:text-[14px] ${
              running || (todo.estimateMinutes !== null && spent > todo.estimateMinutes)
                ? "font-bold text-[var(--spot)]"
                : ""
            }`}
          >
            <span className="metric-label">実績</span>
            {spent > 0 ? `${spent}分` : <span className="text-[var(--dim)]">—</span>}
          </span>
          <span className={`whitespace-nowrap text-[12px] tabular-nums sm:text-[14px] ${running ? "font-bold text-[var(--spot)]" : ""}`}>
            <span className="metric-label">開始</span>
            {startCell ?? <span className="text-[var(--dim)]">—</span>}
          </span>
          <span className="whitespace-nowrap text-[12px] tabular-nums sm:text-[14px]">
            <span className="metric-label">終了</span>
            {finishCell ?? <span className="text-[var(--dim)]">—</span>}
          </span>
        </div>
        <button
          type="button"
          aria-label={`「${todo.title}」の操作`}
          aria-expanded={expanded}
          onClick={() => {
            setConfirmingDelete(false);
            setExpanded(!expanded);
          }}
          className="flex h-8 min-h-8 w-7 items-center justify-center text-base font-bold tracking-widest text-[var(--text)] sm:w-9"
        >
          <span aria-hidden>{expanded ? "×" : "…"}</span>
        </button>
      </div>

      {running && (
        <div className="relative flex items-center gap-2 pb-2.5 pl-[36px] sm:pl-[44px] pr-2">
          <div
            className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--border)]"
            role="progressbar"
            aria-label={`「${todo.title}」の見積もりに対する進捗`}
            aria-valuemin={0}
            aria-valuemax={todo.estimateMinutes ?? Math.max(spent, 1)}
            aria-valuenow={Math.min(spent, todo.estimateMinutes ?? spent)}
          >
            <div
              className="h-full rounded-full bg-[var(--spot)] transition-[width] duration-500"
              style={{
                width:
                  todo.estimateMinutes !== null
                    ? `${Math.min(100, (spent / todo.estimateMinutes) * 100)}%`
                    : "100%",
                opacity: todo.estimateMinutes !== null ? 1 : 0.35,
              }}
            />
          </div>
          <span className="shrink-0 text-xs font-semibold tabular-nums text-[var(--spot)]">
            {elapsedLabel(todo, now)}
            {todo.estimateMinutes !== null &&
              (spent >= todo.estimateMinutes
                ? `・${spent - todo.estimateMinutes}分超過`
                : `・残り約${todo.estimateMinutes - spent}分`)}
          </span>
        </div>
      )}
      {expanded && (
        <div data-confirming={confirmingDelete} className="row-tools relative">
          {confirmingDelete ? (
            <>
              <span className="text-sm">削除しますか？</span>
              <button
                type="button"
                onClick={() => remove.mutate()}
                disabled={remove.isPending}
                className={`${actionButton} font-semibold text-[var(--alert)]`}
              >
                削除する
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                className={actionButton}
              >
                やめる
              </button>
            </>
          ) : (
            <>
              {!isDone && (
                <div className="run-controls">
                  {running && (
                    <button type="button" aria-label={`「${todo.title}」を中断する`}
                      onClick={() => actions.pause.mutate(todo.id)} disabled={actions.busy}>
                      <ActionIcon name="pause" />中断
                    </button>
                  )}
                  <button type="button" className="run-action" disabled={actions.busy}
                    aria-label={`「${todo.title}」を${running ? "完了" : "開始"}する`}
                    onClick={() => running ? actions.finish.mutate(todo) : actions.start.mutate(todo.id)}>
                    <ActionIcon name={running ? "finish" : "start"} />{running ? "完了" : "開始"}
                  </button>
                </div>
              )}
              <div className="task-icons" role="group" aria-label={`「${todo.title}」の管理`}>
                {!isDone && !running && (
                  <button type="button" title={todo.pinned ? "キューから外す" : "今日のキューに入れる"}
                    aria-label={`「${todo.title}」を${todo.pinned ? "キューから外す" : "今日のキューに入れる"}`}
                    onClick={() => pin.mutate()} disabled={pin.isPending}>
                    <ActionIcon name={todo.pinned ? "remove" : "add"} />
                  </button>
                )}
                {queueIndex !== undefined && queueLength !== undefined && (
                  <>
                    <button type="button" title="上へ" aria-label={`「${todo.title}」をキューで上へ`}
                      onClick={() => actions.move.mutate({ id: todo.id, direction: "up" })}
                      disabled={actions.busy || queueIndex === 0}>
                      <ActionIcon name="up" />
                    </button>
                    <button type="button" title="下へ" aria-label={`「${todo.title}」をキューで下へ`}
                      onClick={() => actions.move.mutate({ id: todo.id, direction: "down" })}
                      disabled={actions.busy || queueIndex === queueLength - 1}>
                      <ActionIcon name="down" />
                    </button>
                  </>
                )}
                {!isDone && (
                  <button type="button" title="期限を設定" aria-haspopup="dialog"
                    aria-label={`「${todo.title}」の期限を設定`}
                    onClick={() => setEditingDeadline(true)}>
                    <ActionIcon name="date" />
                  </button>
                )}
                <button type="button" title="編集" aria-label={`「${todo.title}」を編集`}
                  onClick={() => setEditing(true)}>
                  <ActionIcon name="edit" />
                </button>
                <button type="button" title="削除" aria-label={`「${todo.title}」を削除`}
                  onClick={() => setConfirmingDelete(true)}>
                  <ActionIcon name="delete" />
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {editingDeadline && (
        <DeadlineEditor todo={todo} today={today} onClose={() => setEditingDeadline(false)} onChanged={onChanged} />
      )}
      {rowFooter && (
        <div className="relative pb-3 pl-[36px] sm:pl-[44px] pr-2">{rowFooter}</div>
      )}
    </li>
  );
}

/** Quick placement on the timeline: pick an estimate and join today's queue. */
function CandidateActions({
  todo,
  mode,
  onChanged,
  onNotice,
}: {
  todo: Todo;
  mode: "pin" | "estimate";
  onChanged: () => void;
  onNotice: (message: string) => void;
}) {
  const place = useMutation({
    mutationFn: (estimateMinutes: number | null) =>
      api.updateTodo({
        id: todo.id,
        pinned: true,
        ...(estimateMinutes !== null ? { estimateMinutes } : {}),
      }),
    onSuccess: () => {
      onNotice(`「${todo.title}」をタイムラインに配置しました。`);
      onChanged();
    },
    onError: () => onNotice("配置できませんでした。もう一度お試しください。"),
  });
  const chip =
    "rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--dim)] disabled:opacity-40";
  return (
    <div data-guide-pin={mode === "pin" ? "" : undefined} className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs text-[var(--dim)]">
        {mode === "estimate" ? "見積もりを設定：" : "配置："}
      </span>
      {ESTIMATE_PRESETS.map((preset) => (
        <button
          key={preset}
          type="button"
          aria-label={`「${todo.title}」を見積もり${formatMinutes(preset)}でタイムラインに配置`}
          onClick={() => place.mutate(preset)}
          disabled={place.isPending}
          className={chip}
        >
          {formatMinutes(preset)}
        </button>
      ))}
      {mode === "pin" && todo.estimateMinutes !== null && (
        <button
          type="button"
          aria-label={`「${todo.title}」をタイムラインに配置`}
          onClick={() => place.mutate(null)}
          disabled={place.isPending}
          className={`${chip} border-[var(--link)] font-semibold text-[var(--link)]`}
        >
          今日やる
        </button>
      )}
    </div>
  );
}

/** Review tab: today's actuals, estimate-vs-actual by category, done log. */
function Review({ done, rowProps }: { done: Todo[]; rowProps: RowProps }) {
  const [date, setDate] = useState<string | null>(null);
  const selected = date ? done.filter(todo =>
    todo.completedAt && tokyoDateKey(Date.parse(todo.completedAt)) === date
  ) : done;
  const logged = selected.filter(todo => todo.estimateMinutes !== null && todo.actualMinutes !== null);
  const estimateSum = logged.reduce((sum, todo) => sum + (todo.estimateMinutes ?? 0), 0);
  const actualSum = logged.reduce((sum, todo) => sum + (todo.actualMinutes ?? 0), 0);
  const byCategory = CATEGORIES.map((category) => {
    const items = logged.filter((todo) => todo.category === category);
    return {
      category,
      estimate: items.reduce((sum, todo) => sum + (todo.estimateMinutes ?? 0), 0),
      actual: items.reduce((sum, todo) => sum + (todo.actualMinutes ?? 0), 0),
      count: items.length,
    };
  }).filter((row) => row.count > 0);
  const maxMinutes = Math.max(1, ...byCategory.flatMap((row) => [row.estimate, row.actual]));
  const delta = actualSum - estimateSum;
  const lastDays = Array.from({ length: 7 }, (_, i) => {
    const key = shiftDateKey(rowProps.today || localDateKey(rowProps.now), i - 6);
    const items = done.filter(
      (todo) => todo.completedAt && localDateKey(Date.parse(todo.completedAt)) === key,
    );
    const [y = 1970, m = 1, d = 1] = key.split("-").map(Number);
    const weekday = ["日", "月", "火", "水", "木", "金", "土"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? "";
    return {
      key,
      label: `${d}(${weekday})`,
      count: items.length,
      minutes: items.reduce((sum, todo) => sum + (todo.actualMinutes ?? 0), 0),
    };
  });
  const maxDayMinutes = Math.max(1, ...lastDays.map((day) => day.minutes));

  return (
    <div className="mt-3">
      <Section label="直近7日の実績" right="日付で絞り込み">
        <li className="pt-2">
          <div className="week-chart" role="group" aria-label="完了日で絞り込む">
            {lastDays.map((day, index) => (
              <button key={day.key} aria-pressed={date === day.key}
                aria-label={`${day.label} 完了${day.count}件 実績${formatMinutes(day.minutes)}`}
                onClick={() => setDate(date === day.key ? null : day.key)}
                className="flex min-w-0 flex-1 flex-col items-center gap-1">
                <span className="text-[11px] tabular-nums text-[var(--dim)]">
                  {`${day.count}件`}
                </span>
                <span className="flex h-16 w-full items-end rounded-sm bg-[var(--border)]/50">
                  <span
                    className="day-bar w-full rounded-sm"
                    style={{
                      height: `${Math.max(day.minutes > 0 ? 6 : 0, (day.minutes / maxDayMinutes) * 100)}%`,
                      background: date === day.key || (!date && index === 6) ? "var(--primary)" : "var(--bar-muted)",
                    }}
                  />
                </span>
                <span className="text-[11px]">{index === 6 ? "今日" : day.label}</span>
              </button>
            ))}
          </div>
        </li>
      </Section>
      <section className="review-total" key={date ?? "all"} aria-live="polite">
        <div className="flex items-center justify-between">
          <strong>{date ? todayLabel(date) : "全期間"} · 完了 {selected.length}件</strong>
          {date && <button onClick={() => setDate(null)}>全期間に戻す</button>}
        </div>
        <p className="my-2 text-2xl font-semibold">実績 {formatMinutes(selected.reduce((n,t) => n + (t.actualMinutes ?? 0), 0))}</p>
        {logged.length ? (
          <p>見積 {formatMinutes(estimateSum)} → 実績 {formatMinutes(actualSum)}（{logged.length}件）<br />
            {delta === 0 ? "見積どおり" : `見積より${formatMinutes(Math.abs(delta))}${delta > 0 ? "超過" : "短縮"}`}
          </p>
        ) : <p>見積と実績がそろうと差を表示します。</p>}
      </section>

      {byCategory.length > 0 && (
        <Section label="分類ごとの見積と実績">
          {byCategory.map((row) => (
            <li key={row.category} className="border-b border-[var(--border)] px-2 py-3">
              <p className="flex items-baseline justify-between text-sm">
                <span className="font-semibold" style={{ color: categoryColor(row.category) }}>
                  {categoryLabel(row.category)}
                </span>
                <span className="tabular-nums text-[var(--dim)]">
                  見積 {row.estimate}分 → 実績 {row.actual}分（{row.count}件）
                </span>
              </p>
              <div className="mt-2 space-y-1">
                <div className="h-2 overflow-hidden rounded-full bg-[var(--border)]">
                  <div
                    className="h-full rounded-full opacity-40"
                    style={{
                      width: `${(row.estimate / maxMinutes) * 100}%`,
                      background: categoryColor(row.category),
                    }}
                  />
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[var(--border)]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${(row.actual / maxMinutes) * 100}%`,
                      background: categoryColor(row.category),
                    }}
                  />
                </div>
              </div>
            </li>
          ))}
        </Section>
      )}

      {selected.length === 0 ? (
        <EmptyState text="この期間の完了ログはありません。" />
      ) : (
        <Section label="完了ログ" meta={`${selected.length}件`}>
          {selected.map((todo) => (
            <TaskRow key={todo.id} todo={todo} {...rowProps} />
          ))}
        </Section>
      )}
    </div>
  );
}

function parseEstimate(value: string): number | null | "invalid" {
  if (!value.trim()) return null;
  const minutes = Number(value);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return "invalid";
  return minutes;
}

const ESTIMATE_PRESETS = [15, 30, 60, 120];

function EstimateField({
  value,
  onChange,
  fieldProps,
}: {
  value: string;
  onChange: (value: string) => void;
  fieldProps: Record<string, unknown>;
}) {
  return (
    <div>
      <div className="flex items-center gap-2">
        <input
          {...fieldProps}
          aria-label="見積もり（分）"
          placeholder="30"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={`${inputClass} mt-1.5 font-normal`}
        />
        <span className="shrink-0 text-sm text-[var(--dim)]">分</span>
      </div>
      <div className="estimate-options">
        {ESTIMATE_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            aria-label={`見積もりを${formatMinutes(preset)}にする`}
            aria-pressed={value === String(preset)}
            onClick={() => onChange(value === String(preset) ? "" : String(preset))}
            className={`rounded-full border px-2.5 py-1 text-xs ${
              value === String(preset)
                ? "border-[var(--link)] font-semibold text-[var(--link)]"
                : "border-[var(--border)] text-[var(--dim)]"
            }`}
          >
            {formatMinutes(preset)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Inline add row: light-gray + circle and the task-name input. */
function AddForm({
  pinnedDefault = false,
  scheduledDateDefault,
  onAdded,
  onNotice,
}: {
  pinnedDefault?: boolean;
  scheduledDateDefault?: string;
  onAdded: () => void;
  onNotice: (message: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [titleError, setTitleError] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("");
  const [scheduledDate, setScheduledDate] = useState(scheduledDateDefault ?? "");
  const [scheduledTime, setScheduledTime] = useState("");
  const [category, setCategory] = useState<string>("その他");
  const [priority, setPriority] = useState("2");
  const [estimate, setEstimate] = useState("");
  const [estimateError, setEstimateError] = useState("");
  const [note, setNote] = useState("");
  const [expanded, setExpanded] = useState(false);

  const add = useMutation({
    mutationFn: () => {
      const parsed = parseEstimate(estimate);
      return api.addTodo({
        title: title.trim(),
        note: note.trim() || undefined,
        category,
        dueDate: dueDate || null,
        dueTime: dueDate && dueTime ? dueTime : null,
        priority: Number(priority),
        pinned: scheduledDate ? undefined : pinnedDefault || undefined,
        estimateMinutes: typeof parsed === "number" ? parsed : undefined,
        scheduledDate: scheduledDate || null,
        scheduledTime: scheduledDate && scheduledTime ? scheduledTime : null,
        source: "user",
      });
    },
    onSuccess: (result) => {
      setExpanded(false);
      setTitle("");
      setNote("");
      setDueDate("");
      setDueTime("");
      setScheduledTime("");
      setEstimate("");
      setTitleError("");
      setEstimateError("");
      onNotice(result.deduped ? "同じToDoが既にあるので、追加しませんでした。" : "追加しました。");
      onAdded();
    },
    onError: () => onNotice("追加できませんでした。もう一度お試しください。"),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      setTitleError("タイトルを入力してください。");
      return;
    }
    if (parseEstimate(estimate) === "invalid") {
      setEstimateError("見積もりは1〜1440分で入力してください。");
      return;
    }
    add.mutate();
  };

  return (
    <form onSubmit={submit} className="composer">
      <div className="composer-bar">
        <input
          {...FIELDS.addTodo.title}
          aria-label="新しいToDoのタイトル"
          placeholder="新しいタスク" enterKeyHint="done"
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            setTitleError("");
          }}
          className="min-w-0 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--link)]"
        />
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="composer-options"
        >
          詳細 <span aria-hidden>⌄</span>
        </button>
        <button type="submit" aria-label="タスクを追加" disabled={add.isPending || !title.trim()}>
          {add.isPending ? "追加中" : "追加"}
        </button>
      </div>
      {!expanded && (title.trim() || estimate) && (
        <div className="quick-estimate">
          <span className="text-xs text-[var(--dim)]">見積：</span>
          {ESTIMATE_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-label={`新しいToDoの見積もりを${formatMinutes(preset)}にする`}
              aria-pressed={estimate === String(preset)}
              onClick={() => setEstimate(estimate === String(preset) ? "" : String(preset))}
              className={`rounded-full border px-2.5 py-1 text-xs ${
                estimate === String(preset)
                  ? "border-[var(--link)] font-semibold text-[var(--link)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
              }`}
            >
              {formatMinutes(preset)}
            </button>
          ))}
        </div>
      )}
      {titleError && <p className="mt-2 pl-9 text-sm font-semibold text-[var(--alert)]">{titleError}</p>}
      {expanded && (
        <div className="composer-details task-fields relative mt-3 grid grid-cols-2">
          <label className="text-xs font-medium text-[var(--dim)]">
            期限
            <input
              type="date"
              aria-label="期限"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
              className={`${inputClass} mt-1.5 font-normal`}
            />
          </label>
          <label className="text-xs font-medium text-[var(--dim)]">
            時刻（任意）
            <input
              type="time"
              aria-label="時刻"
              value={dueTime}
              onChange={(event) => setDueTime(event.target.value)}
              className={`${inputClass} mt-1.5 font-normal`}
            />
          </label>
          <label className="text-xs font-medium text-[var(--dim)]">
            配置日（タイムライン）
            <input
              type="date"
              aria-label="配置日"
              value={scheduledDate}
              onChange={(event) => setScheduledDate(event.target.value)}
              className={`${inputClass} mt-1.5 font-normal`}
            />
          </label>
          <label className="text-xs font-medium text-[var(--dim)]">
            開始時刻（配置）
            <input
              type="time"
              aria-label="配置の開始時刻"
              value={scheduledTime}
              onChange={(event) => setScheduledTime(event.target.value)}
              className={`${inputClass} mt-1.5 font-normal`}
            />
          </label>
          <label className="text-xs font-medium text-[var(--dim)]">
            分類
            <select
              aria-label="分類"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className={`${inputClass} mt-1.5 font-normal`}
            >
              {CATEGORIES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-[var(--dim)]">
            優先度
            <select
              aria-label="優先度"
              value={priority}
              onChange={(event) => setPriority(event.target.value)}
              className={`${inputClass} mt-1.5 font-normal`}
            >
              <option value="1">高</option>
              <option value="2">通常</option>
              <option value="3">低</option>
            </select>
          </label>
          <div className="text-xs font-medium text-[var(--dim)]">
            見積もり
            <EstimateField
              value={estimate}
              onChange={(value) => {
                setEstimate(value);
                setEstimateError("");
              }}
              fieldProps={FIELDS.addTodo.estimateMinutes}
            />
            {estimateError && <p className="mt-1.5 text-sm font-semibold text-[var(--alert)]">{estimateError}</p>}
          </div>
          <label className="text-xs font-medium text-[var(--dim)]">
            メモ
            <input
              {...FIELDS.addTodo.note}
              aria-label="メモ"
              placeholder="補足があれば"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className={`${inputClass} mt-1.5 font-normal`}
            />
          </label>
          <button className="col-span-2" type="submit" disabled={add.isPending || !title.trim()}>
            {add.isPending ? "追加中" : "タスクを追加"}
          </button>
        </div>
      )}
    </form>
  );
}

function EditForm({
  todo,
  onDone,
  onCancel,
  onNotice,
}: {
  todo: Todo;
  onDone: () => void;
  onCancel: () => void;
  onNotice: (message: string) => void;
}) {
  const [title, setTitle] = useState(todo.title);
  const [titleError, setTitleError] = useState("");
  const [note, setNote] = useState(todo.note);
  const [dueDate, setDueDate] = useState(todo.dueDate ?? "");
  const [dueTime, setDueTime] = useState(todo.dueTime ?? "");
  const [scheduledDate, setScheduledDate] = useState(todo.scheduledDate ?? "");
  const [scheduledTime, setScheduledTime] = useState(todo.scheduledTime ?? "");
  const [category, setCategory] = useState(todo.category);
  const [priority, setPriority] = useState(String(todo.priority));
  const [estimate, setEstimate] = useState(
    todo.estimateMinutes !== null ? String(todo.estimateMinutes) : "",
  );
  const [estimateError, setEstimateError] = useState("");

  const dialog = useRef<HTMLDialogElement>(null);
  const [discard, setDiscard] = useState(false);
  const [dirty, setDirty] = useState(false);
  const cancel = () => dirty ? setDiscard(true) : onCancel();
  useLayoutEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  const save = useMutation({
    mutationFn: () => {
      const parsed = parseEstimate(estimate);
      return api.updateTodo({
        id: todo.id,
        title: title.trim(),
        note: note.trim(),
        category,
        dueDate: dueDate || null,
        dueTime: dueDate && dueTime ? dueTime : null,
        priority: Number(priority),
        estimateMinutes: parsed === "invalid" ? undefined : parsed,
        scheduledDate: scheduledDate || null,
        scheduledTime: scheduledDate && scheduledTime ? scheduledTime : null,
      });
    },
    onSuccess: result => {
      if (!result.ok) { setTitleError("保存できませんでした。タスクを確認してください。"); return; }
      onNotice("保存しました。");
      onDone();
    },
    onError: () => setTitleError("保存できませんでした。もう一度お試しください。"),
  });

  return (
    <dialog ref={dialog} className="date-sheet edit-sheet" aria-label="タスクを編集"
      onCancel={event => {
        event.preventDefault();
        if (!save.isPending) discard ? setDiscard(false) : cancel();
      }}>
    <form onChange={() => setDirty(true)}
      onSubmit={(event) => {
        event.preventDefault();
        if (!title.trim()) {
          setTitleError("タイトルを入力してください。");
          return;
        }
        if (parseEstimate(estimate) === "invalid") {
          setEstimateError("見積もりは1〜1440分で入力してください。");
          return;
        }
        save.mutate();
      }}
    >
      <fieldset disabled={save.isPending} hidden={discard}>
      <legend className="mb-3 text-lg font-semibold">タスクを編集</legend>
      <input
        {...FIELDS.updateTodo.title}
        aria-label="タイトル"
        value={title}
        onChange={(event) => {
          setTitle(event.target.value);
          setTitleError("");
        }}
        className={inputClass}
      />
      {titleError && <p className="mt-2 text-sm font-semibold text-[var(--alert)]">{titleError}</p>}
      <div className="task-fields mt-3 grid grid-cols-2">
        <label className="text-xs font-medium text-[var(--dim)]">
          期限
          <input
            type="date"
            aria-label="期限"
            value={dueDate}
            onChange={(event) => setDueDate(event.target.value)}
            className={`${inputClass} mt-1.5 font-normal`}
          />
        </label>
        <label className="text-xs font-medium text-[var(--dim)]">
          時刻（任意）
          <input
            type="time"
            aria-label="時刻"
            value={dueTime}
            onChange={(event) => setDueTime(event.target.value)}
            className={`${inputClass} mt-1.5 font-normal`}
          />
        </label>
        <label className="text-xs font-medium text-[var(--dim)]">
          配置日（タイムライン）
          <input
            type="date"
            aria-label="配置日"
            value={scheduledDate}
            onChange={(event) => setScheduledDate(event.target.value)}
            className={`${inputClass} mt-1.5 font-normal`}
          />
        </label>
        <label className="text-xs font-medium text-[var(--dim)]">
          開始時刻（配置）
          <input
            type="time"
            aria-label="配置の開始時刻"
            value={scheduledTime}
            onChange={(event) => setScheduledTime(event.target.value)}
            className={`${inputClass} mt-1.5 font-normal`}
          />
        </label>
        <label className="text-xs font-medium text-[var(--dim)]">
          分類
          <select
            aria-label="分類"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className={`${inputClass} mt-1.5 font-normal`}
          >
            {CATEGORIES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
            {!CATEGORIES.includes(category as (typeof CATEGORIES)[number]) && (
              <option value={category}>{category}</option>
            )}
          </select>
        </label>
        <label className="text-xs font-medium text-[var(--dim)]">
          優先度
          <select
            aria-label="優先度"
            value={priority}
            onChange={(event) => setPriority(event.target.value)}
            className={`${inputClass} mt-1.5 font-normal`}
          >
            <option value="1">高</option>
            <option value="2">通常</option>
            <option value="3">低</option>
          </select>
        </label>
        <div className="text-xs font-medium text-[var(--dim)]">
          見積もり
          <EstimateField
            value={estimate}
            onChange={(value) => {
              setDirty(true);
              setEstimate(value);
              setEstimateError("");
            }}
            fieldProps={FIELDS.updateTodo.estimateMinutes}
          />
          {estimateError && <p className="mt-1.5 text-sm font-semibold text-[var(--alert)]">{estimateError}</p>}
        </div>
        <label className="text-xs font-medium text-[var(--dim)]">
          メモ
          <input
            {...FIELDS.updateTodo.note}
            aria-label="メモ"
            placeholder="補足があれば"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className={`${inputClass} mt-1.5 font-normal`}
          />
        </label>
      </div>
      <div className="edit-actions mt-3 flex flex-row-reverse gap-2">
        <button
          type="submit"
          disabled={save.isPending}
          className="rounded-md bg-[var(--primary)] px-6 py-2.5 text-base font-medium text-[var(--on-primary)] disabled:opacity-50"
        >
          保存
        </button>
        <button
          type="button"
          onClick={cancel}
          className="rounded-md border border-[var(--border)] px-6 py-2.5 text-base text-[var(--dim)]"
        >
          キャンセル
        </button>
      </div>
      </fieldset>
      {discard && (
        <div role="alert">
          <p>変更を破棄しますか？</p>
          <div className="edit-actions mt-3 flex justify-end gap-2">
            <button type="button" onClick={() => setDiscard(false)}>編集に戻る</button>
            <button type="button" onClick={onCancel}>破棄する</button>
          </div>
        </div>
      )}
    </form>
    </dialog>
  );
}
