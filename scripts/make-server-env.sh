#!/usr/bin/env bash
# Create a production .env with strong random secrets.
#
#   scripts/make-server-env.sh myfreshcraft.com
#
# Run it ON THE SERVER, in the FreshCraft folder. It refuses to overwrite an existing .env.
# Afterwards add your Backblaze B2 key (and Etsy keys if you use Etsy), then `docker compose up -d`.
set -euo pipefail
DOMAIN="${1:?usage: scripts/make-server-env.sh <your domain, e.g. books.example.com>}"
[ -e .env ] && { echo ".env already exists; not overwriting it." >&2; exit 1; }

hex() { openssl rand -hex "$1"; }
words() { # a long, typeable passphrase: 8 random groups of 5 letters/digits
	# (subshell without pipefail: `head` closing the pipe early is expected here)
	(set +o pipefail; LC_ALL=C tr -dc 'a-z0-9' </dev/urandom | head -c 40 | sed -E 's/(.{5})/\1-/g; s/-$//')
}
PASSPHRASE=$(words)

umask 077
cat > .env <<EOF
# ── FreshCraft (generated $(date -u +%F)) ─────────────────────────────
DOMAIN=$DOMAIN
ENCRYPTION_KEY=$(openssl rand -base64 48 | tr -d '\n')
# Only the first account can sign up; add people from Settings → People.
ALLOW_SIGNUP=false

# ── MongoDB accounts (created automatically on first start) ─────────
MONGO_ADMIN_PASSWORD=$(hex 32)
MONGO_APP_PASSWORD=$(hex 32)
MONGO_BACKUP_PASSWORD=$(hex 32)

# ── Etsy (optional) ──────────────────────────────────────────────────
# Callback URL for your Etsy app: https://$DOMAIN/integrations/etsy/callback
ETSY_API_KEY=
ETSY_SHARED_SECRET=

# ── Encrypted backups to Backblaze B2 ────────────────────────────────
# Private bucket + an application key limited to that bucket.
RCLONE_CONFIG_B2_TYPE=b2
RCLONE_CONFIG_B2_ACCOUNT=
RCLONE_CONFIG_B2_KEY=
RCLONE_CONFIG_B2_HARD_DELETE=true
BACKUP_REMOTE=b2:freshcraft/freshcraft
# Backups are encrypted with this before upload. KEEP A COPY OFF THIS SERVER
# (password manager): without it, the backups can never be read.
BACKUP_ENCRYPTION_PASSPHRASE=$PASSPHRASE
BACKUP_INTERVAL_HOURS=168
BACKUP_KEEP_DAYS=30
BACKUP_KEEP_MONTHLY_DAYS=400
# Optional alert when backups stop, e.g. https://hc-ping.com/<uuid>
BACKUP_HEALTHCHECK_URL=
EOF
chmod 600 .env
echo "Wrote .env (readable only by you)."
echo
echo "  Backup passphrase:  $PASSPHRASE"
echo
echo "Save that passphrase in your password manager NOW. Then fill in the B2 lines in .env."
