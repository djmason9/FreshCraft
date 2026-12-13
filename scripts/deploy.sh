#!/usr/bin/env bash
# Copy FreshCraft to your server and (re)start it. Run from your Mac, in the FreshCraft folder:
#
#   scripts/deploy.sh root@203.0.113.10          # first time: copies files only
#   scripts/deploy.sh root@203.0.113.10          # later: copies changes, rebuilds, restarts
#
# Never copies your private files: .env, data/ (your FreshBooks exports), the local
# database, node_modules or build output. The server keeps its own .env.
set -euo pipefail
TARGET="${1:?usage: scripts/deploy.sh user@server [remote-dir]}"
DIR="${2:-/opt/freshcraft}"
cd "$(dirname "$0")/.."

echo "==> Copying FreshCraft to $TARGET:$DIR"
rsync -az --delete --human-readable \
	--include='.env.example' \
	--exclude='.git/' --exclude='node_modules/' --exclude='build/' --exclude='.svelte-kit/' \
	--exclude='.dev-db*' --exclude='/data/' --exclude='.env' --exclude='.env.*' \
	--exclude='docs/reference-screenshots/' --exclude='test-results/' --exclude='.DS_Store' \
	./ "$TARGET:$DIR/"

if ssh "$TARGET" "test -f $DIR/.env"; then
	echo "==> Rebuilding and restarting (the first build takes a few minutes on a small server)"
	ssh "$TARGET" "cd $DIR && docker compose up -d --build --remove-orphans && docker image prune -f >/dev/null && docker compose ps"
else
	cat <<EOF

Files copied. One-time setup on the server:
  ssh $TARGET
  cd $DIR && scripts/make-server-env.sh myfreshcraft.com
  nano .env          # add your Backblaze B2 key (and Etsy keys)
  docker compose up -d --build
EOF
fi
