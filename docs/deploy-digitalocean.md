# Run FreshCraft on a $6 DigitalOcean droplet

About 30–45 minutes, once. You need:
- a DigitalOcean account;
- a domain name you can add DNS records to (FreshCraft will live at `myfreshcraft.com`);
- your Backblaze B2 bucket and key, for backups.

Commands marked **Mac** run in Terminal on your computer. Commands marked **Server** run after you've logged in with `ssh`.

## 1. Make an SSH key for FreshCraft (Mac)

```sh
ssh-keygen -t ed25519 -C "freshcraft" -f ~/.ssh/freshcraft_ed25519
cat ~/.ssh/freshcraft_ed25519.pub
```

Copy the whole line that prints.
`-f` gives the key its own name, so it won't overwrite any key you already have. Set a passphrase when asked, or press Enter to skip it.

## 2. Create the droplet (DigitalOcean website)

**Create → Droplets**, then choose:
- **Region:** the one nearest you.
- **Image:** Ubuntu **24.04 (LTS) x64**.
- **Size:** Basic, Regular, **$6/mo (1 GB / 1 CPU / 25 GB SSD)**.
- **Authentication:** **SSH Key**. Click *New SSH Key* and paste the line from step 1.
- **Hostname:** `freshcraft`.
- Leave the paid Backups add-on off. FreshCraft backs itself up, encrypted, to Backblaze.

Create it and copy its **IP address**. Then add a shortcut on your Mac, so `ssh freshcraft` uses the right key and address:

```sh
cat >> ~/.ssh/config <<'CONF'

Host freshcraft
  HostName 203.0.113.10   # ← your droplet's IP address
  User root
  IdentityFile ~/.ssh/freshcraft_ed25519
  IdentitiesOnly yes
CONF
```

Every command below uses `freshcraft` instead of `root@YOUR_IP`.

## 3. Point your domain at it (where you manage DNS)

Add **A records** for `@` (the bare domain) and `www`, pointing to the droplet's IP. It usually works within a few minutes. To check, run this on your Mac; it should print the IP:

```sh
dig +short myfreshcraft.com
```

## 4. Prepare the server (Mac)

```sh
cd ~/Desktop/FreshCraft
scp scripts/setup-droplet.sh freshcraft:
ssh freshcraft 'bash setup-droplet.sh'
```

This turns on automatic security updates, adds swap (extra memory for the small server), installs Docker, and sets up the firewall (only 22/80/443 open). It also turns off password logins, so only your SSH key works.

## 5. Copy FreshCraft over (Mac)

```sh
scripts/deploy.sh freshcraft
```

It never copies your `.env`, your FreshBooks CSVs or your local database.

## 6. Create the server's settings (Server)

```sh
ssh freshcraft
cd /opt/freshcraft
scripts/make-server-env.sh myfreshcraft.com
```

**Save the backup passphrase it prints in your password manager.** Without it, your backups can't be read. Then fill in the blanks:

```sh
nano .env
```

- `RCLONE_CONFIG_B2_ACCOUNT` / `RCLONE_CONFIG_B2_KEY` / `BACKUP_REMOTE`: your Backblaze key ID, key, and `b2:freshcraft/freshcraft` (bucket `freshcraft`)
- `ETSY_API_KEY` / `ETSY_SHARED_SECRET`: the same values as in your Mac's `.env`

Save with Ctrl+O, Enter, Ctrl+X.

## 7. Start it (Server)

```sh
docker compose up -d --build
```

The first build takes 5–10 minutes on the small droplet. When it's done:

```sh
docker compose ps              # all four should be "running" (mongo "healthy")
docker compose logs caddy | tail   # look for "certificate obtained successfully"
```

## 8. Bring your books over (Mac, then Server)

Do this **before** signing in on the server. It brings your account, 3 years of data, categories and recurring expenses.

On your **Mac** (the local database must be running: `npm run dev:db`):

```sh
npm run export-data
scp freshcraft-export.tgz freshcraft:/opt/freshcraft/
rm freshcraft-export.tgz
```

Then on the **Server**:

```sh
cd /opt/freshcraft && scripts/import-data.sh freshcraft-export.tgz && rm freshcraft-export.tgz
```

## 9. Finish in the browser

1. Open `https://myfreshcraft.com` and sign in with your usual email and password.
2. **Settings → Security → turn on two-step verification.** Save the recovery codes.
3. **Etsy:** on <https://www.etsy.com/developers/your-apps>, add the callback URL `https://myfreshcraft.com/integrations/etsy/callback`. Then go to Integrations → Connect with Etsy.
4. **Shopify:** Integrations → Connect Shopify, the same way you did locally.

The sync starts on **Dec 1** and fills in December by itself.

5. On your phone, open the site and choose **Add to Home Screen**.

## 10. Check the first backup (Server)

```sh
docker compose logs backup | tail
```

You should see `encrypted: yes` and `done`. **Settings → Backups** shows the time too.

## Later

- **Update FreshCraft** after changes on your Mac: `scripts/deploy.sh freshcraft` (it rebuilds and restarts).
- **Restore a backup:** see "Restore" in the README.
- **If it ever feels slow:** resize the droplet to 2 GB in DigitalOcean (Resize → CPU and RAM only). No reinstall is needed.
