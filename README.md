<p align="center"><img src="static/logo-mark.svg" width="96" height="96" alt="FreshCraft logo"></p>

# FreshCraft

Self-hosted bookkeeping for small businesses and makers. Track expenses (with receipts and recurring bills) and income, see profit & loss, and get plenty of charts. Optionally pull sales and fees from Etsy and Shopify. It runs on your own server and backs itself up to Backblaze B2 (or any rclone remote).

**A free, self-hosted alternative to FreshBooks, with only the parts a small shop actually uses.** If you mostly use FreshBooks to log expenses, record sales and check your profit & loss, FreshCraft does that with the same familiar layout. It leaves out what you're paying for but not using: invoicing and client billing, time tracking, projects, estimates, proposals, payroll, team seats and the monthly subscription. Your books live on your server, not someone else's, and you can bring your FreshBooks history with you (see [Importing from FreshBooks](#importing-from-freshbooks)).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/dashboard-dark.png">
    <img src="docs/screenshots/dashboard-light.png" alt="FreshCraft dashboard: income, expenses and profit tiles, a monthly income-vs-expenses chart with net profit, and year-to-date comparisons" width="900">
  </picture>
  <br><sub>Light and dark themes. GitHub shows the one that matches yours.</sub>
</p>

- **Mobile first.** Install it as an app from the browser (PWA). Snap a receipt with the phone camera.
- **Multiple businesses** per account, with every record scoped to its business.
- **Reports:**
  - Profit & Loss: year, quarter, this year vs last year, % of income, and a monthly grid;
  - Expense Report;
  - CSV export and print-to-PDF.
- **Dashboard:** this month, year-to-date and last year. It shows monthly revenue vs expenses, cumulative profit, year-over-year comparison, expenses by category and merchant, a spending calendar and revenue by channel. Every chart has a table view.
- **Imports FreshBooks CSV exports** (expenses and payments) with duplicate protection, so you can bring your history with you.
- **Etsy and Shopify sync.** Orders, fees, ads, shipping labels and refunds roll up into one entry per day per type.
- **Backups:** a consistent `mongodump --oplog` snapshot every few hours, with daily and monthly retention and an optional health-check ping. Restoring takes one command.

FreshCraft is an independent project. It is not affiliated with FreshBooks, Etsy or Shopify.

## Quick start (Docker)

**Step-by-step for a $6/month DigitalOcean droplet:** [docs/deploy-digitalocean.md](docs/deploy-digitalocean.md).

You need a Linux server with Docker + Compose, and a domain name whose DNS points at the server, with ports 80 and 443 open.

```sh
git clone <this repo> freshcraft && cd freshcraft
scripts/make-server-env.sh myfreshcraft.com   # writes .env with strong random secrets
# Save the backup passphrase it prints in your password manager, then add your B2 key to .env
docker compose up -d --build
```

Open `https://myfreshcraft.com` and create your account. Only the first account can sign up; after that, add people from **Settings → People**. Next, go to **Settings → Security** and turn on **two-step verification**.

### Services

| Service | What it does |
|---|---|
| `caddy` | The only thing exposed to the internet (ports 80/443). It gets and renews a free HTTPS certificate automatically. |
| `app` | The SvelteKit web app (Node 24), running as a non-root user on a read-only filesystem. It also runs recurring expenses hourly and Etsy/Shopify sync nightly. |
| `mongo` | MongoDB 8 with authentication on. It's reachable only inside the compose network, with a username and password. Receipts are stored inside it (GridFS), so one backup has everything. |
| `backup` | `mongodump`, then encryption, then Backblaze B2, every `BACKUP_INTERVAL_HOURS`. |

## Security

FreshCraft holds your financial records, so it's locked down by default:

- **Sign-in**
  - Passwords are hashed with Argon2id (64 MiB) and must be at least 12 characters.
  - Optional **two-step verification** (TOTP authenticator apps) comes with 10 one-time recovery codes. Codes can't be reused.
  - Wrong passwords are throttled per account and per address, with lockouts from 15 minutes up to 24 hours, and are logged.
  - An unknown email takes as long to reject as a wrong password, so attackers can't probe which accounts exist.
- **Sessions**
  - Random 256-bit tokens, stored hashed. The cookie is HTTP-only, `__Host-` prefixed, `Secure` and `SameSite=Lax`.
  - Sessions expire after 14 days idle and 60 days at most.
  - Changing your password or turning on 2FA signs out your other devices. **Settings → Security** lists every signed-in device and can sign them all out.
- **Browser**
  - A strict Content Security Policy: only FreshCraft's own scripts, each with a per-request nonce.
  - HSTS, no framing, `no-store` on every private page, and same-origin checks on every form.
- **Data**
  - Every query is scoped to its business.
  - Etsy/Shopify tokens and 2FA secrets are encrypted at rest (AES-256-GCM).
  - Receipt uploads are checked by their actual content, not the file name, and served sandboxed.
- **Database:** MongoDB runs with keyfile auth and three accounts:
  - the app's, which can only read and write FreshCraft's data;
  - a backup account;
  - an admin account used only for restores.
- **Backups:** encrypted on your server before upload, so Backblaze only stores ciphertext.
- **Start-up checks:** the app refuses to start in production with a weak `ENCRYPTION_KEY`, a non-HTTPS address, or a database without a password.

Keep the server itself patched (`unattended-upgrades` on Ubuntu/Debian), allow SSH by key only, and keep `.env` private. It holds every secret, and `make-server-env.sh` writes it readable only by you.

### Connecting to the database

MongoDB has no port open to the internet, and it should stay that way. There are two ways in.

**From your computer (Compass, mongosh):** run

```sh
scripts/db-tunnel.sh root@<server-ip>            # app account: FreshCraft's data only
scripts/db-tunnel.sh root@<server-ip> --admin    # admin account: everything
```

This opens an SSH tunnel from `127.0.0.1:27018` on your computer to the database and copies a ready-made connection string to your clipboard. Paste it into Compass → **New connection**. The password is never shown. Leave the script running while you work and press Ctrl-C to close it. The string has `directConnection=true` because the replica set's internal name, `mongo:27017`, only exists inside Docker.

**On the server:** `docker compose exec mongo mongosh -u freshcraft_admin -p --authenticationDatabase admin freshcraft` (it prompts for `MONGO_ADMIN_PASSWORD` from the server's `.env`).

In development, `npm run dev:db` writes the connection strings (`MONGO_URL`, `MONGO_ADMIN_URL`) to `.env`.

## Backups to Backblaze B2

1. In the B2 console, create a **private bucket**. Then create an **application key restricted to that bucket** with read and write access.
2. In `.env`:
   ```
   RCLONE_CONFIG_B2_ACCOUNT=<keyID>
   RCLONE_CONFIG_B2_KEY=<applicationKey>
   BACKUP_REMOTE=b2:<bucket>/freshcraft
   BACKUP_ENCRYPTION_PASSPHRASE=<made by make-server-env.sh>
   ```
3. Run `docker compose up -d`, then `docker compose logs backup` should show `encrypted: yes` and end with `done`. **Settings → Backups** in the app shows the last successful backup.

**The passphrase is the only key to your backups.** If you lose it, they can't be decrypted. Keep it in a password manager, not only on the server. Backups refuse to run without it unless you set `BACKUP_ALLOW_UNENCRYPTED=true`.

Each run makes a consistent `mongodump --oplog` snapshot and checks it with `mongorestore --dryRun`. It then encrypts it (rclone crypt: file names and contents) and uploads it to `daily/YYYY/MM/DD/`. The first run of each month is also kept under `monthly/`. Daily copies older than `BACKUP_KEEP_DAYS` (default 30) and monthly copies older than `BACKUP_KEEP_MONTHLY_DAYS` (default 400) are pruned.

Optional: set `BACKUP_HEALTHCHECK_URL` (for example a [healthchecks.io](https://healthchecks.io) check). Successes ping it and failures ping `/fail`, so you hear about it when backups stop. Any rclone remote works in place of B2.

### Restore

```sh
docker compose run --rm backup restore.sh list        # see what's there
docker compose stop app
docker compose run --rm backup restore.sh latest      # or a path from the list
docker compose start app
```

The restore **replaces** FreshCraft's data, and it asks you to type `RESTORE` first. MongoDB's own accounts aren't touched, so the passwords in the current `.env` keep working. To move to a new server, run `make-server-env.sh` there, copy over `BACKUP_ENCRYPTION_PASSPHRASE` and the B2 settings, start it, then restore `latest`.

**Test your restore now and then.** A backup you've never restored is a hope, not a backup.

## Importing from FreshBooks

In FreshBooks, export:
- **Expenses:** Reports → Expense Report, or Expenses → Export to CSV, one file per year.
- **Income:** Reports → Payments Collected → Export CSV.

In FreshCraft, use **Import**: upload a file, check the preview, then commit. Categories and subcategories are created to match. Re-importing the same file is safe, because rows already imported are skipped. Recurring schedules aren't part of FreshBooks' exports. Recreate them under Expenses → Recurring, or open an expense and choose "Make recurring".

For a fresh server you can also seed from the command line:

```sh
npm run seed -- --business "My Shop" --email you@example.com --name "Your Name" --dir data/import
```

`data/` is git-ignored. Keep your real financial exports there and never commit them.

## Etsy

1. Create an app at <https://www.etsy.com/developers/your-apps>. Set the callback URL to `https://<your DOMAIN>/integrations/etsy/callback`.
2. Put the app's **keystring** and **shared secret** into `ETSY_API_KEY` and `ETSY_SHARED_SECRET`, then restart.
3. In FreshCraft, go to **Integrations → Connect Etsy**. Pick a "start syncing from" date and approve access (read-only: `transactions_r shops_r`).

What gets synced:
- receipts become **Sales** (item subtotal + shipping charged; sales tax is excluded because Etsy remits it);
- the payment-account ledger becomes **Etsy Fees**, **Etsy Marketing** (Ads/Offsite Ads), **Etsy Shipping Labels** and **refunds**.

Categories are editable per connection. Payouts are ignored, since they're transfers, not income.

## Shopify

1. In the Shopify **Dev Dashboard**, create an app for your store with Admin API scopes `read_orders`, `read_all_orders` (history older than 60 days) and `read_shopify_payments_payouts`. Install it on the store.
2. In FreshCraft, go to **Integrations → Connect Shopify**. Enter `yourstore.myshopify.com` and the app's **Client ID / Client secret**. FreshCraft exchanges them for short-lived tokens itself. If you already have a custom-app Admin API token (`shpat_…`), paste that instead.

What gets synced: orders become **Sales** (subtotal + shipping), refunds become negative sales, and Shopify Payments fees become **Professional Services › Shopify Fees**. Shopify's own subscription bill isn't available through the API, so keep it as a recurring expense.

### Avoiding double counting

If you used to enter Etsy or Shopify fees by hand, choose a "start syncing from" date after your last manual entry. The default is suggested for you. The Integrations page warns when manual entries overlap synced dates and can archive them. Synced entries are read-only: change things at the source and press **Sync now**. Each sync also re-fetches the last 14 days to catch late refunds.

## Configuration

`scripts/make-server-env.sh` fills in all of these; `.env.example` documents them.

| Variable | Notes |
|---|---|
| `DOMAIN` | Your domain. Caddy gets its certificate, and the app uses `https://DOMAIN`. |
| `ENCRYPTION_KEY` | 32+ random characters. It encrypts integration tokens and 2FA secrets. Changing it disconnects integrations and turns off 2FA. |
| `MONGO_ADMIN_PASSWORD`, `MONGO_APP_PASSWORD`, `MONGO_BACKUP_PASSWORD` | The database accounts, created on first start. |
| `ALLOW_SIGNUP` | `false` (default): only the first account can sign up. |
| `ETSY_API_KEY`, `ETSY_SHARED_SECRET` | Optional, see Etsy above. |
| `BACKUP_ENCRYPTION_PASSPHRASE` | Required for backups. Keep a copy off the server. |
| `BACKUP_*`, `RCLONE_CONFIG_*` | See Backups. |
| `CRON_ENABLED` | `true`: recurring expenses and the nightly sync. |

## Development

Requires Node 24+.

```sh
npm install
npm run dev:db        # local MongoDB (auth on) on 127.0.0.1:27017; first run writes credentials to .env
npm run dev           # http://localhost:5173
npm test              # unit + database tests (spins up its own MongoDB)
npm run check         # svelte-check / TypeScript
npm run build && npm start
```

Stack: SvelteKit 3 (Svelte 5, TypeScript), MongoDB 8 via the official driver, ECharts, zod, argon2. Server code lives in `src/lib/server/`: `repos/` for data access, `reports/` for P&L and dashboard aggregations, `integrations/` for Etsy/Shopify, and `import/` for CSV. All money is stored as integer cents, and all dates as `YYYY-MM-DD`.

If you add the FreshBooks Profit & Loss CSV export as `data/import/profit_loss.csv`, the test suite checks every line of your FreshCraft P&L against it.

## License

Dual-licensed under either of [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), at your option.
