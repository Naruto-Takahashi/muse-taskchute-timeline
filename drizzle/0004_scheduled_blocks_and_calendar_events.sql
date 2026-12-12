ALTER TABLE todos ADD COLUMN scheduled_date text;
--> statement-breakpoint
ALTER TABLE todos ADD COLUMN scheduled_time text;
--> statement-breakpoint
ALTER TABLE todos ADD COLUMN first_started_at integer;
--> statement-breakpoint
CREATE TABLE calendar_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  external_id TEXT NOT NULL UNIQUE,
  calendar_name TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'その他',
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  all_day INTEGER NOT NULL DEFAULT 0,
  synced_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
