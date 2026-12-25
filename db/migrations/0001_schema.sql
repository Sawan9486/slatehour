CREATE TABLE "booking_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"type" text NOT NULL,
	"actor" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_events_type_check" CHECK (type ~ '^[a-z_]{2,40}$'),
	CONSTRAINT "booking_events_actor_check" CHECK (actor in ('client', 'owner', 'staff', 'system'))
);
--> statement-breakpoint
CREATE TABLE "bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"buffer_before_min" integer NOT NULL,
	"buffer_after_min" integer NOT NULL,
	"block_start_at" timestamp with time zone NOT NULL,
	"block_end_at" timestamp with time zone NOT NULL,
	"status" text NOT NULL,
	"price_cents" integer NOT NULL,
	"deposit_cents" integer NOT NULL,
	"deposit_status" text NOT NULL,
	"payment_order_id" text,
	"payment_id" text,
	"refund_id" text,
	"hold_expires_at" timestamp with time zone,
	"manage_token_hash" "bytea" NOT NULL,
	"client_timezone" text,
	"client_note" text,
	"source" text NOT NULL,
	"ics_sequence" integer DEFAULT 0 NOT NULL,
	"reminder_sent_at" timestamp with time zone,
	"canceled_at" timestamp with time zone,
	"canceled_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bookings_payment_order_id_key" UNIQUE("payment_order_id"),
	CONSTRAINT "bookings_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "bookings_time_check" CHECK (end_at > start_at),
	CONSTRAINT "bookings_buffers_check" CHECK (buffer_before_min between 0 and 60 and buffer_after_min between 0 and 60),
	CONSTRAINT "bookings_block_check" CHECK (block_start_at = start_at - make_interval(mins => buffer_before_min) and block_end_at = end_at + make_interval(mins => buffer_after_min)),
	CONSTRAINT "bookings_status_check" CHECK (status in ('pending_payment', 'confirmed', 'completed', 'no_show', 'canceled', 'expired')),
	CONSTRAINT "bookings_deposit_status_check" CHECK (deposit_status in ('none', 'pending', 'paid', 'refund_due', 'refunded', 'forfeited')),
	CONSTRAINT "bookings_price_check" CHECK (price_cents >= 0 and deposit_cents between 0 and price_cents),
	CONSTRAINT "bookings_deposit_none_check" CHECK ((deposit_cents = 0) = (deposit_status = 'none')),
	CONSTRAINT "bookings_hold_check" CHECK (status <> 'pending_payment' or hold_expires_at is not null),
	CONSTRAINT "bookings_canceled_check" CHECK ((status = 'canceled') = (canceled_at is not null and canceled_by is not null)),
	CONSTRAINT "bookings_canceled_by_check" CHECK (canceled_by is null or canceled_by in ('client', 'owner', 'staff', 'system')),
	CONSTRAINT "bookings_token_hash_check" CHECK (octet_length(manage_token_hash) = 32),
	CONSTRAINT "bookings_client_note_check" CHECK (client_note is null or char_length(client_note) <= 280),
	CONSTRAINT "bookings_source_check" CHECK (source in ('public', 'dashboard')),
	CONSTRAINT "bookings_ics_sequence_check" CHECK (ics_sequence >= 0)
);
--> statement-breakpoint
CREATE TABLE "breaks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"weekday" smallint NOT NULL,
	"start_local" time NOT NULL,
	"end_local" time NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	CONSTRAINT "breaks_weekday_check" CHECK (weekday between 1 and 7),
	CONSTRAINT "breaks_range_check" CHECK (end_local > start_local),
	CONSTRAINT "breaks_label_check" CHECK (char_length(label) <= 40)
);
--> statement-breakpoint
CREATE TABLE "clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"email" "citext" NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"phone" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clients_tenant_email_key" UNIQUE("tenant_id","email"),
	CONSTRAINT "clients_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "clients_first_name_check" CHECK (char_length(first_name) between 1 and 60),
	CONSTRAINT "clients_last_name_check" CHECK (char_length(last_name) between 1 and 60),
	CONSTRAINT "clients_email_check" CHECK (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+$'),
	CONSTRAINT "clients_phone_check" CHECK (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
	CONSTRAINT "clients_notes_check" CHECK (notes is null or char_length(notes) <= 1000)
);
--> statement-breakpoint
CREATE TABLE "email_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"booking_id" uuid,
	"kind" text NOT NULL,
	"from_name" text NOT NULL,
	"to_email" text NOT NULL,
	"to_name" text NOT NULL,
	"subject" text NOT NULL,
	"html" text NOT NULL,
	"text_body" text NOT NULL,
	"ics" text,
	"delivery" text DEFAULT 'outbox' NOT NULL,
	"resend_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_log_kind_check" CHECK (kind in ('confirmed', 'changed', 'canceled', 'reminder', 'manage_links', 'new_booking')),
	CONSTRAINT "email_log_delivery_check" CHECK (delivery in ('outbox', 'owner_copy', 'copy_failed'))
);
--> statement-breakpoint
CREATE TABLE "job_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"ok" boolean,
	"processed" integer DEFAULT 0 NOT NULL,
	"error" text,
	CONSTRAINT "job_runs_job_check" CHECK (job in ('reminders', 'expire-holds', 'reset-demo')),
	CONSTRAINT "job_runs_processed_check" CHECK (processed >= 0)
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"staff_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memberships_tenant_user_key" UNIQUE("tenant_id","user_id"),
	CONSTRAINT "memberships_role_check" CHECK (role in ('owner', 'staff'))
);
--> statement-breakpoint
CREATE TABLE "payment_events" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"tenant_id" uuid,
	"event_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "rate_limits_pkey" PRIMARY KEY("key","window_start"),
	CONSTRAINT "rate_limits_count_check" CHECK (count >= 0)
);
--> statement-breakpoint
CREATE TABLE "services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"category" text NOT NULL,
	"duration_min" integer NOT NULL,
	"price_cents" integer NOT NULL,
	"deposit_cents" integer DEFAULT 0 NOT NULL,
	"buffer_before_min" integer DEFAULT 0 NOT NULL,
	"buffer_after_min" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "services_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "services_name_check" CHECK (char_length(name) between 2 and 60),
	CONSTRAINT "services_description_check" CHECK (char_length(description) <= 280),
	CONSTRAINT "services_category_check" CHECK (char_length(category) between 1 and 40),
	CONSTRAINT "services_duration_check" CHECK (duration_min between 10 and 480 and duration_min % 5 = 0),
	CONSTRAINT "services_price_check" CHECK (price_cents between 0 and 500000),
	CONSTRAINT "services_deposit_check" CHECK (deposit_cents between 0 and price_cents),
	CONSTRAINT "services_buffer_before_check" CHECK (buffer_before_min between 0 and 60),
	CONSTRAINT "services_buffer_after_check" CHECK (buffer_after_min between 0 and 60)
);
--> statement-breakpoint
CREATE TABLE "staff" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"display_name" text NOT NULL,
	"credentials" text,
	"bio" text DEFAULT '' NOT NULL,
	"initials" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "staff_display_name_check" CHECK (char_length(display_name) between 1 and 60),
	CONSTRAINT "staff_bio_check" CHECK (char_length(bio) <= 200),
	CONSTRAINT "staff_initials_check" CHECK (char_length(initials) between 1 and 2)
);
--> statement-breakpoint
CREATE TABLE "staff_services" (
	"tenant_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	CONSTRAINT "staff_services_pkey" PRIMARY KEY("tenant_id","staff_id","service_id")
);
--> statement-breakpoint
CREATE TABLE "tenants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"timezone" text NOT NULL,
	"currency" char(3) DEFAULT 'USD' NOT NULL,
	"phone" text,
	"email" text,
	"address" jsonb NOT NULL,
	"intro" text DEFAULT '' NOT NULL,
	"accent_hex" text NOT NULL,
	"logo_url" text,
	"cover_url" text,
	"cancellation_window_hours" integer DEFAULT 24 NOT NULL,
	"min_notice_minutes" integer DEFAULT 120 NOT NULL,
	"horizon_days" integer DEFAULT 60 NOT NULL,
	"slot_step_minutes" integer DEFAULT 15 NOT NULL,
	"plan" text DEFAULT 'starter' NOT NULL,
	"billing_subscription_id" text,
	"billing_event_at" timestamp with time zone,
	"subscription_status" text DEFAULT 'none' NOT NULL,
	"past_due_since" timestamp with time zone,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenants_slug_key" UNIQUE("slug"),
	CONSTRAINT "tenants_slug_check" CHECK (slug ~ '^[a-z0-9-]{3,40}$' and not slug in ('www', 'app', 'api', 'admin', 'dashboard', 'signin', 'styleguide', 'b', 'm')),
	CONSTRAINT "tenants_name_check" CHECK (char_length(name) between 1 and 80),
	CONSTRAINT "tenants_timezone_check" CHECK (timezone ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+)+$'),
	CONSTRAINT "tenants_currency_check" CHECK (currency ~ '^[A-Z]{3}$'),
	CONSTRAINT "tenants_phone_check" CHECK (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
	CONSTRAINT "tenants_address_check" CHECK (jsonb_typeof(address) = 'object'),
	CONSTRAINT "tenants_intro_check" CHECK (char_length(intro) <= 400),
	CONSTRAINT "tenants_accent_hex_check" CHECK (accent_hex ~ '^#[0-9A-Fa-f]{6}$'),
	CONSTRAINT "tenants_cancellation_window_check" CHECK (cancellation_window_hours between 0 and 336),
	CONSTRAINT "tenants_min_notice_check" CHECK (min_notice_minutes between 0 and 10080),
	CONSTRAINT "tenants_horizon_check" CHECK (horizon_days between 1 and 365),
	CONSTRAINT "tenants_slot_step_check" CHECK (slot_step_minutes in (5, 10, 15, 20, 30, 60)),
	CONSTRAINT "tenants_plan_check" CHECK (plan in ('starter', 'studio', 'practice')),
	CONSTRAINT "tenants_subscription_status_check" CHECK (subscription_status in ('active', 'past_due', 'canceled', 'none'))
);
--> statement-breakpoint
CREATE TABLE "time_off" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"all_day" boolean DEFAULT false NOT NULL,
	"reason" text,
	CONSTRAINT "time_off_range_check" CHECK (ends_at > starts_at),
	CONSTRAINT "time_off_reason_check" CHECK (reason is null or char_length(reason) <= 80)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" "citext" NOT NULL,
	"name" text,
	"email_verified" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_key" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "working_hours" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"weekday" smallint NOT NULL,
	"start_local" time NOT NULL,
	"end_local" time NOT NULL,
	CONSTRAINT "working_hours_weekday_check" CHECK (weekday between 1 and 7),
	CONSTRAINT "working_hours_range_check" CHECK (end_local > start_local)
);
--> statement-breakpoint
ALTER TABLE "booking_events" ADD CONSTRAINT "booking_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_events" ADD CONSTRAINT "booking_events_booking_fkey" FOREIGN KEY ("tenant_id","booking_id") REFERENCES "public"."bookings"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_service_fkey" FOREIGN KEY ("tenant_id","service_id") REFERENCES "public"."services"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_staff_fkey" FOREIGN KEY ("tenant_id","staff_id") REFERENCES "public"."staff"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_client_fkey" FOREIGN KEY ("tenant_id","client_id") REFERENCES "public"."clients"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "breaks" ADD CONSTRAINT "breaks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "breaks" ADD CONSTRAINT "breaks_staff_fkey" FOREIGN KEY ("tenant_id","staff_id") REFERENCES "public"."staff"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_log" ADD CONSTRAINT "email_log_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff" ADD CONSTRAINT "staff_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_services" ADD CONSTRAINT "staff_services_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_services" ADD CONSTRAINT "staff_services_staff_fkey" FOREIGN KEY ("tenant_id","staff_id") REFERENCES "public"."staff"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_services" ADD CONSTRAINT "staff_services_service_fkey" FOREIGN KEY ("tenant_id","service_id") REFERENCES "public"."services"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_off" ADD CONSTRAINT "time_off_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_off" ADD CONSTRAINT "time_off_staff_fkey" FOREIGN KEY ("tenant_id","staff_id") REFERENCES "public"."staff"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "working_hours" ADD CONSTRAINT "working_hours_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "working_hours" ADD CONSTRAINT "working_hours_staff_fkey" FOREIGN KEY ("tenant_id","staff_id") REFERENCES "public"."staff"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_events_booking_idx" ON "booking_events" USING btree ("tenant_id","booking_id","created_at");--> statement-breakpoint
CREATE INDEX "bookings_tenant_start_idx" ON "bookings" USING btree ("tenant_id","start_at");--> statement-breakpoint
CREATE INDEX "bookings_tenant_staff_start_idx" ON "bookings" USING btree ("tenant_id","staff_id","start_at");--> statement-breakpoint
CREATE INDEX "bookings_tenant_client_idx" ON "bookings" USING btree ("tenant_id","client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bookings_manage_token_hash_key" ON "bookings" USING btree ("manage_token_hash");--> statement-breakpoint
CREATE INDEX "bookings_status_hold_idx" ON "bookings" USING btree ("status","hold_expires_at");--> statement-breakpoint
CREATE INDEX "breaks_staff_idx" ON "breaks" USING btree ("tenant_id","staff_id","weekday");--> statement-breakpoint
CREATE INDEX "email_log_tenant_created_idx" ON "email_log" USING btree ("tenant_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "email_log_tenant_booking_idx" ON "email_log" USING btree ("tenant_id","booking_id");--> statement-breakpoint
CREATE INDEX "job_runs_job_started_idx" ON "job_runs" USING btree ("job","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "memberships_user_idx" ON "memberships" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "payment_events_tenant_idx" ON "payment_events" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "services_tenant_sort_idx" ON "services" USING btree ("tenant_id","sort_order");--> statement-breakpoint
CREATE INDEX "staff_tenant_sort_idx" ON "staff" USING btree ("tenant_id","sort_order");--> statement-breakpoint
CREATE INDEX "staff_services_service_idx" ON "staff_services" USING btree ("tenant_id","service_id");--> statement-breakpoint
CREATE INDEX "time_off_staff_idx" ON "time_off" USING btree ("tenant_id","staff_id","starts_at");--> statement-breakpoint
CREATE INDEX "working_hours_staff_idx" ON "working_hours" USING btree ("tenant_id","staff_id","weekday");