import type { ApiResponse } from "./api";
import type { api } from "./api";

export type Todo = ApiResponse<typeof api, "listTodos">["todos"][number];
export type CalendarEvent = ApiResponse<typeof api, "listTodos">["calendarEvents"][number];

export const CATEGORIES = ["仕事", "学習", "プロジェクト", "生活", "その他"] as const;

/** TaskChute-style project colours, one per category (theme.css vars). */
const CATEGORY_COLORS: Record<string, string> = {
  仕事: "var(--cat-work)",
  学習: "var(--cat-study)",
  プロジェクト: "var(--cat-project)",
  生活: "var(--cat-life)",
  その他: "var(--cat-other)",
};

export function categoryColor(category: string): string {
  return CATEGORY_COLORS[category] ?? "var(--cat-other)";
}

/** All wall-clock times in this Space are Asia/Tokyo, whatever the
 *  device timezone says: deadlines, placements and sections are stored
 *  as Tokyo dates/times, so they are read back as Tokyo too. */
export function tokyoTimestamp(dateKey: string, time = "00:00"): number {
  return new Date(`${dateKey}T${time}:00+09:00`).getTime();
}

/** "HH:MM" in Asia/Tokyo for a timestamp. */
export function tokyoClockLabel(timestamp: number): string {
  const date = new Date(timestamp + 9 * 60 * 60 * 1000);
  return `${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`;
}

/** "YYYY-MM-DD" in Asia/Tokyo for a timestamp. */
export function tokyoDateKey(timestamp: number): string {
  const date = new Date(timestamp + 9 * 60 * 60 * 1000);
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `${date.getUTCFullYear()}-${mm}-${dd}`;
}

export function daysUntil(dueDate: string, today: string): number {
  return Math.round(
    (Date.parse(`${dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000,
  );
}

/** "12/15" or "2027/1/4" when the year differs from today's. */
export function shortDate(dueDate: string, today: string): string {
  const [y = 1970, m = 1, d = 1] = dueDate.split("-").map(Number);
  const todayYear = Number(today.slice(0, 4));
  return y === todayYear ? `${m}/${d}` : `${y}/${m}/${d}`;
}

export type Urgency = "overdue" | "today" | "soon" | "later" | "none";

export function urgency(todo: Todo, today: string): Urgency {
  if (!todo.dueDate) return "none";
  const days = daysUntil(todo.dueDate, today);
  if (days < 0) return "overdue";
  if (days === 0) return "today";
  if (days <= 3) return "soon";
  return "later";
}

/** Widget/detail label: 今日, 明日, あと3日, 2日過ぎ. */
export function dueLabel(todo: Todo, today: string): string {
  if (!todo.dueDate) return "";
  const days = daysUntil(todo.dueDate, today);
  if (days < 0) return `${-days}日過ぎ`;
  if (days === 0) return "今日";
  if (days === 1) return "明日";
  return `あと${days}日`;
}

/** "45分" or "1時間30分" (TaskChute-style estimate/actual display). */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes}分`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours}時間` : `${hours}時間${rest}分`;
}

/** TaskChute-style day sections: start minute of day + label. Shared by the
 *  Space's timeline tab and the home-screen widget (timeline-only). */
export const DAY_SECTIONS = [
  { id: "A", start: 0, label: "深夜・早朝" },
  { id: "B", start: 6 * 60, label: "朝" },
  { id: "C", start: 9 * 60, label: "午前" },
  { id: "D", start: 12 * 60, label: "昼" },
  { id: "E", start: 13 * 60, label: "午後" },
  { id: "F", start: 17 * 60, label: "夕方" },
  { id: "G", start: 19 * 60, label: "夜" },
  { id: "H", start: 22 * 60, label: "就寝前" },
] as const;

export function sectionIndexFor(timestamp: number): number {
  const date = new Date(timestamp + 9 * 60 * 60 * 1000);
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes();
  let index = 0;
  DAY_SECTIONS.forEach((section, i) => {
    if (minutes >= section.start) index = i;
  });
  return index;
}

export function sectionStartLabel(section: (typeof DAY_SECTIONS)[number]): string {
  const hh = String(Math.floor(section.start / 60)).padStart(2, "0");
  const mm = String(section.start % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function sectionDurationLabel(index: number): string {
  const section = DAY_SECTIONS[index];
  const next = DAY_SECTIONS[index + 1];
  if (!section) return "";
  const minutes = (next ? next.start : 24 * 60) - section.start;
  return `${(minutes / 60).toFixed(1)}h`;
}

/** Minutes spent so far: banked actuals plus the current run, if running. */
export function spentMinutes(todo: Todo, now: number): number {
  const banked = todo.actualMinutes ?? 0;
  if (!todo.startedAt) return banked;
  return banked + Math.max(0, Math.floor((now - Date.parse(todo.startedAt)) / 60000));
}

/** Fixed timeline placement as a timestamp; null without date+time. */
export function scheduledAt(todo: Todo): number | null {
  if (!todo.scheduledDate || !todo.scheduledTime) return null;
  return tokyoTimestamp(todo.scheduledDate, todo.scheduledTime);
}

/** Whether a calendar event belongs on the given local "YYYY-MM-DD" day. */
export function eventOnDate(event: CalendarEvent, dateKey: string): boolean {
  const start = new Date(event.startAt);
  const end = new Date(event.endAt);
  const key = (date: Date) => tokyoDateKey(date.getTime());
  if (event.allDay) return key(start) <= dateKey && dateKey < key(end);
  return key(start) === dateKey;
}

/** Event length in minutes (0 for all-day). */
export function eventMinutes(event: CalendarEvent): number {
  if (event.allDay) return 0;
  return Math.max(0, Math.round((Date.parse(event.endAt) - Date.parse(event.startAt)) / 60000));
}
