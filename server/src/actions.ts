// ToDoウィジェット: a to-do list the assistant curates for the user.
// The user adds/edits/completes items in the Space; the assistant does the
// same through these actions, and `refreshTodos` (daily cron + manual button)
// asks the user's agent to re-review memory, chats, calendar and mail and
// bring the list up to date.
//
// TaskChute-inspired execution model: pinned items form today's queue in
// execution order, each task can carry an estimate in minutes, one task runs
// at a time (start/pause/finish), and actual minutes accumulate as the log.
// Tasks can also be placed at a fixed date/time on a day's timeline
// (scheduledDate/Time, planned end = start + estimate), and Google Calendar
// events are mirrored into calendar_events so they sit on the same timeline.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { eq } from "drizzle-orm";
import * as schema from "./schema";

const dueDateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "期限は YYYY-MM-DD 形式で指定してください")
  .nullable()
  .optional();
const dueTimeField = z
  .string()
  .regex(/^\d{2}:\d{2}$/, "時刻は HH:MM 形式で指定してください")
  .nullable()
  .optional();

const estimateField = z.number().int().min(1).max(1440).nullable().optional();

const todoShape = z.object({
  id: z.number(),
  title: z.string(),
  note: z.string(),
  category: z.string(),
  dueDate: z.string().nullable(),
  dueTime: z.string().nullable(),
  priority: z.number(),
  pinned: z.boolean(),
  queueOrder: z.number().nullable(),
  estimateMinutes: z.number().nullable(),
  scheduledDate: z.string().nullable(),
  scheduledTime: z.string().nullable(),
  firstStartedAt: z.string().nullable(),
  startedAt: z.string().nullable(),
  actualMinutes: z.number().nullable(),
  status: z.enum(["open", "done"]),
  source: z.enum(["user", "assistant"]),
  createdAt: z.string(),
  updatedAt: z.string(),
  completedAt: z.string().nullable(),
});

type TodoRow = typeof schema.todos.$inferSelect;

function toTodo(row: TodoRow): z.infer<typeof todoShape> {
  return {
    id: row.id,
    title: row.title,
    note: row.note,
    category: row.category,
    dueDate: row.dueDate,
    dueTime: row.dueTime,
    priority: row.priority,
    pinned: row.pinned,
    queueOrder: row.queueOrder,
    estimateMinutes: row.estimateMinutes,
    scheduledDate: row.scheduledDate,
    scheduledTime: row.scheduledTime,
    firstStartedAt: row.firstStartedAt ? row.firstStartedAt.toISOString() : null,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    actualMinutes: row.actualMinutes,
    status: row.status,
    source: row.source,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
  };
}

