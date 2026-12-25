// Drizzle schema: docs/ARCHITECTURE.md section 4. drizzle-kit generates the table migration from
// this file. Row security, roles, grants, lookup functions, the exclusion constraint and two
// foreign keys Drizzle can't express (ON DELETE SET NULL on one column of a composite key) are
// hand-written migrations in db/migrations (0000, 0002, 0003, 0004).
//
// Rules every tenant table follows (checked by tests/integration/catalog.test.ts):
// - tenant_id uuid not null, references tenants on delete cascade, first column of an index;
// - unique (tenant_id, id) when other tables point at it, and every reference between tenant
//   tables is a composite key on (tenant_id, …). Foreign keys skip row security, so a plain key
//   would let a booking point at another tenant's staff.
// Relative imports only: drizzle-kit loads this file on its own.

import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { RESERVED_SLUGS } from "../tenancy/slug";
import {
  ACTORS,
  BOOKING_SOURCES,
  BOOKING_STATUSES,
  DEPOSIT_STATUSES,
  EMAIL_DELIVERIES,
  EMAIL_KINDS,
  inList,
  JOBS,
  MEMBERSHIP_ROLES,
  PAID_PLANS,
  PLANS,
  RAZORPAY_SUBSCRIPTION_STATUSES,
  SUBSCRIPTION_STATUSES,
} from "./values";

const citext = customType<{ data: string }>({ dataType: () => "citext" });
const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

const ts = (name: string) => timestamp(name, { withTimezone: true });
const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => ts("created_at").notNull().defaultNow();
const raw = (name: string, expr: string) => check(name, sql.raw(expr));

export type Address = {
  line1: string;
  line2?: string;
  city: string;
  region: string;
  postal: string;
  country: string;
};

// ---------------------------------------------------------------- tenants (row security on id)

