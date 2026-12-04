ALTER TABLE contacts ADD `failed_attempts` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE contacts ADD `locked_until` integer;