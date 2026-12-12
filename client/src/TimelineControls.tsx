import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Tab } from "./App";
import { CATEGORIES, categoryColor, daysUntil, eventOnDate, tokyoDateKey, type CalendarEvent, type Todo } from "./todo";

export function todayLabel(today: string): string {
  if (!today) return "";
  const [y = 1970, m = 1, d = 1] = today.split("-").map(Number);
  const weekday =
    ["日", "月", "火", "水", "木", "金", "土"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? "";
  return `${m}/${d} ${weekday}曜日`;
}

export function shiftDateKey(key: string, days: number): string {
  const [y = 1970, m = 1, d = 1] = key.split("-").map(Number);
  return tokyoDateKey(Date.UTC(y, m - 1, d + days) - 9 * 60 * 60 * 1000);
}

export function DateJump({ selected, today, todos, events, category, onPick }: {
  todos: Todo[];
  events: CalendarEvent[] | undefined;
  category: string;
  selected: string;
  today: string;
  onPick: (date: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [month, setMonth] = useState(selected.slice(0, 7));
  const first = month + "-01";
  const weekday = new Date(first + "T00:00:00Z").getUTCDay();
  const next = shiftDateKey(first, 31).slice(0, 7);
  const count = daysUntil(next + "-01", first);
  // One dot per category, regardless of how many items share a day.
  const marks = useMemo(() => {
    const days = new Map<string, Set<string>>();
    const deadlines = new Set<string>();
    const add = (date: string, name: string) => {
      if (!date.startsWith(month) || (category !== "すべて" && category !== name)) return;
      const names = days.get(date) ?? new Set<string>();
      names.add(name);
      days.set(date, names);
    };
    for (const todo of todos) {
      if (todo.status === "done") {
        if (todo.completedAt) {
          const date = tokyoDateKey(Date.parse(todo.completedAt));
          if (date <= today) add(date, todo.category);
        }
        continue;
      }
      if (todo.dueDate && (category === "すべて" || category === todo.category)) deadlines.add(todo.dueDate);
      if (todo.pinned) add(today, todo.category);
      if (todo.scheduledDate) add(todo.scheduledDate, todo.category);
      if (todo.dueDate && (todo.dueDate > today || (todo.dueDate === today && todo.dueTime))) {
        add(todo.dueDate, todo.category);
      }
    }
    for (const event of events ?? []) {
      if (!event.allDay) {
        add(tokyoDateKey(Date.parse(event.startAt)), event.category);
        continue;
      }
      for (let i = 0; i < count; i++) {
        const date = shiftDateKey(first, i);
        if (eventOnDate(event, date)) add(date, event.category);
      }
    }
    return { days, deadlines };
  }, [category, count, events, first, month, today, todos]);
  const pick = (date: string) => {
    dialog.current?.close();
    onPick(date);
  };
  return (
    <>
      <button className="date-trigger" aria-haspopup="dialog" aria-label={`${selected} 日付を選択`}
        onClick={() => {
          setMonth(selected.slice(0, 7));
          dialog.current?.showModal();
        }}>
        <span key={selected}>{todayLabel(selected).replace("曜日", "")}</span>
        <svg aria-hidden="true" viewBox="0 0 20 20"><path d="m5 8 5 5 5-5" /></svg>
      </button>
      <dialog ref={dialog} className="date-sheet" aria-label="日付を選択">
        <div className="flex items-center justify-between">
          <button aria-label="前月" onClick={() => setMonth(shiftDateKey(first, -1).slice(0, 7))}>‹</button>
          <strong aria-live="polite">{month.slice(0, 4)}年{Number(month.slice(5))}月</strong>
          <button aria-label="翌月" onClick={() => setMonth(next)}>›</button>
        </div>
        <div className="date-grid" key={month}>
          {Array.from("日月火水木金土", day => <span key={day}>{day}</span>)}
          {Array.from({ length: count }, (_, i) => {
            const date = shiftDateKey(first, i);
            const names = CATEGORIES.filter(name => marks.days.get(date)?.has(name));
            return (
              <button key={date} data-deadline={marks.deadlines.has(date) || undefined}
                aria-label={[date, ...names, ...(marks.deadlines.has(date) ? ["締切あり"] : [])].join("、")} aria-pressed={date === selected}
                aria-current={date === today ? "date" : undefined}
                style={i === 0 ? { gridColumnStart: weekday + 1 } : undefined}
                onClick={() => pick(date)}>
                {i + 1}
                <span className="date-marks" aria-hidden="true">
                  {names.map(name => <i key={name} style={{ backgroundColor: categoryColor(name) }} />)}
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex justify-between border-t border-[var(--border)]">
          <button onClick={() => pick(today)}>今日</button>
          <button onClick={() => dialog.current?.close()}>閉じる</button>
        </div>
      </dialog>
    </>
  );
}

export function JumpToNow({ marker }: { marker: HTMLLIElement }) {
  const [direction, setDirection] = useState<"up" | "down" | null>(null);
  useLayoutEffect(() => {
    const header = marker.closest(".todo-app")?.querySelector("header");
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry) return;
      setDirection(entry.isIntersecting ? null :
        entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0) ? "up" : "down");
    }, { rootMargin: `-${header?.offsetHeight ?? 0}px 0px 0px` });
    observer.observe(marker);
    return () => observer.disconnect();
  }, [marker]);

  if (!direction) return null;
  return (
    <button className="jump-now fixed bottom-safe-offset-4 z-20" aria-label="現在時刻に戻る"
      onClick={() => {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        marker.focus({ preventScroll: true });
        marker.scrollIntoView({ block: "center", behavior: reduced ? "instant" : "smooth" });
      }}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none"
        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
        style={{ transform: direction === "down" ? "rotate(180deg)" : undefined }}>
        <path d="m4.5 12 5.5-5.5 5.5 5.5" />
      </svg>
      現在
    </button>
  );
}

type GuideStep = [selector: string, heading: string, hint: string];

export function UsageGuide({ tab, dayOffset, onClose }: {
  tab: Tab;
  dayOffset: number;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const outline = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [steps] = useState(() => {
    const items: GuideStep[] = [];
    if (tab === "timeline") {
      items.push([".day-picker", "日付を選ぶ", "日付を押すとカレンダーが開きます。点は分類、下線は締切です。現在位置が画面外のときは「現在」で戻れます。"]);
    }
    items.push([".add-toggle", "タスクを追加する", tab === "timeline" && dayOffset === 0
      ? "＋を押して名前を入力し、かかりそうな時間を選んで「追加」。今日のキューに入ります。"
      : "＋を押して名前を入力し「追加」。「詳細」で作業する日時と締切を別々に設定できます。"]);
    items.push(
      [".focus-task", "作業時間を記録する", "「開始」で計測し、休憩は「中断」、終わったら「完了」。完了後8秒間は画面下で取り消せます。"],
      ['button[aria-label="検索"]', "タスクを探す", "名前・メモ・分類をまとめて検索します。複数の語はスペースで区切れます。"],
      [".deadline-ranges", "期限で絞り込む", "「今日まで」で期限切れと今日が期限のタスクをまとめて確認できます。"],
      [".week-chart", "一日を振り返る", "棒を押すと、その日の実績と完了ログに切り替わります。もう一度押すと全期間に戻ります。"],
      [".task-line button[aria-expanded]", "タスクを調整する", "「…」を開き、鉛筆で編集、カレンダーで期限を変更できます。ゴミ箱を押すと削除の確認が出ます。"],
      [".category-picker", "分類を絞り込む", "分類を選ぶと、ほかのタブにも引き継がれます。メモアイコンで補足を表示できます。"],
      ["header nav", "締切を確認する", "「締切」の数字は、全分類で期限切れと今日が期限の未完了タスクを合わせた件数です。"],
      ["header button[aria-label='エージェントに見直してもらう']", "予定を更新する", "毎朝、エージェントがGoogleカレンダーの2週間分を同期します。今すぐ見直すときは右上の更新ボタンを押します。"],
    );
    if (tab === "timeline") {
      items.splice(3, 0, ["[data-guide-pin]", "未配置から今日のキューへ", "見積もりを選ぶと、今日のキューに入ります。作業は現在時刻から実行順に並びます。"]);
    }
    return items.filter(([selector]) => {
      if (selector === "header nav" && tab !== "due") return false;
      if (selector.startsWith("header button") && tab !== "timeline") return false;
      if (selector.startsWith(".task-line") && tab === "review") return false;
      return document.querySelector(selector);
    });
  });
  const step = steps[index];
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    const scroll = window.scrollY;
    node.showModal();
    return () => {
      node.close();
      window.scrollTo(0, scroll);
    };
  }, []);
  useLayoutEffect(() => {
    const ring = outline.current;
    const card = panel.current;
    if (!step || !ring || !card) return;
    const target = document.querySelector<HTMLElement>(step[0]);
    if (target && !target.closest("header")) {
      target.scrollIntoView({ block: "center", behavior: "instant" });
    }
    const position = () => {
      const box = target?.getBoundingClientRect();
      const height = card.offsetHeight;
      const room = window.innerHeight - height - 28;
      const below = box && box.bottom <= room;
      ring.hidden = !box || box.top < 0 || box.bottom > window.innerHeight || (!below && box.top < height + 28);
      if (box) {
        Object.assign(ring.style, {
          left: `${box.left - 3}px`, top: `${box.top - 3}px`,
          width: `${box.width + 6}px`, height: `${box.height + 6}px`,
        });
      }
      card.style.top = !box || ring.hidden ? `${(window.innerHeight - height) / 2}px`
        : `${below ? box.bottom + 16 : box.top - height - 16}px`;
    };
    position();
    window.addEventListener("resize", position);
    return () => window.removeEventListener("resize", position);
  }, [step]);

  return (
    <dialog className="usage-guide" ref={dialog} onCancel={onClose} aria-labelledby="guide-heading">
      <div ref={outline} className="guide-ring" aria-hidden="true" />
      <div ref={panel} className="guide-panel">
        <button className="guide-close" aria-label="使い方を閉じる" onClick={onClose}>×</button>
        <div aria-live="polite" aria-atomic="true">
          <span className="text-xs tabular-nums text-[var(--dim)]">{index + 1} / {steps.length}</span>
          <div key={index} className="guide-copy">
            <h2 id="guide-heading">{step?.[1]}</h2>
            <p>{step?.[2]}</p>
          </div>
        </div>
        <div className="mt-4 flex justify-between">
          <button onClick={index ? () => setIndex(index - 1) : onClose}>{index ? "戻る" : "スキップ"}</button>
          <button className="guide-next" onClick={index + 1 < steps.length ? () => setIndex(index + 1) : onClose}>
            {index + 1 < steps.length ? "次へ" : "完了"}
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function EmptyState({ text }: { text: string }) {
  return (
    <div className="empty-list" role="status">
      <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        <rect x="3" y="3" width="18" height="18" rx="5" /><path d="M8 9h8M8 14h5" />
      </svg>
      <p>{text}</p>
    </div>
  );
}

