#!/usr/bin/env bash
# Restore FreshCraft from a backup archive.
#
#   docker compose run --rm backup restore.sh list              # show available backups
#   docker compose run --rm backup restore.sh latest            # restore the newest one
#   docker compose run --rm backup restore.sh daily/2026/12/13/freshcraft-20261213T060000Z.archive.gz
#
# This REPLACES the current database (mongorestore --drop). Stop the app first:
#   docker compose stop app && docker compose run --rm backup restore.sh latest && docker compose start app
set -euo pipefail
: "${MONGO_ADMIN_URL:=${MONGO_URL:?}}"; : "${BACKUP_REMOTE:?}"
STAGING="${BACKUP_STAGING:-/staging}"
# shellcheck source=common.sh
. "$(dirname "$0")/common.sh"
setup_remote

case "${1:-}" in
	list)
		rclone lsf -R "$REMOTE" --files-only | sort
		exit 0
		;;
	latest)
		path=$(rclone lsf -R "$(rpath daily)" --files-only 2>/dev/null | sort | tail -1)
		if [ -z "$path" ]; then
			echo "No backups found. Check BACKUP_REMOTE, and that BACKUP_ENCRYPTION_PASSPHRASE is exactly the one the backups were made with." >&2
			exit 1
		fi
		path="daily/$path"
		;;
	"") echo "usage: restore.sh list | latest | <path>"; exit 1 ;;
	*) path="$1" ;;
esac

echo "Restoring $path"
# Non-interactive use: set CONFIRM=RESTORE.
ok="${CONFIRM:-}"
if [ -z "$ok" ] && [ -t 0 ]; then read -r -p "This replaces all current FreshCraft data. Type RESTORE to continue: " ok; fi
[ "$ok" = "RESTORE" ] || { echo "Aborted."; exit 1; }
mkdir -p "$STAGING"
rclone copyto "$(rpath "$path")" "$STAGING/restore.archive.gz"
# Restoring needs the admin account (MONGO_ADMIN_URL); the backup account can only read.
# Only the freshcraft database is restored: MongoDB users/passwords are left as they are, so
# the passwords in the current .env keep working. (mongorestore can't filter namespaces and
# replay the oplog together; the oplog only holds writes from the ~1 s the dump took.)
cfg=$(tool_config "$(server_uri "$MONGO_ADMIN_URL")")
trap 'rm -f "$cfg"' EXIT
mongorestore --config="$cfg" --archive="$STAGING/restore.archive.gz" --gzip --drop \
	--nsInclude='freshcraft.*' --quiet
rm -f "$STAGING/restore.archive.gz"
echo "Restore complete."
