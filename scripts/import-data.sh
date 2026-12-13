#!/usr/bin/env bash
# Load a FreshCraft export (made with `npm run export-data` on your computer) into the server.
# Run ON THE SERVER, in /opt/freshcraft, after `docker compose up -d` and BEFORE you sign up:
#
#   scripts/import-data.sh freshcraft-export.tgz
#
# It refuses to run if the server already has accounts (so it can't wipe real data by accident);
# pass --force to replace them anyway.
set -euo pipefail
FILE="${1:?usage: scripts/import-data.sh freshcraft-export.tgz [--force]}"
FORCE="${2:-}"
cd "$(dirname "$0")/.."
[ -f "$FILE" ] || { echo "No such file: $FILE" >&2; exit 1; }

mongo() { docker compose exec -T mongo "$@"; }
URI='mongodb://freshcraft_admin:'"$(grep '^MONGO_ADMIN_PASSWORD=' .env | cut -d= -f2-)"'@127.0.0.1:27017/freshcraft?authSource=admin&directConnection=true'

users=$(mongo mongosh "$URI" --quiet --eval 'db.users.countDocuments()' | tail -1)
if [ "$users" != "0" ] && [ "$FORCE" != "--force" ]; then
	echo "This server already has $users account(s). Refusing to overwrite. Use --force to replace everything." >&2
	exit 1
fi

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"; docker compose exec -T mongo rm -rf /tmp/fc-import >/dev/null 2>&1 || true' EXIT
tar -xzf "$FILE" -C "$TMP"
docker compose exec -T mongo mkdir -p /tmp/fc-import
for f in "$TMP"/*.json; do
	name=$(basename "$f" .json)
	docker compose cp "$f" "mongo:/tmp/fc-import/$name.json" >/dev/null
	# The password goes via a config file inside the container, not the command line.
	mongo bash -c "umask 077; printf 'uri: \"%s\"\n' '$URI' > /tmp/fc-import/.cfg; mongoimport --config=/tmp/fc-import/.cfg --collection='$name' --drop --mode=insert --file='/tmp/fc-import/$name.json' --quiet && echo \"  $name: \$(wc -l < /tmp/fc-import/$name.json)\""
done
echo "Restarting the app so it rebuilds its indexes…"
docker compose restart app >/dev/null
echo "Done. Sign in with your existing email and password, then turn on 2FA (Settings → Security)."
echo "Delete the export file now: rm $FILE"
