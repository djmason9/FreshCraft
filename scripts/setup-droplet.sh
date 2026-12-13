#!/usr/bin/env bash
# One-time setup for a fresh Ubuntu 24.04 server (e.g. a $6 DigitalOcean droplet, 1 GB RAM).
# Run as root ON THE SERVER:
#
#   curl -fsSL … | bash      or      scp scripts/setup-droplet.sh root@SERVER: && ssh root@SERVER bash setup-droplet.sh
#
# What it does (safe to run again):
#   1. Installs security updates now, and turns on automatic security updates
#   2. Adds a 2 GB swap file (a safety net for a 1 GB server)
#   3. Installs Docker from Docker's official repository
#   4. Firewall: only SSH (22), HTTP (80) and HTTPS (443) are reachable
#   5. SSH: turns off password logins IF an SSH key is installed; adds fail2ban
#   6. Creates /opt/freshcraft for the app
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Run this as root (or with sudo)." >&2; exit 1; }
. /etc/os-release
[ "${ID:-}" = ubuntu ] || echo "Warning: written for Ubuntu; you have ${PRETTY_NAME:-unknown}."
export DEBIAN_FRONTEND=noninteractive
step() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }

step "Updating the system"
apt-get update -q
apt-get -y -q -o Dpkg::Options::=--force-confold upgrade
apt-get install -y -q ca-certificates curl gnupg ufw fail2ban unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF

step "Swap file (2 GB)"
if ! swapon --show | grep -q /swapfile; then
	fallocate -l 2G /swapfile
	chmod 600 /swapfile
	mkswap /swapfile >/dev/null
	swapon /swapfile
	grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
# Use swap only when memory is really short.
echo 'vm.swappiness=10' > /etc/sysctl.d/99-freshcraft.conf
sysctl -q --system
free -h | sed -n '1,3p'

step "Docker"
if ! command -v docker >/dev/null; then
	install -m 0755 -d /etc/apt/keyrings
	curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
	chmod a+r /etc/apt/keyrings/docker.asc
	echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
		> /etc/apt/sources.list.d/docker.list
	apt-get update -q
	apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
# Keep container logs from filling the disk.
mkdir -p /etc/docker
[ -f /etc/docker/daemon.json ] || echo '{ "log-driver": "local", "log-opts": { "max-size": "10m", "max-file": "3" } }' > /etc/docker/daemon.json
systemctl enable --now docker >/dev/null
systemctl restart docker
docker --version

step "Firewall: allow only SSH, HTTP, HTTPS"
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw allow 443/udp >/dev/null
ufw --force enable >/dev/null
ufw status | sed -n '1,12p'

step "SSH hardening"
systemctl enable --now fail2ban >/dev/null # bans addresses that keep guessing SSH passwords
if [ -s /root/.ssh/authorized_keys ]; then
	cat > /etc/ssh/sshd_config.d/99-freshcraft.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
	systemctl reload ssh 2>/dev/null || systemctl reload sshd
	echo "Password logins are now OFF; only your SSH key works."
else
	echo "No SSH key found for root, so password logins were left ON. Add a key, then run this again."
fi

step "App folder"
mkdir -p /opt/freshcraft
chmod 700 /opt/freshcraft

cat <<'EOF'

Server is ready. Next, from your Mac:
  scripts/deploy.sh freshcraft          # copies FreshCraft to /opt/freshcraft
Then on the server, once:
  cd /opt/freshcraft && scripts/make-server-env.sh myfreshcraft.com
  nano .env      # add your Backblaze B2 key (and Etsy keys)
  docker compose up -d --build
EOF
