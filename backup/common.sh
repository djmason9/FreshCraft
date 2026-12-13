# Shared by backup.sh and restore.sh.

# REMOTE = where archives go. With BACKUP_ENCRYPTION_PASSPHRASE set (required unless
# BACKUP_ALLOW_UNENCRYPTED=true), it's an rclone "crypt" layer over BACKUP_REMOTE: file
# contents and names are encrypted on this server (XSalsa20-Poly1305) before upload, so
# Backblaze only ever stores ciphertext. Lose the passphrase and the backups are unreadable.
setup_remote() {
	if [ -n "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]; then
		if [ ${#BACKUP_ENCRYPTION_PASSPHRASE} -lt 20 ]; then
			echo "BACKUP_ENCRYPTION_PASSPHRASE must be at least 20 characters" >&2
			exit 1
		fi
		export RCLONE_CONFIG_FCCRYPT_TYPE=crypt
		export RCLONE_CONFIG_FCCRYPT_REMOTE="$BACKUP_REMOTE"
		export RCLONE_CONFIG_FCCRYPT_FILENAME_ENCRYPTION=standard
		export RCLONE_CONFIG_FCCRYPT_DIRECTORY_NAME_ENCRYPTION=true
		RCLONE_CONFIG_FCCRYPT_PASSWORD="$(rclone obscure "$BACKUP_ENCRYPTION_PASSPHRASE")"
		RCLONE_CONFIG_FCCRYPT_PASSWORD2="$(rclone obscure "freshcraft-salt:$BACKUP_ENCRYPTION_PASSPHRASE")"
		export RCLONE_CONFIG_FCCRYPT_PASSWORD RCLONE_CONFIG_FCCRYPT_PASSWORD2
		REMOTE="fccrypt:"
	elif [ "${BACKUP_ALLOW_UNENCRYPTED:-}" = "true" ]; then
		REMOTE="$BACKUP_REMOTE"
	else
		echo "Refusing to back up without encryption: set BACKUP_ENCRYPTION_PASSPHRASE in .env (or BACKUP_ALLOW_UNENCRYPTED=true)." >&2
		exit 1
	fi
}

# rpath daily/2026 → full rclone path under REMOTE
rpath() {
	case "$REMOTE" in
		*:) echo "$REMOTE$1" ;;
		*) echo "${REMOTE%/}/$1" ;;
	esac
}

# Writes a private config file holding the MongoDB URI, so the password never appears
# on a command line (visible in `ps`). Prints its path.
tool_config() {
	local f="$STAGING/.mongo-tools-$$.yaml"
	mkdir -p "$STAGING"
	(umask 077 && printf 'uri: "%s"\n' "$1" > "$f")
	echo "$f"
}

# The URI without a database path (whole-server dump/restore), keeping the options.
server_uri() { echo "$1" | sed -E 's#^(mongodb(\+srv)?://[^/?]+)/[^?]*#\1/#'; }
