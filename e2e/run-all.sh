#!/usr/bin/env bash
# The whole browser walk-through on fresh servers, in one command (doc 09 phase 6).
#   ./run-all.sh            build, start the API (in-memory database) and both apps, run every script in order, stop them
#   SKIP_BUILD=1 ./run-all.sh   reuse the last build
#   FROM=t9-services ./run-all.sh   (only with servers already running and earlier scripts done) start at a script
#   SCRIPTS="t1 t2 t3" ./run-all.sh   only these (t25-source-deposits needs its own settings, see its header)
# Stops at the first failing script and prints the tail of its output. Screenshots: $E2E_DIR/shots (default /tmp/tp-e2e).
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
E2E="$ROOT/e2e"
export E2E_DIR="${E2E_DIR:-/tmp/tp-e2e}" API_LOG="${API_LOG:-/tmp/tp-api.log}"
export SHOTS_DIR="${SHOTS_DIR:-$E2E_DIR/shots}"   # t8 also saves its phone and desktop screenshots
STAFF="09350000001:analyst,finance_officer;09350000002:fund_manager,technical_expert;09350000003:compliance_officer,super_admin;09350000004:credit_manager;09350000005:tokenisation_officer;09350000006:finance_manager;09350000007:finance_officer"
ORDER=(t1 t2 t3 t4 t5 t5b-offering investor:t1 investor:t2 t10-invest t11-issuance t6 t7 t8 t9-services t12-fund-services t13-consultation t14-vp t18-contracts t19-debt t20-flexible t26-endings t21-contract-types t22-contract-text t23-addenda t28-fund-wallet t24-fields t15-access t17-withdrawal t16-staff-pages t27-guide t0-phone-fit)
[ -n "${SCRIPTS:-}" ] && read -ra ORDER <<< "$SCRIPTS"
PIDS=()

stop() { for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill "$p" 2>/dev/null; done; pkill -f "src/main.ts" 2>/dev/null; pkill -f "next start" 2>/dev/null; pkill -f next-server 2>/dev/null; fuser -k 3000/tcp 3001/tcp 3002/tcp >/dev/null 2>&1; true; }
wait_for() { for _ in $(seq 1 90); do curl -s -o /dev/null "$1" && return 0; sleep 1; done; echo "not reachable: $1"; return 1; }

if [ -z "${FROM:-}" ]; then
  # a stale server on a port would answer with old code — the most confusing failure there is
  stop; sleep 1
  for port in 3000 3001 3002; do
    if (echo > /dev/tcp/127.0.0.1/$port) 2>/dev/null; then echo "port $port is still in use; stop that process first"; exit 1; fi
  done
  if [ -z "${SKIP_BUILD:-}" ]; then
    echo "== build"
    (cd "$ROOT" && npm run build -w @tp/domain >/dev/null && npm run build -w @tp/web >/tmp/tp-build-web.log 2>&1 && npm run build -w @tp/admin >/tmp/tp-build-admin.log 2>&1) || { echo "build failed (see /tmp/tp-build-*.log)"; exit 1; }
  fi
  rm -rf "$E2E_DIR"
  echo "== start"
  # the walk-through puts weeks of one company's confirmations into minutes; the platform's own limit (30 an hour) is unchanged
  (cd "$ROOT/apps/api" && OTP_MAX_STEP_UP_PER_HOUR=90 APP_ENV=development DATABASE_URL=pglite: DEV_STAFF="$STAFF" DEV_FUND_BALANCE=10000000000000 BANK_COOLING_OFF_HOURS=0 npm run dev > "$API_LOG" 2>&1) & PIDS+=($!)
  (cd "$ROOT" && npm run start -w @tp/web > /tmp/tp-web.log 2>&1) & PIDS+=($!)
  (cd "$ROOT" && npm run start -w @tp/admin > /tmp/tp-admin.log 2>&1) & PIDS+=($!)
  trap stop EXIT
  wait_for http://localhost:3000/api/v1/health || wait_for http://localhost:3000/ || exit 1
  wait_for http://localhost:3001/ && wait_for http://localhost:3002/ || exit 1
fi

cd "$E2E"
started=${FROM:+0}; started=${started:-1}
total=$(date +%s)
for s in "${ORDER[@]}"; do
  name="$s"; run=""; [[ "$s" == investor:* ]] && { name="${s#investor:}"; run="investor"; }
  [ "$started" = 0 ] && { [ "$s" = "$FROM" ] && started=1 || continue; }
  t=$(date +%s)
  out=$(RUN="$run" timeout 900 node "$name.mjs" 2>&1 | grep -v CONSOLE); code=$?
  last=$(echo "$out" | tail -1)
  if echo "$last" | grep -qE "OK"; then printf "%-20s %4ss  %s\n" "$s" "$(( $(date +%s) - t ))" "$last"
  else printf "%-20s FAILED\n" "$s"; echo "$out" | tail -25; exit 1; fi
done
echo "== all passed in $(( $(date +%s) - total ))s; screenshots in $E2E_DIR/shots"