export const tenants = pgTable(
  "tenants",
  {
    id: id(),
    slug: text("slug").notNull().unique("tenants_slug_key"),
    name: text("name").notNull(),
    timezone: text("timezone").notNull(),
    currency: char("currency", { length: 3 }).notNull().default("USD"),
    phone: text("phone"),
    email: text("email"),
    address: jsonb("address").$type<Address>().notNull(),
    intro: text("intro").notNull().default(""),
    accentHex: text("accent_hex").notNull(),
    logoUrl: text("logo_url"),
    coverUrl: text("cover_url"),
    cancellationWindowHours: integer("cancellation_window_hours").notNull().default(24),
    minNoticeMinutes: integer("min_notice_minutes").notNull().default(120),
    horizonDays: integer("horizon_days").notNull().default(60),
    slotStepMinutes: integer("slot_step_minutes").notNull().default(15),
    plan: text("plan").notNull().default("starter"),
    billingSubscriptionId: text("billing_subscription_id"),
    billingEventAt: ts("billing_event_at"),
    subscriptionStatus: text("subscription_status").notNull().default("none"),
    pastDueSince: ts("past_due_since"),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  () => [
    raw(
      "tenants_slug_check",
      `slug ~ '^[a-z0-9-]{3,40}$' and not ${inList("slug", RESERVED_SLUGS)}`,
    ),
    raw("tenants_name_check", "char_length(name) between 1 and 80"),
    raw("tenants_timezone_check", "timezone ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+)+$'"),
    raw("tenants_currency_check", "currency ~ '^[A-Z]{3}$'"),
    raw("tenants_phone_check", "phone is null or phone ~ '^\\+[1-9][0-9]{6,14}$'"),
    raw("tenants_address_check", "jsonb_typeof(address) = 'object'"),
    raw("tenants_intro_check", "char_length(intro) <= 400"),
    // Exactly # and six hex digits: the value goes into a style attribute on tenant pages.
    raw("tenants_accent_hex_check", "accent_hex ~ '^#[0-9A-Fa-f]{6}$'"),
    raw("tenants_cancellation_window_check", "cancellation_window_hours between 0 and 336"),
    raw("tenants_min_notice_check", "min_notice_minutes between 0 and 10080"),
    raw("tenants_horizon_check", "horizon_days between 1 and 365"),
    raw("tenants_slot_step_check", "slot_step_minutes in (5, 10, 15, 20, 30, 60)"),
    raw("tenants_plan_check", inList("plan", PLANS)),
    raw("tenants_subscription_status_check", inList("subscription_status", SUBSCRIPTION_STATUSES)),
  ],
);

// ---------------------------------------------------------------- global: users

/** Global (no tenant). Auth library tables (accounts, sessions, …) follow below. */
// ---------------------------------------------------------------- sign-in (Better Auth)
// Global tables, like users: nothing in them says which business or role a user has (that is
// memberships, read through lookup.memberships_for_user on every request). Property names are
// Better Auth's field names (its Drizzle adapter checks them); columns are snake_case. Migration
// 0005 creates them, 0006 adds the checks and grants. See src/lib/auth/auth.ts.

const updatedAt = () => ts("updated_at").notNull().defaultNow();

/** Better Auth's `user` model. */
export const users = pgTable("users", {
  id: id(),
  email: citext("email").notNull().unique("users_email_key"),
  name: text("name"),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Better Auth's `session` model. ip_address and user_agent are kept null (check in 0006). */
export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique("sessions_token_key"),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/** Better Auth's `account` model: its schema requires the table; nothing here uses it. */
export const accounts = pgTable(
  "accounts",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: ts("access_token_expires_at"),
    refreshTokenExpiresAt: ts("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("accounts_user_idx").on(t.userId)],
);

/** Better Auth's `verification` model: magic-link tokens (stored hashed). */
export const verifications = pgTable(
  "verifications",
  {
    id: id(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)],
);

/** Better Auth's `rateLimit` model, in Postgres so every server instance shares the counts. */
export const authRateLimits = pgTable("auth_rate_limits", {
  id: id(),
  key: text("key").notNull().unique("auth_rate_limits_key_key"),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

// ---------------------------------------------------------------- tenant tables

const tenantId = () =>
  uuid("tenant_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "cascade" });

export const staff = pgTable(
  "staff",
  {
    id: id(),
    tenantId: tenantId(),
    displayName: text("display_name").notNull(),
    credentials: text("credentials"),
    bio: text("bio").notNull().default(""),
    initials: text("initials").notNull(),
    active: boolean("active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    unique("staff_tenant_id_id_key").on(t.tenantId, t.id),
    index("staff_tenant_sort_idx").on(t.tenantId, t.sortOrder),
    raw("staff_display_name_check", "char_length(display_name) between 1 and 60"),
    raw("staff_bio_check", "char_length(bio) <= 200"),
    raw("staff_initials_check", "char_length(initials) between 1 and 2"),
  ],
);

export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    tenantId: tenantId(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    // Composite key to staff (tenant_id, staff_id), ON DELETE SET NULL (staff_id): migration 0004.
    staffId: uuid("staff_id"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("memberships_tenant_user_key").on(t.tenantId, t.userId),
    index("memberships_user_idx").on(t.userId),
    raw("memberships_role_check", inList("role", MEMBERSHIP_ROLES)),
  ],
);

export const services = pgTable(
  "services",
  {
    id: id(),
    tenantId: tenantId(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    category: text("category").notNull(),
    durationMin: integer("duration_min").notNull(),
    priceCents: integer("price_cents").notNull(),
    depositCents: integer("deposit_cents").notNull().default(0),
    bufferBeforeMin: integer("buffer_before_min").notNull().default(0),
    bufferAfterMin: integer("buffer_after_min").notNull().default(0),
    active: boolean("active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    unique("services_tenant_id_id_key").on(t.tenantId, t.id),
    index("services_tenant_sort_idx").on(t.tenantId, t.sortOrder),
    raw("services_name_check", "char_length(name) between 2 and 60"),
    raw("services_description_check", "char_length(description) <= 280"),
    raw("services_category_check", "char_length(category) between 1 and 40"),
    raw("services_duration_check", "duration_min between 10 and 480 and duration_min % 5 = 0"),
    raw("services_price_check", "price_cents between 0 and 500000"),
    raw("services_deposit_check", "deposit_cents between 0 and price_cents"),
    raw("services_buffer_before_check", "buffer_before_min between 0 and 60"),
    raw("services_buffer_after_check", "buffer_after_min between 0 and 60"),
  ],
);

export const staffServices = pgTable(
  "staff_services",
  {
    tenantId: tenantId(),
    staffId: uuid("staff_id").notNull(),
    serviceId: uuid("service_id").notNull(),
  },
  (t) => [
    // ARCHITECTURE.md says pk (staff_id, service_id); leading with tenant_id gives the same
    // uniqueness (IDs are global) and is the tenant index.
    primaryKey({ name: "staff_services_pkey", columns: [t.tenantId, t.staffId, t.serviceId] }),
    index("staff_services_service_idx").on(t.tenantId, t.serviceId),
    foreignKey({
      name: "staff_services_staff_fkey",
      columns: [t.tenantId, t.staffId],
      foreignColumns: [staff.tenantId, staff.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "staff_services_service_fkey",
      columns: [t.tenantId, t.serviceId],
      foreignColumns: [services.tenantId, services.id],
    }).onDelete("cascade"),
  ],
);

const weeklyRange = () => ({
  id: id(),
  tenantId: tenantId(),
  staffId: uuid("staff_id").notNull(),
  /** ISO weekday, Monday = 1. */
  weekday: smallint("weekday").notNull(),
  startLocal: time("start_local").notNull(),
  endLocal: time("end_local").notNull(),
});

export const workingHours = pgTable("working_hours", weeklyRange(), (t) => [
  index("working_hours_staff_idx").on(t.tenantId, t.staffId, t.weekday),
  foreignKey({
    name: "working_hours_staff_fkey",
    columns: [t.tenantId, t.staffId],
    foreignColumns: [staff.tenantId, staff.id],
  }).onDelete("cascade"),
  raw("working_hours_weekday_check", "weekday between 1 and 7"),
  raw("working_hours_range_check", "end_local > start_local"),
]);

export const breaks = pgTable(
  "breaks",
  { ...weeklyRange(), label: text("label").notNull().default("") },
  (t) => [
    index("breaks_staff_idx").on(t.tenantId, t.staffId, t.weekday),
    foreignKey({
      name: "breaks_staff_fkey",
      columns: [t.tenantId, t.staffId],
      foreignColumns: [staff.tenantId, staff.id],
    }).onDelete("cascade"),
    raw("breaks_weekday_check", "weekday between 1 and 7"),
    raw("breaks_range_check", "end_local > start_local"),
    raw("breaks_label_check", "char_length(label) <= 40"),
  ],
);

export const timeOff = pgTable(
  "time_off",
  {
    id: id(),
    tenantId: tenantId(),
    staffId: uuid("staff_id").notNull(),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    allDay: boolean("all_day").notNull().default(false),
    reason: text("reason"),
  },
  (t) => [
    index("time_off_staff_idx").on(t.tenantId, t.staffId, t.startsAt),
    foreignKey({
      name: "time_off_staff_fkey",
      columns: [t.tenantId, t.staffId],
      foreignColumns: [staff.tenantId, staff.id],
    }).onDelete("cascade"),
    raw("time_off_range_check", "ends_at > starts_at"),
    raw("time_off_reason_check", "reason is null or char_length(reason) <= 80"),
  ],
);

export const clients = pgTable(
  "clients",
  {
    id: id(),
    tenantId: tenantId(),
    email: citext("email").notNull(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    /** E.164, e.g. +15125550147. */
    phone: text("phone"),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("clients_tenant_email_key").on(t.tenantId, t.email),
    unique("clients_tenant_id_id_key").on(t.tenantId, t.id),
    raw("clients_first_name_check", "char_length(first_name) between 1 and 60"),
    raw("clients_last_name_check", "char_length(last_name) between 1 and 60"),
    raw("clients_email_check", "char_length(email) <= 254 and email ~ '^[^@\\s]+@[^@\\s]+$'"),
    raw("clients_phone_check", "phone is null or phone ~ '^\\+[1-9][0-9]{6,14}$'"),
    raw("clients_notes_check", "notes is null or char_length(notes) <= 1000"),
  ],
);

export const bookings = pgTable(
  "bookings",
  {
    id: id(),
    tenantId: tenantId(),
    serviceId: uuid("service_id").notNull(),
    staffId: uuid("staff_id").notNull(),
    clientId: uuid("client_id").notNull(),
    startAt: ts("start_at").notNull(),
    endAt: ts("end_at").notNull(),
    bufferBeforeMin: integer("buffer_before_min").notNull(),
    bufferAfterMin: integer("buffer_after_min").notNull(),
    blockStartAt: ts("block_start_at").notNull(),
    blockEndAt: ts("block_end_at").notNull(),
    status: text("status").notNull(),
    priceCents: integer("price_cents").notNull(),
    depositCents: integer("deposit_cents").notNull(),
    depositStatus: text("deposit_status").notNull(),
    paymentOrderId: text("payment_order_id").unique("bookings_payment_order_id_key"),
    paymentId: text("payment_id"),
    refundId: text("refund_id"),
    holdExpiresAt: ts("hold_expires_at"),
    manageTokenHash: bytea("manage_token_hash").notNull(),
    clientTimezone: text("client_timezone"),
    clientNote: text("client_note"),
    source: text("source").notNull(),
    icsSequence: integer("ics_sequence").notNull().default(0),
    reminderSentAt: ts("reminder_sent_at"),
    canceledAt: ts("canceled_at"),
    canceledBy: text("canceled_by"),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("bookings_tenant_id_id_key").on(t.tenantId, t.id),
    index("bookings_tenant_start_idx").on(t.tenantId, t.startAt),
    index("bookings_tenant_staff_start_idx").on(t.tenantId, t.staffId, t.startAt),
    index("bookings_tenant_client_idx").on(t.tenantId, t.clientId),
    uniqueIndex("bookings_manage_token_hash_key").on(t.manageTokenHash),
    index("bookings_status_hold_idx").on(t.status, t.holdExpiresAt),
    foreignKey({
      name: "bookings_service_fkey",
      columns: [t.tenantId, t.serviceId],
      foreignColumns: [services.tenantId, services.id],
    }),
    foreignKey({
      name: "bookings_staff_fkey",
      columns: [t.tenantId, t.staffId],
      foreignColumns: [staff.tenantId, staff.id],
    }),
    foreignKey({
      name: "bookings_client_fkey",
      columns: [t.tenantId, t.clientId],
      foreignColumns: [clients.tenantId, clients.id],
    }),
    raw("bookings_time_check", "end_at > start_at"),
    raw(
      "bookings_buffers_check",
      "buffer_before_min between 0 and 60 and buffer_after_min between 0 and 60",
    ),
    // The block is derived from the appointment and the copied buffers. lib/booking computes it
    // (a generated column can't: timestamptz ± interval isn't immutable); this keeps it honest.
    raw(
      "bookings_block_check",
      "block_start_at = start_at - make_interval(mins => buffer_before_min) and " +
        "block_end_at = end_at + make_interval(mins => buffer_after_min)",
    ),
    raw("bookings_status_check", inList("status", BOOKING_STATUSES)),
    raw("bookings_deposit_status_check", inList("deposit_status", DEPOSIT_STATUSES)),
    raw("bookings_price_check", "price_cents >= 0 and deposit_cents between 0 and price_cents"),
    raw("bookings_deposit_none_check", "(deposit_cents = 0) = (deposit_status = 'none')"),
    // A pending booking needs a hold time; it stays on an expired one as history.
    raw("bookings_hold_check", "status <> 'pending_payment' or hold_expires_at is not null"),
    raw(
      "bookings_canceled_check",
      "(status = 'canceled') = (canceled_at is not null and canceled_by is not null)",
    ),
    raw("bookings_canceled_by_check", `canceled_by is null or ${inList("canceled_by", ACTORS)}`),
    raw("bookings_token_hash_check", "octet_length(manage_token_hash) = 32"),
    raw("bookings_client_note_check", "client_note is null or char_length(client_note) <= 280"),
    raw("bookings_source_check", inList("source", BOOKING_SOURCES)),
    raw("bookings_ics_sequence_check", "ics_sequence >= 0"),
  ],
);

export const bookingEvents = pgTable(
  "booking_events",
  {
    id: id(),
    tenantId: tenantId(),
    bookingId: uuid("booking_id").notNull(),
    type: text("type").notNull(),
    actor: text("actor").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    index("booking_events_booking_idx").on(t.tenantId, t.bookingId, t.createdAt),
    foreignKey({
      name: "booking_events_booking_fkey",
      columns: [t.tenantId, t.bookingId],
      foreignColumns: [bookings.tenantId, bookings.id],
    }).onDelete("cascade"),
    raw("booking_events_type_check", "type ~ '^[a-z_]{2,40}$'"),
    raw("booking_events_actor_check", inList("actor", ACTORS)),
  ],
);

export const emailLog = pgTable(
  "email_log",
  {
    id: id(),
    tenantId: tenantId(),
    // Composite key to bookings, ON DELETE SET NULL (booking_id): migration 0004.
    bookingId: uuid("booking_id"),
    kind: text("kind").notNull(),
    fromName: text("from_name").notNull(),
    toEmail: text("to_email").notNull(),
    toName: text("to_name").notNull(),
    subject: text("subject").notNull(),
    html: text("html").notNull(),
    textBody: text("text_body").notNull(),
    ics: text("ics"),
    delivery: text("delivery").notNull().default("outbox"),
    resendId: text("resend_id"),
    createdAt: createdAt(),
  },
  (t) => [
    index("email_log_tenant_created_idx").on(t.tenantId, t.createdAt.desc()),
    index("email_log_tenant_booking_idx").on(t.tenantId, t.bookingId),
    raw("email_log_kind_check", inList("kind", EMAIL_KINDS)),
    raw("email_log_delivery_check", inList("delivery", EMAIL_DELIVERIES)),
  ],
);

// ---------------------------------------------------------------- global tables

/**
 * Global on purpose: a Razorpay webhook arrives before the tenant is known, and the event ID must
 * be unique across tenants for idempotency. tenant_id is filled in once the event is matched to a
 * row. The one table with a tenant_id column and no row security (see catalog.test.ts).
 */
// Every Razorpay subscription a business has started (PRD F16). tenants.billing_subscription_id
// names the current one; a replacement (F16.4, F16.6) is a new row naming the one it replaces,
// and becomes current only when Razorpay says it is active. Written by the billing actions
// (created, a scheduled change, cancel at period end) and by the webhook (status, period).
export const billingSubscriptions = pgTable(
  "billing_subscriptions",
  {
    /** Razorpay's sub_… ID. */
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    plan: text("plan").notNull(),
    status: text("status").notNull().default("created"),
    /** The subscription this one replaces, if any. */
    replacesId: text("replaces_id"),
    /** A downgrade waiting for the end of the paid month (F16.4). */
    scheduledPlan: text("scheduled_plan"),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    currentEnd: ts("current_end"),
    chargeAt: ts("charge_at"),
    /** The created_at of the last webhook event applied to this row. */
    eventAt: ts("event_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("billing_subscriptions_tenant_idx").on(t.tenantId, t.createdAt),
    raw("billing_subscriptions_id_check", "id ~ '^sub_[A-Za-z0-9]{6,40}$'"),
    raw("billing_subscriptions_plan_check", inList("plan", PAID_PLANS)),
    raw(
      "billing_subscriptions_scheduled_plan_check",
      `scheduled_plan is null or ${inList("scheduled_plan", PLANS)}`,
    ),
    raw("billing_subscriptions_status_check", inList("status", RAZORPAY_SUBSCRIPTION_STATUSES)),
  ],
);

export const paymentEvents = pgTable(
  "payment_events",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "set null" }),
    eventAt: ts("event_at").notNull(),
    receivedAt: ts("received_at").notNull().defaultNow(),
    processedAt: ts("processed_at"),
    error: text("error"),
  },
  (t) => [index("payment_events_tenant_idx").on(t.tenantId)],
);

export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: ts("window_start").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [
    primaryKey({ name: "rate_limits_pkey", columns: [t.key, t.windowStart] }),
    raw("rate_limits_count_check", "count >= 0"),
  ],
);

export const jobRuns = pgTable(
  "job_runs",
  {
    id: id(),
    job: text("job").notNull(),
    startedAt: ts("started_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
    ok: boolean("ok"),
    processed: integer("processed").notNull().default(0),
    error: text("error"),
  },
  (t) => [
    index("job_runs_job_started_idx").on(t.job, t.startedAt.desc()),
    raw("job_runs_job_check", inList("job", JOBS)),
    raw("job_runs_processed_check", "processed >= 0"),
  ],
);
