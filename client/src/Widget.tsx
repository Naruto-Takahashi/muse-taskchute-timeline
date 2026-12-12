import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { widgetId } from "./spaceTarget";
import {
  CATEGORIES,
  DAY_SECTIONS,
  dueLabel,
  eventOnDate,
  formatMinutes,
  scheduledAt,
  sectionIndexFor,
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
import { WidgetFrame } from "./widget-kit";

/** Category project colours that follow the host's light/dark choice. */
const CATEGORY_COLORS: Record<string, string> = {
  仕事: "#4cc38a",
  学習: "#ff6b57",
  プロジェクト: "#5db2f5",
  生活: "#ffa14d",
  その他: "#b3a6f5",
};

function categoryColor(category: string): string {
  return CATEGORY_COLORS[category] ?? CATEGORY_COLORS["その他"] ?? "#b3a6f5";
}

/** Achromatic highlights, matching the Space: colour is for categories
 *  only, so 現在 / 実行中 / 予定 / urgency read in white and light gray. */
const HIGHLIGHT = "#ffffff";
const HIGHLIGHT_SOFT = "#d8d8de";
const DIM = "#a7a7ad";

const clockLabel = tokyoClockLabel;

function categoryLabel(category: string): string {
  const index = CATEGORIES.indexOf(category as (typeof CATEGORIES)[number]);
  return `${String(index >= 0 ? index + 1 : 9).padStart(2, "0")}.${category}`;
}

type RowVariant = "done" | "queue" | "timed" | "scheduled" | "calendar" | "unplaced" | "candidate";

type Entry =
  | { kind: "band"; key: string; letter?: string; time?: string; label: string; right: string; current?: boolean }
  | { kind: "marker"; key: string }
  | {
      kind: "row";
      key: string;
      todo?: Todo;
      event?: CalendarEvent;
      variant: RowVariant;
      startAt: number | null;
      finishAt: number | null;
    };

/**
 * Read-only glance at today. On top, a card for the task to look at first
 * (the running one, else the head of the queue). Under it the rest of the
 * day: medium lists the next rows on one line each; large adds the A–H
 * section bands and the 現在 line, like the Space's timeline. Small and
 * watch boxes show only the card. Tapping opens the Space: the home-screen
 * widget is a picture the host takes of this page, so nothing here can be
 * pressed, and nothing counts seconds (the picture refreshes about hourly).
 */
export function Widget() {
  // Measure the box ourselves (and again after mount) so the timeline
  // fills the space the host actually gave us, row by row.
  const [box, setBox] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  useEffect(() => {
    const update = () => setBox({ width: window.innerWidth, height: window.innerHeight });
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const size =
    box.width < 250 ? "small" : box.height / Math.max(box.width, 1) < 0.7 ? "medium" : "large";
  const todos = useQuery({
    queryKey: ["todos"],
    queryFn: () => api.listTodos({}),
  });
  const data = todos.data;
  const today = data?.today ?? "";
  const now = Date.now();
  const open = data?.todos.filter((todo) => todo.status === "open") ?? [];
  const doneToday = (data?.todos.filter(
    (todo) =>
      todo.status === "done" &&
      todo.completedAt &&
      tokyoDateKey(Date.parse(todo.completedAt)) === tokyoDateKey(now),
  ) ?? []).sort((a, b) => Date.parse(a.completedAt ?? "") - Date.parse(b.completedAt ?? ""));
  const queue = open.filter((todo) => todo.pinned);
  const rest = open.filter((todo) => !todo.pinned);

  // Planned starts cascade from now through the queue's estimates.
  let cursor: number | null = now;
  const startById = new Map<number, number | null>();
  const finishById = new Map<number, number | null>();
  for (const todo of queue) {
    const spent = spentMinutes(todo, now);
    const remaining =
      todo.estimateMinutes !== null ? Math.max(todo.estimateMinutes - spent, 0) : null;
    startById.set(todo.id, todo.startedAt ? Date.parse(todo.startedAt) : cursor);
    cursor =
      cursor !== null && remaining !== null
        ? (todo.startedAt ? now : cursor) + remaining * 60000
        : null;
    finishById.set(todo.id, cursor);
  }
  const queueFinishAt = queue.length > 0 ? cursor : null;

  const calendarToday = (data?.calendarEvents ?? []).filter((event) =>
    eventOnDate(event, today),
  );
  const calendarStartTimes = new Set(
    calendarToday.filter((event) => !event.allDay).map((event) => Date.parse(event.startAt)),
  );
  const scheduledToday = rest.filter((todo) => todo.scheduledDate === today);
  const scheduledIds = new Set(scheduledToday.map((todo) => todo.id));
  const timedToday = rest.filter(
    (todo) =>
      todo.dueDate === today &&
      todo.dueTime &&
      !scheduledIds.has(todo.id) &&
      !calendarStartTimes.has(tokyoTimestamp(today, todo.dueTime ?? "00:00")),
  );
  const timedIds = new Set(timedToday.map((todo) => todo.id));
  const candidates = rest.filter((todo) => !timedIds.has(todo.id) && !todo.scheduledDate);
  const unplaced = queue.filter((todo) => (startById.get(todo.id) ?? null) === null);

  // Placed on today's timeline, in time order. Completed items are capped
  // at the two most recent while anything is still open, so the glance
  // starts near now instead of replaying the whole morning.
  const doneShown = open.length > 0 ? doneToday.slice(-2) : doneToday;
  const placed: Array<Extract<Entry, { kind: "row" }>> = [
    ...doneShown.map((todo) => {
      const finishAt = todo.completedAt ? Date.parse(todo.completedAt) : null;
      return {
        kind: "row" as const,
        key: `done-${todo.id}`,
        todo,
        variant: "done" as const,
        startAt: finishAt !== null ? finishAt - (todo.actualMinutes ?? 0) * 60000 : null,
        finishAt,
      };
    }),
    ...queue
      .filter((todo) => (startById.get(todo.id) ?? null) !== null)
      .map((todo) => ({
        kind: "row" as const,
        key: `queue-${todo.id}`,
        todo,
        variant: "queue" as const,
        startAt: startById.get(todo.id) ?? null,
        finishAt: finishById.get(todo.id) ?? null,
      })),
    ...timedToday.map((todo) => ({
      kind: "row" as const,
      key: `timed-${todo.id}`,
      todo,
      variant: "timed" as const,
      startAt: tokyoTimestamp(today, todo.dueTime ?? "00:00"),
      finishAt:
        todo.estimateMinutes !== null
          ? tokyoTimestamp(today, todo.dueTime ?? "00:00") + todo.estimateMinutes * 60000
          : null,
    })),
    ...scheduledToday.map((todo) => {
      const startAt = scheduledAt(todo);
      return {
        kind: "row" as const,
        key: `scheduled-${todo.id}`,
        todo,
        variant: "scheduled" as const,
        startAt,
        finishAt:
          startAt !== null && todo.estimateMinutes !== null
            ? startAt + todo.estimateMinutes * 60000
            : null,
      };
    }),
    ...calendarToday.map((event) => ({
      kind: "row" as const,
      key: `calendar-${event.id}`,
      event,
      variant: "calendar" as const,
      startAt: event.allDay
        ? tokyoTimestamp(today)
        : Date.parse(event.startAt),
      finishAt: event.allDay ? null : Date.parse(event.endAt),
    })),
  ]
    // The glance starts near now: placed blocks that already ended drop
    // off (recent completions stay as the record, and a block with no
    // known end — an all-day event, a deadline without an estimate —
    // stays until it is done).
    .filter(
      (item) =>
        item.variant === "done" ||
        ("todo" in item && item.todo?.startedAt != null) ||
        item.finishAt === null ||
        item.finishAt > now,
    )
    .sort(
      (a, b) =>
        (a.startAt ?? Infinity) - (b.startAt ?? Infinity) ||
        (a.variant === "calendar" ? -1 : b.variant === "calendar" ? 1 : 0),
    );

  // The task to look at first: the running one, else the head of the
  // queue. It gets the top card (the same idea as the Space's 次のタスク
  // card); the rest of the day follows underneath.
  const runningTodo = open.find((todo) => todo.startedAt !== null) ?? null;
  const heroTodo = runningTodo ?? queue[0] ?? null;
  const hero = heroTodo
    ? {
        todo: heroTodo,
        startAt: heroTodo.startedAt ? Date.parse(heroTodo.startedAt) : (startById.get(heroTodo.id) ?? null),
        finishAt: finishById.get(heroTodo.id) ?? null,
      }
    : null;
  const listRows = placed.filter((item) => item.todo?.id !== heroTodo?.id);
  const unplacedRows = unplaced.filter((todo) => todo.id !== heroTodo?.id);

  // Small / watch boxes only have room for the card.
  const showList = size !== "small" || hero === null;
  const banded = size === "large";

  const entries: Entry[] = [];
  let markerPlaced = false;
  const currentSection = sectionIndexFor(now);
  DAY_SECTIONS.forEach((section, index) => {
    const items = listRows.filter(
      (item) => item.startAt !== null && sectionIndexFor(item.startAt) === index,
    );
    if (items.length === 0) return;
    if (banded) {
      const hasQueueTail = items.some(
        (item) => item.variant === "queue" && item.finishAt !== null && item.finishAt === queueFinishAt,
      );
      entries.push({
        kind: "band",
        key: `section-${section.id}`,
        letter: section.id,
        time: `${sectionStartLabel(section)}〜`,
        label: section.label,
        right: `${items.length}件${hasQueueTail && queueFinishAt !== null ? ` · 〜${clockLabel(queueFinishAt)}` : ""}`,
        current: index === currentSection,
      });
    }
    for (const item of items) {
      if (
        banded &&
        !markerPlaced &&
        item.variant !== "done" &&
        item.startAt !== null &&
        item.startAt >= now - 1000
      ) {
        markerPlaced = true;
        entries.push({ kind: "marker", key: "now-marker" });
      }
      entries.push(item);
    }
  });
  if (banded && listRows.length > 0 && !markerPlaced) {
    entries.push({ kind: "marker", key: "now-marker" });
  }
  if (unplacedRows.length > 0) {
    if (banded) {
      entries.push({ kind: "band", key: "unplaced", label: "時刻未定", right: `${unplacedRows.length}件` });
    }
    for (const todo of unplacedRows) {
      entries.push({ kind: "row", key: `unplaced-${todo.id}`, todo, variant: "unplaced", startAt: null, finishAt: null });
    }
  }
  if (candidates.length > 0) {
    if (banded) {
      entries.push({ kind: "band", key: "candidates", label: "未配置", right: `${candidates.length}件` });
    }
    for (const todo of candidates) {
      entries.push({ kind: "row", key: `candidate-${todo.id}`, todo, variant: "candidate", startAt: null, finishAt: null });
    }
  }
  const listEntries = showList ? entries : [];

  // Fit by measuring what actually rendered, not by assumed row heights:
  // hosts vary the box by a few px. Rows that would be cut are dropped
  // (never clipped mid-row), and a band or the 現在 line is only kept when
  // a row follows it. Large adds a footer for how many did not fit; medium
  // spends that height on one more row instead.
  const listRef = useRef<HTMLUListElement>(null);
  const fitKey = `${box.width}x${box.height}|${listEntries.map((entry) => entry.key).join(",")}`;
  const [fit, setFit] = useState<{ key: string; count: number } | null>(null);
  const count = fit?.key === fitKey ? fit.count : listEntries.length;
  useLayoutEffect(() => {
    if (fit?.key === fitKey) return;
    const list = listRef.current;
    if (!list) return;
    const items = Array.from(list.children).filter((el): el is HTMLElement => el.tagName === "LI");
    const fitWithin = (limit: number) => {
      let n = 0;
      for (const [i, el] of items.entries()) {
        if (el.offsetTop + el.offsetHeight > limit + 0.5) break;
        n = i + 1;
      }
      while (n > 0 && listEntries[n - 1]?.kind !== "row") n -= 1;
      return n;
    };
    let n = fitWithin(list.clientHeight);
    if (banded && n < listEntries.length) n = fitWithin(list.clientHeight - FOOTER_HEIGHT);
    setFit({ key: fitKey, count: n });
  });
  const shown = listEntries.slice(0, count);
  const rowCount = (list: Entry[]) => list.filter((entry) => entry.kind === "row").length;
  const hiddenRows = rowCount(listEntries) - rowCount(shown);

  return (
    <WidgetFrame>
      <div
        data-widget={widgetId ?? "default"}
        className="todo-widget flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden"
      >
        {todos.isPending ? (
          <p className="tw-empty">読み込み中…</p>
        ) : todos.isError ? (
          <p className="tw-empty">読み込めませんでした</p>
        ) : hero === null && listEntries.every((entry) => entry.kind !== "row" || entry.variant === "done") ? (
          <div className="tw-empty">
            <p className="tw-empty-mark" aria-hidden>✓</p>
            <p>今日のタスクはすべて完了</p>
            {doneToday.length > 0 && <p className="tw-empty-sub">完了 {doneToday.length}件</p>}
          </div>
        ) : (
          <>
            {hero && (
              <HeroCard todo={hero.todo} startAt={hero.startAt} finishAt={hero.finishAt} today={today} size={size} />
            )}
            {showList && listEntries.length > 0 && (
              <div className="relative flex min-h-0 flex-1 flex-col">
                <ul ref={listRef} className="tw-list relative min-h-0 flex-1 overflow-hidden">
                  {banded && <span aria-hidden className="tw-rail" />}
                  {shown.map((entry) =>
                    entry.kind === "band" ? (
                      <li key={entry.key} className="tw-band" data-current={entry.current || undefined}>
                        {entry.letter && <span className="tw-band-letter">{entry.letter}</span>}
                        {entry.time && <span className="tw-band-time">{entry.time}</span>}
                        <span className="tw-band-label">{entry.label}</span>
                        <span className="tw-band-right">{entry.right}</span>
                      </li>
                    ) : entry.kind === "marker" ? (
                      <li key={entry.key} className="tw-now" aria-label={`現在 ${clockLabel(now)}`}>
                        <span aria-hidden className="tw-now-dot" />
                        <span>現在 {clockLabel(now)}</span>
                        <span aria-hidden className="tw-now-line" />
                      </li>
                    ) : (
                      <WidgetRow
                        key={entry.key}
                        todo={entry.todo}
                        event={entry.event}
                        variant={entry.variant}
                        startAt={entry.startAt}
                        finishAt={entry.finishAt}
                        today={today}
                        now={now}
                        size={size}
                      />
                    ),
                  )}
                </ul>
                {banded && hiddenRows > 0 && <p className="tw-more">ほか{hiddenRows}件</p>}
              </div>
            )}
          </>
        )}
      </div>
    </WidgetFrame>
  );
}

const FOOTER_HEIGHT = 16;

/** Small inline icons, the same shapes as the Space's task rows. */
function MetaIcon({ name }: { name: "clock" | "flag" | "calendar" }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="tw-icon">
      {name === "clock" ? (
        <>
          <circle cx="8" cy="8" r="6.3" />
          <path d="M8 4v4l3 1.5" />
        </>
      ) : name === "flag" ? (
        <>
          <path d="M3 14V2" />
          <path fill="currentColor" d="M3 2h10l-2 3.5L13 9H3Z" />
        </>
      ) : (
        <>
          <rect x="1.8" y="3" width="12.4" height="11" rx="2" />
          <path d="M5 1.5v3m6-3v3M2 6.5h12" />
        </>
      )}
    </svg>
  );
}

function dueTone(todo: Todo, today: string): string {
  const level = urgency(todo, today);
  return level === "overdue" || level === "today" ? HIGHLIGHT : level === "soon" ? HIGHLIGHT_SOFT : DIM;
}

/** The task to look at first. Times only (start / planned end), nothing
 *  that counts seconds: the host refreshes this picture about hourly. */
function HeroCard({
  todo,
  startAt,
  finishAt,
  today,
  size,
}: {
  todo: Todo;
  startAt: number | null;
  finishAt: number | null;
  today: string;
  size: "small" | "medium" | "large";
}) {
  const running = todo.startedAt !== null;
  const compact = size === "small";
  const timeMain =
    running && startAt !== null
      ? finishAt !== null ? `〜${clockLabel(finishAt)}` : `${clockLabel(startAt)}〜`
      : startAt !== null
        ? clockLabel(startAt)
        : todo.estimateMinutes !== null
          ? formatMinutes(todo.estimateMinutes)
          : "";
  const timeSub =
    running && startAt !== null
      ? `${clockLabel(startAt)} 開始`
      : startAt !== null && finishAt !== null
        ? `〜${clockLabel(finishAt)}`
        : todo.estimateMinutes !== null && startAt === null
          ? "見積"
          : "";
  return (
    <section className="tw-hero" data-running={running || undefined} data-size={size}>
      <p className="tw-hero-meta">
        <span className="tw-hero-dot" style={{ background: categoryColor(todo.category) }} aria-hidden />
        <span style={{ color: categoryColor(todo.category) }}>{todo.category}</span>
        <span className="tw-hero-state">{running ? "実行中" : "次のタスク"}</span>
        {!compact && todo.dueDate && (
          <span className="tw-meta" style={{ color: dueTone(todo, today) }}>
            <MetaIcon name="calendar" />
            {dueLabel(todo, today)}
          </span>
        )}
        {!compact && timeSub && <span className="tw-hero-sub">{timeSub}</span>}
      </p>
      <div className="tw-hero-body">
        <p className="tw-hero-title">{todo.title}</p>
        {timeMain && (
          <p className="tw-hero-time">
            <span>{timeMain}</span>
            {compact && timeSub && <span>{timeSub}</span>}
          </p>
        )}
      </div>
    </section>
  );
}

function WidgetRow({
  todo,
  event,
  variant,
  startAt,
  finishAt,
  today,
  now,
  size,
}: {
  todo?: Todo;
  event?: CalendarEvent;
  variant: RowVariant;
  startAt: number | null;
  finishAt: number | null;
  today: string;
  now: number;
  size: "small" | "medium" | "large";
}) {
  const wide = size === "large";
  if (event) {
    const color = categoryColor(event.category);
    const ongoing = !event.allDay && startAt !== null && finishAt !== null && now >= startAt && now < finishAt;
    const timeMain = event.allDay ? "終日" : startAt !== null ? clockLabel(startAt) : "";
    const timeSub = event.allDay ? "予定" : finishAt !== null ? `〜${clockLabel(finishAt)}` : "";
    return (
      <li className="tw-row" data-size={size} data-ongoing={ongoing || undefined}>
        <span aria-hidden className="tw-circle tw-circle-event" style={{ borderColor: color, color }}>
          <MetaIcon name="clock" />
        </span>
        <span className="tw-copy">
          {wide && (
            <span className="tw-row-meta">
              <span style={{ color }}>{categoryLabel(event.category)}</span>
              <span>{ongoing ? "予定・進行中" : "予定"}</span>
              {event.location && <span className="tw-trunc">{event.location}</span>}
            </span>
          )}
          <span className="tw-title">
            {!wide && <span className="tw-cat" style={{ color }}>{event.category}</span>}
            {event.title}
          </span>
        </span>
        <span className="tw-time">
          <span>{timeMain}</span>
          {wide && timeSub && <span>{timeSub}</span>}
        </span>
      </li>
    );
  }
  if (!todo) return null;
  const color = categoryColor(todo.category);
  const done = variant === "done";
  const timeMain = done
    ? finishAt !== null ? clockLabel(finishAt) : "完了"
    : (variant === "queue" || variant === "scheduled") && startAt !== null
      ? clockLabel(startAt)
      : variant === "timed" && todo.dueTime
        ? todo.dueTime
        : todo.estimateMinutes !== null
          ? formatMinutes(todo.estimateMinutes)
          : "";
  const timeSub = done
    ? (todo.actualMinutes ?? 0) > 0 ? formatMinutes(todo.actualMinutes ?? 0) : "完了"
    : (variant === "queue" || variant === "scheduled") && finishAt !== null
      ? `〜${clockLabel(finishAt)}`
      : variant === "timed"
        ? "締切"
        : todo.estimateMinutes !== null
          ? "見積"
          : "";
  return (
    <li className="tw-row" data-size={size} data-done={done || undefined}>
      <span
        aria-hidden
        className="tw-circle"
        style={done ? { borderColor: color, background: color } : { borderColor: color }}
      >
        {done ? "✓" : ""}
      </span>
      <span className="tw-copy">
        {wide && (
          <span className="tw-row-meta">
            <span style={{ color }}>{categoryLabel(todo.category)}</span>
            {done ? (
              <span>完了</span>
            ) : (
              <>
                {todo.scheduledDate && todo.scheduledTime && variant !== "scheduled" && (
                  <span className="tw-meta">
                    <MetaIcon name="clock" />
                    {todo.scheduledTime}
                  </span>
                )}
                {todo.priority === 1 && (
                  <span className="tw-meta" style={{ color: HIGHLIGHT }}>
                    <MetaIcon name="flag" />
                  </span>
                )}
                {todo.dueDate && (
                  <span className="tw-meta" style={{ color: dueTone(todo, today) }}>
                    <MetaIcon name="calendar" />
                    {shortDate(todo.dueDate, today)}
                    {todo.dueTime ? ` ${todo.dueTime}` : ""} {dueLabel(todo, today)}
                  </span>
                )}
              </>
            )}
          </span>
        )}
        <span className="tw-title">
          {!wide && <span className="tw-cat" style={{ color }}>{todo.category}</span>}
          {todo.title}
        </span>
      </span>
      <span className="tw-time" data-strong={(!done && variant !== "candidate" && variant !== "unplaced") || undefined}>
        <span>{timeMain}</span>
        {wide && timeSub && <span>{timeSub}</span>}
      </span>
    </li>
  );
}
