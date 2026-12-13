#!/usr/bin/env bash
# FreshCraft backup: consistent MongoDB snapshot (data + receipts, which live in GridFS) → Backblaze B2.
#
#   backup.sh loop   # default: run now, then every BACKUP_INTERVAL_HOURS
#   backup.sh once   # run a single backup and exit
#
# Env:
#   MONGO_URL                 mongodb://mongo:27017/freshcraft?replicaSet=rs0
#   BACKUP_REMOTE             rclone destination, e.g. b2:my-bucket/freshcraft
#   BACKUP_ENCRYPTION_PASSPHRASE  required: archives are encrypted before upload (see common.sh)
#   RCLONE_CONFIG_B2_TYPE=b2, RCLONE_CONFIG_B2_ACCOUNT=<keyID>, RCLONE_CONFIG_B2_KEY=<applicationKey>
#   BACKUP_INTERVAL_HOURS     default 168 (once a week)
#   BACKUP_KEEP_DAYS          daily snapshots older than this are pruned (default 30)
#   BACKUP_KEEP_MONTHLY_DAYS  first snapshot of each month is kept this long (default 400)
#   BACKUP_HEALTHCHECK_URL    optional; pinged on success, /fail appended on failure (healthchecks.io style)
set -euo pipefail

: "${MONGO_URL:?MONGO_URL is required}"
: "${BACKUP_REMOTE:?Set BACKUP_REMOTE, e.g. b2:my-bucket/freshcraft}"
INTERVAL_H="${BACKUP_INTERVAL_HOURS:-168}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-30}"
KEEP_MONTHLY="${BACKUP_KEEP_MONTHLY_DAYS:-400}"
STAGING="${BACKUP_STAGING:-/staging}"
# shellcheck source=common.sh
. "$(dirname "$0")/common.sh"
setup_remote

log() { echo "[backup $(date -u +%FT%TZ)] $*"; }

status() { # status <ok|error> <message> [bytes] [location]
	local now; now=$(date -u +%FT%TZ)
	local js
	if [ "$1" = ok ]; then
		js="db.system_status.updateOne({_id:'backup'},{\$set:{lastSuccessAt:new Date('$now'),lastAttemptAt:new Date('$now'),lastError:null,sizeBytes:${3:-0},location:'${4:-}'}},{upsert:true})"
	else
		local msg=${2//\'/}
		js="db.system_status.updateOne({_id:'backup'},{\$set:{lastAttemptAt:new Date('$now'),lastError:'${msg:0:300}'}},{upsert:true})"
	fi
	mongosh "$MONGO_URL" --quiet --eval "$js" >/dev/null 2>&1 || true
}

ping_hc() { [ -n "${BACKUP_HEALTHCHECK_URL:-}" ] && curl -fsS -m 10 "$BACKUP_HEALTHCHECK_URL$1" >/dev/null 2>&1 || true; }

run_backup() {
	local stamp day month file
	stamp=$(date -u +%Y%m%dT%H%M%SZ)
	day=$(date -u +%Y/%m/%d)
	month=$(date -u +%Y-%m)
	file="$STAGING/freshcraft-$stamp.archive.gz"
	mkdir -p "$STAGING"

	log "dumping database"
	# --oplog gives a point-in-time consistent snapshot. It needs the replica set and a whole-server
	# dump, so the database name is stripped from the URL (the server only holds FreshCraft).
	local cfg; cfg=$(tool_config "$(server_uri "$MONGO_URL")")
	trap 'rm -f "$cfg"' RETURN
	mongodump --config="$cfg" --oplog --archive="$file" --gzip --quiet
	[ -s "$file" ] || { log "dump produced no file"; return 1; }
	local bytes; bytes=$(wc -c < "$file" | tr -d " ")

	log "verifying archive"
	mongorestore --config="$cfg" --archive="$file" --gzip --dryRun --quiet

	log "uploading $((bytes / 1024)) KiB (encrypted: $([ "$REMOTE" = fccrypt: ] && echo yes || echo NO)) to $BACKUP_REMOTE"
	rclone copyto "$file" "$(rpath "daily/$day/$(basename "$file")")" --retries 5 --low-level-retries 10 -q

	# Keep the first snapshot of each month for longer.
	if ! rclone lsf "$(rpath monthly/)" -q 2>/dev/null | grep -q "^$month"; then
		rclone copyto "$file" "$(rpath "monthly/$month-$(basename "$file")")"
	fi

	log "pruning: daily > ${KEEP_DAYS}d, monthly > ${KEEP_MONTHLY}d"
	rclone delete "$(rpath daily/)" --min-age "${KEEP_DAYS}d" --rmdirs -q 2>/dev/null || true
	rclone delete "$(rpath monthly/)" --min-age "${KEEP_MONTHLY}d" -q 2>/dev/null || true

	rm -f "$file"
	status ok "" "$bytes" "daily/$day/$(basename "$file")"
	ping_hc ""
	log "done"
}

attempt() {
	# Run in a subshell with errexit on: any failed step fails the whole backup.
	# (Calling it inside `if` or `$( )` would silently disable `set -e`.)
	local logf="$STAGING/last.log" rc
	mkdir -p "$STAGING"
	set +e
	( set -e; run_backup ) >"$logf" 2>&1
	rc=$?
	set -e
	cat "$logf"
	if [ $rc -ne 0 ]; then
		log "FAILED (exit $rc)"
		status error "$(grep -v '^\[backup' "$logf" | tail -1)"
		ping_hc "/fail"
		rm -f "$STAGING"/*.archive.gz
		return 1
	fi
}

case "${1:-loop}" in
	once) attempt ;;
	loop)
		while true; do
			attempt || true
			sleep $((INTERVAL_H * 3600))
		done
		;;
	*) exec "$@" ;;
esac
