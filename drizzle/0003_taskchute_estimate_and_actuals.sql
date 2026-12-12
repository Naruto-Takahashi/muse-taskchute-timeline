ALTER TABLE todos ADD COLUMN estimate_minutes integer;
--> statement-breakpoint
ALTER TABLE todos ADD COLUMN started_at integer;
--> statement-breakpoint
ALTER TABLE todos ADD COLUMN actual_minutes integer;
--> statement-breakpoint
ALTER TABLE todos ADD COLUMN queue_order integer;
