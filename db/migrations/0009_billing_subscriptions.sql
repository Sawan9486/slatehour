CREATE TABLE "billing_subscriptions" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"plan" text NOT NULL,
	"status" text DEFAULT 'created' NOT NULL,
	"replaces_id" text,
	"scheduled_plan" text,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"current_end" timestamp with time zone,
	"charge_at" timestamp with time zone,
	"event_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_subscriptions_id_check" CHECK (id ~ '^sub_[A-Za-z0-9]{6,40}$'),
	CONSTRAINT "billing_subscriptions_plan_check" CHECK (plan in ('studio', 'practice')),
	CONSTRAINT "billing_subscriptions_scheduled_plan_check" CHECK (scheduled_plan is null or scheduled_plan in ('starter', 'studio', 'practice')),
	CONSTRAINT "billing_subscriptions_status_check" CHECK (status in ('created', 'authenticated', 'active', 'pending', 'halted', 'cancelled', 'completed', 'expired', 'paused'))
);
--> statement-breakpoint
ALTER TABLE "billing_subscriptions" ADD CONSTRAINT "billing_subscriptions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "billing_subscriptions_tenant_idx" ON "billing_subscriptions" USING btree ("tenant_id","created_at");