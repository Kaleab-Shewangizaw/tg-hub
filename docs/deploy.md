# Deploying Tally

Tally runs as **one long-running Node server** with its SQLite database and
uploaded images on a **persistent disk**. It also runs background work
(reminders, Telegram polling, daily cleanup) inside that process. So:

- ✅ Any Linux server (VM/VPS) with Docker.
- ❌ Serverless hosts (Vercel, Netlify, Cloudflare Workers): every instance
  would get its own throwaway database and the background work would stop.
- ❌ Hosts without a persistent disk (e.g. Render's free tier): the database
  is wiped on every restart.
- Run **one** instance. Scaling out needs the data layer (`repo.ts`) moved to Postgres first.

The setup in [`deploy/`](../deploy) is Docker Compose with:

| Service | What it does |
|---|---|
| `app` | The Next.js standalone server, data in the `data` volume (`/data`). |
| `caddy` | HTTPS on ports 80/443 with automatic Let's Encrypt certificates. |
| `litestream` (optional) | Streams the database to S3-compatible storage continuously. |

## Free servers that work

Both are ordinary VMs that stay free within their limits. Free-tier terms
change; check the provider's page before you sign up.

- **Oracle Cloud Always Free:** an Ampere (ARM) VM, up to 2 OCPUs and 12 GB
  RAM as of mid-2026, plus block storage. The best free option, but sign-up
  needs a card for verification and free ARM capacity is sometimes
  unavailable in a region (try again later or another availability domain).
- **Google Cloud free tier:** one `e2-micro` VM (2 shared vCPUs, 1 GB RAM) in
  `us-west1`, `us-central1` or `us-east1`, with 30 GB standard disk. 1 GB is
  enough to run Tally, but you need swap to build it (step 3).

Use **Ubuntu 24.04** for the steps below.

## 1. Create the server and open ports 80 and 443

**Oracle:** Create instance → Image: Ubuntu 24.04 → Shape: `VM.Standard.A1.Flex`
(e.g. 2 OCPU / 12 GB) → add your SSH key. Then:

- Networking → your VCN → Security List → add ingress rules for TCP **80** and
  **443** from `0.0.0.0/0`.
- Oracle's Ubuntu image also blocks them in iptables. On the server:

  ```sh
  sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
  sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
  sudo netfilter-persistent save
  ```

**Google Cloud:** Compute Engine → Create instance → Region `us-central1` (or
`us-west1`/`us-east1`) → Machine type `e2-micro` → Boot disk Ubuntu 24.04,
**Standard persistent disk**, 30 GB → tick **Allow HTTP** and **Allow HTTPS
traffic**.

Note the server's **public IP**.

## 2. Install Docker

```sh
ssh ubuntu@<server-ip>
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && newgrp docker
```

## 3. (1 GB servers only) Add swap

Building the app needs more than 1 GB of memory:

```sh
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 4. Get the code and configure it

```sh
git clone https://github.com/<you>/<repo>.git tally && cd tally/deploy
cp .env.example .env
nano .env
```

- **No domain yet?** Set `DOMAIN` to your IP with dashes plus `.sslip.io`,
  e.g. `DOMAIN=203-0-113-7.sslip.io`. sslip.io is a free DNS service that
  points that name at your IP, so Caddy can get a real certificate for it.
  When you buy a domain later, point an `A` record at the server, change
  `DOMAIN`, and run `docker compose up -d --build` again (the build bakes the
  address into pages built ahead of time).
- Generate secrets with `openssl rand -hex 32` for `TELEGRAM_WEBHOOK_SECRET`
  and `CRON_SECRET`.
- Put the bot token and API credentials **here** rather than in Admin → Bot.
  Values from the environment are never stored in the database or its backups.

## 5. Start it

```sh
docker compose up -d --build
docker compose logs -f app     # Ctrl+C to stop watching
```

Open `https://<DOMAIN>`. The first request can take a few seconds while
Caddy gets the certificate.

## 6. Make yourself admin

Sign up on the site, then on the server:

```sh
docker compose exec app node apps/web/scripts/grant-admin.mjs you@example.com
```

Admin rights only come from this command (or from another admin). There's no
email allow-list, because email addresses aren't verified.

## 7. Connect Telegram

In **Admin → Bot**, check the bot shows as connected. Two ways to get updates:

- **Webhook** (the default when `APP_URL` is https and `TELEGRAM_WEBHOOK_SECRET`
  is set): Telegram calls `https://<DOMAIN>/api/telegram/webhook`. Register it
  from Admin → Bot.
- **Polling:** switch delivery to polling in Admin → Bot. Nothing to register.

Reminders and the daily cleanup run inside the app; no cron job is needed.

## Backups

**Do this before real people use it.** If the disk is lost, so is everything.

1. Create a bucket on S3-compatible storage. Cloudflare R2's free tier
   (10 GB) is plenty: R2 → Create bucket → Manage API tokens → create a token
   with Object Read & Write for that bucket.
2. Fill the `LITESTREAM_*` values in `deploy/.env`.
3. `docker compose --profile backup up -d`

Litestream copies every change within seconds and keeps 7 days of history.

To restore on a fresh server (before starting the app):

```sh
docker compose --profile backup run --rm litestream restore -config /etc/litestream.yml /data/emberly.db
# The restore runs as root; hand the files back to the app's user.
docker compose run --rm --user root --entrypoint chown app -R node:node /data
docker compose up -d
```

Litestream covers the database only. Uploaded images (profile pictures, medal
coins) live in `/data/uploads`. Copy them now and then, for example:

```sh
docker compose cp app:/data/uploads ./uploads-backup
```

## Several sites on one server

The steps above give Tally its own Caddy, which takes ports 80 and 443. To
host other sites on the same server, run one shared Caddy for all of them
instead.

1. Create the shared network and Caddy once, in `/srv/proxy`:

   ```sh
   docker network create web
   mkdir -p /srv/proxy && cd /srv/proxy
   ```

   `/srv/proxy/docker-compose.yml`:

   ```yaml
   services:
     caddy:
       image: caddy:2
       restart: unless-stopped
       ports: ["80:80", "443:443", "443:443/udp"]
       volumes:
         - ./Caddyfile:/etc/caddy/Caddyfile:ro
         - caddy_data:/data
         - caddy_config:/config
       networks: [web]
   networks:
     web:
       external: true
   volumes:
     caddy_data:
     caddy_config:
   ```

   `/srv/proxy/Caddyfile`, one block per site:

   ```
   tally.example.com {
   	encode zstd gzip
   	reverse_proxy tally:3000
   }
   ```

2. In Tally's `deploy/.env`, add:

   ```sh
   COMPOSE_FILE=docker-compose.yml:shared-proxy.yml
   ```

   [`deploy/shared-proxy.yml`](../deploy/shared-proxy.yml) turns Tally's own
   Caddy off and puts the app on the `web` network as `tally`.

3. Start Tally (`docker compose up -d --build` in `deploy/`), then the proxy
   (`docker compose up -d` in `/srv/proxy`).

To add another site: point its DNS at the server, put its container on the
`web` network under a unique alias, add a block to the Caddyfile, and run
`docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile` in
`/srv/proxy`.

## Updating

```sh
cd tally && git pull && cd deploy
docker compose up -d --build
```

Database changes are applied automatically when the app starts.

## Security checklist

- `deploy/.env` holds your secrets: keep it on the server only (it's git-ignored).
- The app makes `/data` and the database owner-only, and sends HSTS and
  anti-framing headers. Sign-in, sign-up, history fetches and imports are rate limited.
- Keep the server patched: `sudo apt update && sudo apt upgrade` monthly,
  or enable `unattended-upgrades`.
- Only ports 22, 80 and 443 need to be open.
