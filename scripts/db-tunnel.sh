#!/usr/bin/env bash
# Open a private connection from your Mac to the production database, for
# MongoDB Compass or mongosh. Run from your Mac, in the FreshCraft folder:
#
#   scripts/db-tunnel.sh root@203.0.113.10            # app account: the FreshCraft data only
#   scripts/db-tunnel.sh root@203.0.113.10 --admin    # admin account: everything (be careful)
#
# How it works: MongoDB on the server has no port open to the internet. This opens an
# SSH tunnel (encrypted, using your SSH key) from 127.0.0.1:27018 on your Mac to the
# database container, and copies a ready-to-paste connection string to your clipboard.
# The password never appears on screen or in your shell history. Press Ctrl-C to close it.
set -euo pipefail
TARGET="${1:?usage: scripts/db-tunnel.sh user@server [--admin] [remote-dir]}"
ROLE=app
DIR=/opt/freshcraft
for a in "${@:2}"; do
	case "$a" in
		--admin) ROLE=admin ;;
		/*) DIR="$a" ;;
		*) echo "unknown option: $a" >&2; exit 2 ;;
	esac
done
LOCAL_PORT="${LOCAL_PORT:-27018}" # 27017 is left free for your local dev database

if lsof -nP -iTCP:"$LOCAL_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
	echo "Port $LOCAL_PORT on this Mac is already in use (another tunnel?). Close it, or run with LOCAL_PORT=27019." >&2
	exit 1
fi

# The container's address on the server's private Docker network (changes when it's recreated, so look it up each time).
IP=$(ssh "$TARGET" "cd $DIR && docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' \$(docker compose ps -q mongo)")
[[ "$IP" =~ ^[0-9.]+$ ]] || { echo "Couldn't find the mongo container on $TARGET (is FreshCraft running in $DIR?)" >&2; exit 1; }

if [[ $ROLE == admin ]]; then USER_NAME=freshcraft_admin; VAR=MONGO_ADMIN_PASSWORD; DB=admin
else USER_NAME=freshcraft_app; VAR=MONGO_APP_PASSWORD; DB=freshcraft; fi
PASS=$(ssh "$TARGET" "grep -E '^$VAR=' $DIR/.env | cut -d= -f2-")
[[ -n "$PASS" ]] || { echo "No $VAR in $DIR/.env on the server." >&2; exit 1; }
ENC=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$PASS")

# directConnection=true: talk to this one server through the tunnel instead of following the
# replica set's internal name ("mongo:27017"), which only exists inside Docker.
URI="mongodb://$USER_NAME:$ENC@127.0.0.1:$LOCAL_PORT/$DB?authSource=admin&directConnection=true"
if command -v pbcopy >/dev/null; then
	printf '%s' "$URI" | pbcopy
	echo "Connection string ($ROLE account) copied to your clipboard. Paste it into Compass → New connection."
else
	echo "Connection string: mongodb://$USER_NAME:<$VAR from the server's .env>@127.0.0.1:$LOCAL_PORT/$DB?authSource=admin&directConnection=true"
fi
unset PASS ENC URI
echo "Tunnel open: 127.0.0.1:$LOCAL_PORT on this Mac → database on $TARGET. Press Ctrl-C to close."
[[ $ROLE == admin ]] && echo "Admin account: you can change or delete anything. Prefer the default app account for browsing."
exec ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L "127.0.0.1:$LOCAL_PORT:$IP:27017" "$TARGET"
