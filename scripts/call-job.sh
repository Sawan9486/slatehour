#!/usr/bin/env bash
# Runs one scheduled job on the deployed app: POST /api/cron/$JOB, again while the answer says
# more work is waiting, up to 5 times (PRD F11.5). Used by .github/workflows/schedules.yml.
# Locally:  JOB=reminders APP_URL=http://localhost:3200 pnpm with-db ./scripts/call-job.sh
#
# Needs JOB, APP_URL and CRON_SECRET. The secret goes to curl on standard input, so it is never in
# the process list, and it is never printed. Redirects aren't followed, so it can't be passed on.
set -euo pipefail

fail() {
  echo "call-job: $1" >&2
  exit "${2:-1}"
}

case "${JOB:-}" in
  reminders | expire-holds | reset-demo) ;;
  *) fail "JOB must be reminders, expire-holds or reset-demo." 2 ;;
esac
[[ -n "${CRON_SECRET:-}" ]] || fail "CRON_SECRET is not set." 2
[[ "$CRON_SECRET" =~ ^[A-Za-z0-9+/=_.-]+$ ]] || fail "CRON_SECRET has characters it shouldn't." 2
case "${APP_URL:-}" in
  https://*) ;;
  http://localhost | http://localhost:* | http://127.0.0.1 | http://127.0.0.1:*) ;;
  *) fail "APP_URL must be the https:// address of the app (http only on localhost)." 2 ;;
esac

for run in 1 2 3 4 5; do
  # A job is safe to repeat, so a dropped connection or a waking database is simply tried again.
  answer=$(
    printf 'header = "Authorization: Bearer %s"\n' "$CRON_SECRET" |
      curl --config - --silent --show-error --request POST --max-time 90 \
        --retry 2 --retry-connrefused --retry-delay "${RETRY_DELAY:-5}" \
        --write-out '\n%{http_code}' "${APP_URL%/}/api/cron/$JOB"
  ) || fail "$JOB: the app didn't answer."
  status=${answer##*$'\n'}
  body=${answer%$'\n'*}
  [[ "$status" == 200 ]] || fail "$JOB: HTTP $status."
  echo "$JOB, run $run: $body"
  [[ "$body" == *'"more":true'* ]] || exit 0
done
echo "$JOB: more is waiting; the next scheduled run carries on."