/** Today's calendar date in Asia/Tokyo, "YYYY-MM-DD". */
function todayTokyo(): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function daysUntil(dueDate: string, today: string): number {
  return Math.round((Date.parse(`${dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
}

/** Urgency band: overdue, today, this week, later, undated. */
function band(row: TodoRow, today: string): number {
  if (!row.dueDate) return 4;
  const days = daysUntil(row.dueDate, today);
  if (days < 0) return 0;
  if (days === 0) return 1;
  if (days <= 7) return 2;
  return 3;
}

function sortTodos(rows: TodoRow[], today: string): TodoRow[] {
  return [...rows].sort((a, b) => {
    if (a.status !== b.status) return a.status === "open" ? -1 : 1;
    if (a.status === "done") {
      return (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0);
    }
    // Today's queue first, in execution order; the running task leads it.
    const aRunning = a.startedAt !== null;
    const bRunning = b.startedAt !== null;
    if (aRunning !== bRunning) return aRunning ? -1 : 1;
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.pinned && b.pinned) {
      const orderDiff = (a.queueOrder ?? a.id) - (b.queueOrder ?? b.id);
      if (orderDiff !== 0) return orderDiff;
      return a.id - b.id;
    }
    const bandDiff = band(a, today) - band(b, today);
    if (bandDiff !== 0) return bandDiff;
    const dueA = a.dueDate ?? "9999-12-31";
    const dueB = b.dueDate ?? "9999-12-31";
    if (dueA !== dueB) return dueA < dueB ? -1 : 1;
    if (a.priority !== b.priority) return a.priority - b.priority;
    return a.id - b.id;
  });
}

/** Minutes elapsed in the current run, rounded, at least 1 once started. */
function runMinutes(row: TodoRow, now: Date): number {
  if (!row.startedAt) return 0;
  return Math.max(1, Math.round((now.getTime() - row.startedAt.getTime()) / 60000));
}

/** Patch that banks the current run into actualMinutes and stops the clock. */
function bankRun(row: TodoRow, now: Date): Partial<TodoRow> {
  if (!row.startedAt) return {};
  return {
    actualMinutes: (row.actualMinutes ?? 0) + runMinutes(row, now),
    startedAt: null,
  };
}

/** Next queue position: appends after the current tail of today's queue. */
function nextQueueOrder(rows: TodoRow[]): number {
  const orders = rows
    .filter((row) => row.pinned && row.status === "open")
    .map((row) => row.queueOrder ?? row.id);
  return orders.length > 0 ? Math.max(...orders) + 1 : 1;
}

const calendarEventShape = z.object({
  id: z.number(),
  externalId: z.string(),
  calendarName: z.string(),
  title: z.string(),
  location: z.string(),
  category: z.string(),
  startAt: z.string(),
  endAt: z.string(),
  allDay: z.boolean(),
  syncedAt: z.string(),
});

type CalendarEventRow = typeof schema.calendarEvents.$inferSelect;

function toCalendarEvent(row: CalendarEventRow): z.infer<typeof calendarEventShape> {
  return {
    id: row.id,
    externalId: row.externalId,
    calendarName: row.calendarName,
    title: row.title,
    location: row.location,
    category: row.category,
    startAt: row.startAt.toISOString(),
    endAt: row.endAt.toISOString(),
    allDay: row.allDay,
    syncedAt: row.syncedAt.toISOString(),
  };
}

async function loadTodos(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.todos);
  const eventRows = await db.select().from(schema.calendarEvents);
  const today = todayTokyo();
  const calendarEvents = eventRows
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())
    .map(toCalendarEvent);
  const calendarSyncedAt =
    eventRows.length > 0
      ? new Date(Math.max(...eventRows.map((row) => row.syncedAt.getTime()))).toISOString()
      : null;
  return { todos: sortTodos(rows, today).map(toTodo), today, calendarEvents, calendarSyncedAt };
}


export const Actions = {
  listTodos: defineAction({
    description:
      "Lists all to-dos with today's date in Asia/Tokyo plus the mirrored Google Calendar events: the running task and today's pinned queue first in execution order, then the rest by urgency (overdue, today, this week, later, undated), completed last. Each row carries estimateMinutes, scheduledDate/Time (fixed timeline placement), firstStartedAt, startedAt (non-null while running) and accumulated actualMinutes.",
    request: z.object({}),
    response: z.object({
      todos: z.array(todoShape),
      today: z.string(),
      calendarEvents: z.array(calendarEventShape),
      calendarSyncedAt: z.string().nullable(),
    }),
    async handler(ctx) {
      return loadTodos(ctx);
    },
  }),

  addTodo: defineAction({
    description:
      "Adds a to-do. dueDate is an Asia/Tokyo calendar date (YYYY-MM-DD), dueTime an optional HH:MM, priority 1=high/2=normal/3=low, category one of 仕事/学習/プロジェクト/生活/その他, estimateMinutes the expected minutes of work when known, pinned=true puts it at the end of today's execution queue, and scheduledDate/scheduledTime place it at a fixed time on that day's timeline (planned end = start + estimate). Set source='assistant' when the assistant adds it while curating. An open to-do with the same title and dueDate is returned instead of duplicated.",
    request: z.object({
      title: z.string().trim().min(1, "タイトルを入力してください").max(120),
      note: z.string().max(500).optional(),
      category: z.string().trim().min(1).max(20).optional(),
      dueDate: dueDateField,
      dueTime: dueTimeField,
      priority: z.number().int().min(1).max(3).optional(),
      pinned: z.boolean().optional(),
      estimateMinutes: estimateField,
      scheduledDate: dueDateField,
      scheduledTime: dueTimeField,
      source: z.enum(["user", "assistant"]).optional(),
    }),
    response: z.object({ id: z.number(), deduped: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.todos);
      const existing = rows.find(
        (row) =>
          row.status === "open" &&
          row.title === args.title &&
          (row.dueDate ?? null) === (args.dueDate ?? null),
      );
      if (existing) return { id: existing.id, deduped: true };
      const now = new Date();
      const [inserted] = await db
        .insert(schema.todos)
        .values({
          title: args.title,
          note: args.note ?? "",
          category: args.category ?? "その他",
          dueDate: args.dueDate ?? null,
          dueTime: args.dueDate ? (args.dueTime ?? null) : null,
          priority: args.priority ?? 2,
          pinned: args.pinned ?? false,
          queueOrder: args.pinned ? nextQueueOrder(rows) : null,
          estimateMinutes: args.estimateMinutes ?? null,
          scheduledDate: args.scheduledDate ?? null,
          scheduledTime: args.scheduledDate ? (args.scheduledTime ?? null) : null,
          status: "open",
          source: args.source ?? "user",
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!inserted) throw new Error("追加できませんでした。もう一度お試しください。");
      ctx.invalidateQueries();
      return { id: inserted.id, deduped: false };
    },
  }),

  updateTodo: defineAction({
    description:
      "Updates fields of one to-do by id; omitted fields stay as they are, dueDate/dueTime/estimateMinutes/scheduledDate/scheduledTime set to null clear them, pinned=true appends it to today's execution queue and pinned=false removes it, and scheduledDate/scheduledTime move its fixed timeline placement. Use when a deadline moves or details change.",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1, "タイトルを入力してください").max(120).optional(),
      note: z.string().max(500).optional(),
      category: z.string().trim().min(1).max(20).optional(),
      dueDate: dueDateField,
      dueTime: dueTimeField,
      priority: z.number().int().min(1).max(3).optional(),
      pinned: z.boolean().optional(),
      estimateMinutes: estimateField,
      scheduledDate: dueDateField,
      scheduledTime: dueTimeField,
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const patch: Partial<TodoRow> = { updatedAt: new Date() };
      if (args.title !== undefined) patch.title = args.title;
      if (args.note !== undefined) patch.note = args.note;
      if (args.category !== undefined) patch.category = args.category;
      if (args.dueDate !== undefined) {
        patch.dueDate = args.dueDate;
        if (args.dueDate === null) patch.dueTime = null;
      }
      if (args.dueTime !== undefined && patch.dueTime === undefined) patch.dueTime = args.dueTime;
      if (args.priority !== undefined) patch.priority = args.priority;
      if (args.estimateMinutes !== undefined) patch.estimateMinutes = args.estimateMinutes;
      if (args.scheduledDate !== undefined) {
        patch.scheduledDate = args.scheduledDate;
        if (args.scheduledDate === null) patch.scheduledTime = null;
      }
      if (args.scheduledTime !== undefined && patch.scheduledTime === undefined) {
        patch.scheduledTime = args.scheduledTime;
      }
      if (args.pinned !== undefined) {
        patch.pinned = args.pinned;
        if (args.pinned) {
          const rows = await db.select().from(schema.todos);
          const current = rows.find((row) => row.id === args.id);
          if (!current?.pinned) patch.queueOrder = nextQueueOrder(rows);
        } else {
          patch.queueOrder = null;
        }
      }
      const updated = await db
        .update(schema.todos)
        .set(patch)
        .where(eq(schema.todos.id, args.id))
        .returning();
      ctx.invalidateQueries();
      return { ok: updated.length > 0 };
    },
  }),

  setTodoDone: defineAction({
    description:
      "Marks a to-do completed (done=true) or reopens it (done=false). The assistant marks items done only when completion is clearly established. restoreQueueOrder (reopen only) puts an undone item back at that position in today's queue; omit it for a plain reopen.",
    request: z.object({
      id: z.number().int().positive(),
      done: z.boolean(),
      restoreQueueOrder: z.number().int().optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const rows = await db.select().from(schema.todos);
      const current = rows.find((row) => row.id === args.id);
      const patch: Partial<TodoRow> = {
        status: args.done ? "done" : "open",
        completedAt: args.done ? now : null,
        updatedAt: now,
      };
      if (!args.done && args.restoreQueueOrder !== undefined) {
        if (current?.status !== "done") return { ok: false };
        patch.pinned = true;
        patch.queueOrder = args.restoreQueueOrder;
      }
      if (args.done && current) {
        Object.assign(patch, bankRun(current, now));
        patch.pinned = false;
        patch.queueOrder = null;
      }
      const updated = await db
        .update(schema.todos)
        .set(patch)
        .where(eq(schema.todos.id, args.id))
        .returning();
      ctx.invalidateQueries();
      return { ok: updated.length > 0 };
    },
  }),

  startTodo: defineAction({
    description:
      "Starts working on a to-do now (TaskChute-style): it joins today's queue if not already there, and any other running task is paused with its elapsed minutes banked into its actuals. Only one task runs at a time.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const rows = await db.select().from(schema.todos);
      const target = rows.find((row) => row.id === args.id);
      if (!target || target.status !== "open") return { ok: false };
      if (target.startedAt) return { ok: true };
      for (const other of rows) {
        if (other.id !== args.id && other.startedAt) {
          await db
            .update(schema.todos)
            .set({ ...bankRun(other, now), updatedAt: now })
            .where(eq(schema.todos.id, other.id));
        }
      }
      await db
        .update(schema.todos)
        .set({
          startedAt: now,
          firstStartedAt: target.firstStartedAt ?? now,
          pinned: true,
          queueOrder: target.pinned ? target.queueOrder : nextQueueOrder(rows),
          updatedAt: now,
        })
        .where(eq(schema.todos.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  pauseTodo: defineAction({
    description:
      "Pauses the running to-do, banking the elapsed minutes into its actuals; it stays open in today's queue and can be resumed with startTodo.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const rows = await db.select().from(schema.todos);
      const target = rows.find((row) => row.id === args.id);
      if (!target?.startedAt) return { ok: false };
      await db
        .update(schema.todos)
        .set({ ...bankRun(target, now), updatedAt: now })
        .where(eq(schema.todos.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  finishTodo: defineAction({
    description:
      "Finishes a to-do: banks any running time into its actual minutes, marks it done and removes it from today's queue, leaving the estimate-vs-actual log behind.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const rows = await db.select().from(schema.todos);
      const target = rows.find((row) => row.id === args.id);
      if (!target || target.status !== "open") return { ok: false };
      await db
        .update(schema.todos)
        .set({
          ...bankRun(target, now),
          status: "done",
          completedAt: now,
          pinned: false,
          queueOrder: null,
          updatedAt: now,
        })
        .where(eq(schema.todos.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  moveInQueue: defineAction({
    description:
      "Moves a pinned to-do one step up or down in today's execution queue, swapping places with its neighbour.",
    request: z.object({
      id: z.number().int().positive(),
      direction: z.enum(["up", "down"]),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.todos);
      const queue = rows
        .filter((row) => row.pinned && row.status === "open")
        .sort((a, b) => (a.queueOrder ?? a.id) - (b.queueOrder ?? b.id) || a.id - b.id);
      const index = queue.findIndex((row) => row.id === args.id);
      const neighbour = queue[args.direction === "up" ? index - 1 : index + 1];
      const target = queue[index];
      if (!target || !neighbour) return { ok: false };
      // Renumber the whole queue so positions stay dense and unambiguous.
      const reordered = [...queue];
      reordered[index] = neighbour;
      reordered[args.direction === "up" ? index - 1 : index + 1] = target;
      const now = new Date();
      for (const [position, row] of reordered.entries()) {
        if (row.queueOrder !== position + 1) {
          await db
            .update(schema.todos)
            .set({ queueOrder: position + 1, updatedAt: now })
            .where(eq(schema.todos.id, row.id));
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteTodo: defineAction({
    description:
      "Deletes a to-do by id. The assistant deletes only duplicates or obsolete items it added itself, never the user's own items without being asked.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const deleted = await db
        .delete(schema.todos)
        .where(eq(schema.todos.id, args.id))
        .returning();
      ctx.invalidateQueries();
      return { ok: deleted.length > 0 };
    },
  }),

  importCalendarAndPlan: defineAction({
    description:
      "Mirrors Google Calendar events into the timeline for a window (upserting by externalId and removing mirrored events inside the window that are no longer present) and optionally places plan blocks as scheduled to-dos at fixed date/times, skipping any block whose title and scheduled date/time already exist. The assistant calls this after reading the user's calendar; planItems stay empty unless the user asked to fill a day's timeline.",
    request: z.object({
      calendarRangeStart: z.string().datetime({ offset: true }),
      calendarRangeEnd: z.string().datetime({ offset: true }),
      calendarEvents: z
        .array(
          z.object({
            externalId: z.string().trim().min(1).max(300),
            calendarName: z.string().max(120).optional(),
            title: z.string().trim().min(1).max(200),
            location: z.string().max(200).optional(),
            category: z.string().trim().min(1).max(20).optional(),
            startAt: z.string().datetime({ offset: true }),
            endAt: z.string().datetime({ offset: true }),
            allDay: z.boolean().optional(),
          }),
        )
        .max(300),
      planItems: z
        .array(
          z.object({
            title: z.string().trim().min(1).max(120),
            note: z.string().max(500).optional(),
            category: z.string().trim().min(1).max(20).optional(),
            dueDate: dueDateField,
            dueTime: dueTimeField,
            priority: z.number().int().min(1).max(3).optional(),
            estimateMinutes: z.number().int().min(1).max(1440),
            scheduledDate: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/, "配置日は YYYY-MM-DD 形式で指定してください"),
            scheduledTime: z
              .string()
              .regex(/^\d{2}:\d{2}$/, "開始時刻は HH:MM 形式で指定してください"),
          }),
        )
        .max(60)
        .optional(),
    }),
    response: z.object({
      calendarUpserted: z.number(),
      calendarRemoved: z.number(),
      planCreated: z.number(),
      planSkipped: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const rangeStart = new Date(args.calendarRangeStart);
      const rangeEnd = new Date(args.calendarRangeEnd);
      const existingEvents = await db.select().from(schema.calendarEvents);
      const byExternalId = new Map(existingEvents.map((row) => [row.externalId, row]));
      const incomingIds = new Set<string>();
      let calendarUpserted = 0;
      for (const event of args.calendarEvents) {
        incomingIds.add(event.externalId);
        const values = {
          externalId: event.externalId,
          calendarName: event.calendarName ?? "",
          title: event.title,
          location: event.location ?? "",
          category: event.category ?? "その他",
          startAt: new Date(event.startAt),
          endAt: new Date(event.endAt),
          allDay: event.allDay ?? false,
          syncedAt: now,
          updatedAt: now,
        };
        const existing = byExternalId.get(event.externalId);
        if (existing) {
          await db
            .update(schema.calendarEvents)
            .set(values)
            .where(eq(schema.calendarEvents.id, existing.id));
        } else {
          await db.insert(schema.calendarEvents).values({ ...values, createdAt: now });
        }
        calendarUpserted += 1;
      }
      let calendarRemoved = 0;
      for (const row of existingEvents) {
        const overlapsWindow = row.startAt < rangeEnd && row.endAt > rangeStart;
        if (overlapsWindow && !incomingIds.has(row.externalId)) {
          await db.delete(schema.calendarEvents).where(eq(schema.calendarEvents.id, row.id));
          calendarRemoved += 1;
        }
      }

      const todoRows = await db.select().from(schema.todos);
      let planCreated = 0;
      let planSkipped = 0;
      for (const item of args.planItems ?? []) {
        const duplicate = todoRows.some(
          (row) =>
            row.title === item.title &&
            row.scheduledDate === item.scheduledDate &&
            row.scheduledTime === item.scheduledTime,
        );
        if (duplicate) {
          planSkipped += 1;
          continue;
        }
        const [inserted] = await db
          .insert(schema.todos)
          .values({
            title: item.title,
            note: item.note ?? "",
            category: item.category ?? "その他",
            dueDate: item.dueDate ?? null,
            dueTime: item.dueDate ? (item.dueTime ?? null) : null,
            priority: item.priority ?? 2,
            pinned: false,
            estimateMinutes: item.estimateMinutes,
            scheduledDate: item.scheduledDate,
            scheduledTime: item.scheduledTime,
            status: "open",
            source: "assistant",
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        if (inserted) {
          todoRows.push(inserted);
          planCreated += 1;
        }
      }
      ctx.invalidateQueries();
      return { calendarUpserted, calendarRemoved, planCreated, planSkipped };
    },
  }),

  remapCategories: defineAction({
    description:
      "Renames categories in bulk across to-dos and mirrored calendar events, for when the category set itself changes (code in todo.ts/theme.css renamed, existing rows still carrying the old names). Each rename moves every row whose category equals `from` to `to`, touching nothing else; returns how many rows moved per pair. Idempotent: rows already in the target category are untouched, so re-running the same renames moves nothing.",
    request: z.object({
      renames: z
        .array(
          z.object({
            from: z.string().trim().min(1).max(20),
            to: z.string().trim().min(1).max(20),
          }),
        )
        .min(1)
        .max(20),
    }),
    response: z.object({
      todosUpdated: z.number(),
      calendarEventsUpdated: z.number(),
      details: z.array(
        z.object({
          from: z.string(),
          to: z.string(),
          todos: z.number(),
          calendarEvents: z.number(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const details: Array<{ from: string; to: string; todos: number; calendarEvents: number }> =
        [];
      let todosUpdated = 0;
      let calendarEventsUpdated = 0;
      for (const rename of args.renames) {
        if (rename.from === rename.to) {
          details.push({ from: rename.from, to: rename.to, todos: 0, calendarEvents: 0 });
          continue;
        }
        const movedTodos = await db
          .update(schema.todos)
          .set({ category: rename.to, updatedAt: now })
          .where(eq(schema.todos.category, rename.from))
          .returning();
        const movedEvents = await db
          .update(schema.calendarEvents)
          .set({ category: rename.to, updatedAt: now })
          .where(eq(schema.calendarEvents.category, rename.from))
          .returning();
        details.push({
          from: rename.from,
          to: rename.to,
          todos: movedTodos.length,
          calendarEvents: movedEvents.length,
        });
        todosUpdated += movedTodos.length;
        calendarEventsUpdated += movedEvents.length;
      }
      ctx.invalidateQueries();
      return { todosUpdated, calendarEventsUpdated, details };
    },
  }),

  refreshTodos: defineAction({
    description:
      "Asks the user's agent to re-review memory, recent chats, calendar and mail, sync the next two weeks of Google Calendar events onto the timeline, and bring the to-do list up to date (add new commitments, move changed deadlines, complete finished items). Runs daily in the morning via cron; also callable manually.",
    request: z.object({}),
    response: z.object({ started: z.boolean(), error: z.string().nullable() }),
    async handler(ctx) {
      const today = todayTokyo();
      const message = [
        "この依頼を送ったToDoウィジェットのスペース（タイムライン型のToDo）のToDoリストを見直してください。スペースのslugは環境ごとに異なるので、自分のスペース一覧から該当するものを特定して使う。",
        "",
        "手順:",
        "1. まず artifact の listTodos アクションで現在のリストを確認する。",
        "2. メモリ・直近の会話・カレンダー・メールを確認し、新しく生まれた締切や約束、期限の変更、完了した事柄を洗い出す。",
        "3. Googleカレンダーの表示中の全カレンダーについて、今日から14日先までの予定を読み（繰り返し予定は各回を個別に）、importCalendarAndPlan でタイムラインへ同期する。calendarRangeStart/End は読み取った範囲そのもの、calendarEvents には externalId（予定ID）・calendarName・title・location・category・startAt・endAt（終日予定は allDay=true、endAt は終了日の翌日0時）だけを渡し、説明文・参加者・メールアドレスは渡さない。category は内容から 仕事 / 学習 / プロジェクト / 生活 / その他 に寄せる。planItems は通常空にし、ユーザーが特定の日のタイムラインを埋めるよう頼んだときだけ配置ブロックを入れる。既に配置済みのブロック（scheduledDate/Time あり）は勝手に動かさない。",
        "4. ToDoの変更はこの artifact のアクションで反映する: 新規は addTodo（source='assistant'）、期限や詳細の変更は updateTodo、明らかに完了したものは setTodoDone、重複や自分が入れた陳腐化した項目だけ deleteTodo。",
        "",
        "ルール:",
        "- 根拠のあるものだけ入れる。推測で締切や予定を作らない。",
        "- 既にある項目と重複させない（タイトルと期限で照合する）。ユーザーが手で入れた項目は削除しない。",
        "- タイトルはウィジェットで読める短さにし、詳細は note に書く。category は 仕事 / 学習 / プロジェクト / 生活 / その他 のいずれか。dueDate は Asia/Tokyo の YYYY-MM-DD、時刻が分かれば dueTime も付ける。",
        "- 作業量の見当が付くものには estimateMinutes（見積もり分）を付ける。今日やるべきものは pinned=true で今日のキューに入れてよいが、実行中のもの（startedAt あり）やユーザーが並べたキューの順序は勝手に変えない。",
        "- 期限が過ぎた未完了項目は、済んだ証拠がない限り残す（勝手に完了にしない）。",
        "- 変更がなければ何もしない。",
      ].join("\n");
      const result = await ctx.agent.spawnTask(message, {
        dedupeKey: `todo-refresh-${today}`,
        allowParallel: false,
      });
      if (!result.ok) return { started: false, error: result.error };
      return { started: true, error: null };
    },
  }),
} satisfies ActionsModule;
