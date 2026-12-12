import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const todos = sqliteTable("todos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  note: text("note").notNull().default(""),
  category: text("category").notNull().default("その他"),
  // Asia/Tokyo calendar date "YYYY-MM-DD"; null = no deadline.
  dueDate: text("due_date"),
  // Optional "HH:MM" on dueDate.
  dueTime: text("due_time"),
  // 1 = high, 2 = normal, 3 = low.
  priority: integer("priority").notNull().default(2),
  // Pinned = in today's execution queue (TaskChute-style), ordered by queueOrder.
  pinned: integer("pinned", { mode: "boolean" }).notNull().default(false),
  queueOrder: integer("queue_order"),
  // Estimated minutes to do it; null = no estimate yet.
  estimateMinutes: integer("estimate_minutes"),
  // Fixed placement on a day's timeline ("YYYY-MM-DD" + "HH:MM", Asia/Tokyo),
  // independent of the deadline; the planned end is start + estimate.
  scheduledDate: text("scheduled_date"),
  scheduledTime: text("scheduled_time"),
  // When work on it first started (kept across pauses); null = never started.
  firstStartedAt: integer("first_started_at", { mode: "timestamp_ms" }),
  // When the current run started; null = not running. One task runs at a time.
  startedAt: integer("started_at", { mode: "timestamp_ms" }),
  // Accumulated actual minutes across runs (pauses included); null = never run.
  actualMinutes: integer("actual_minutes"),
  status: text("status", { enum: ["open", "done"] }).notNull().default("open"),
  // Who put it here: the user in the UI, or the assistant curating the list.
  source: text("source", { enum: ["user", "assistant"] }).notNull().default("user"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
});

// Google Calendar events mirrored onto the timeline by the daily/manual
// refresh (the user's agent reads the calendar and imports a window here).
// Only display fields are kept: no description, attendees or account data.
export const calendarEvents = sqliteTable("calendar_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // The calendar provider's event id (one row per occurrence).
  externalId: text("external_id").notNull().unique(),
  calendarName: text("calendar_name").notNull().default(""),
  title: text("title").notNull(),
  location: text("location").notNull().default(""),
  category: text("category").notNull().default("その他"),
  startAt: integer("start_at", { mode: "timestamp_ms" }).notNull(),
  // For all-day events this is the exclusive end (midnight after the last day).
  endAt: integer("end_at", { mode: "timestamp_ms" }).notNull(),
  allDay: integer("all_day", { mode: "boolean" }).notNull().default(false),
  syncedAt: integer("synced_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
