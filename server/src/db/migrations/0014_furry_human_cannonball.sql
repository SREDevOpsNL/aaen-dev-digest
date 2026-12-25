ALTER TABLE "pull_requests" ADD COLUMN "snapshot_sha" text;--> statement-breakpoint
ALTER TABLE "pull_requests" ADD COLUMN "snapshot_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pull_requests" ADD COLUMN "head_synced_at" timestamp with time zone;