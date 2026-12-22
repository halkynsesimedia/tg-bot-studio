## Prepare Linux and build a release

Use a Linux host with systemd, Git, OpenSSL and Bun. The repository Dockerfile pins Bun `1.5.0`. Match the Dockerfile for the release you deploy. Make `bun` available at `/usr/local/bin/bun`, or change the commands and unit below to match your installation. Give the service user access to a compatible Node.js runtime for package CLI commands. [Bun installation](https://bun.sh/docs/installation)

```bash
/usr/local/bin/bun --version
node --version
sudo useradd --system --create-home --home-dir /var/lib/tg-bot-studio \
  --shell /usr/sbin/nologin tgstudio
sudo install -d -o tgstudio -g tgstudio /opt/tg-bot-studio /var/lib/tg-bot-studio/data
sudo install -d -m 0700 -o tgstudio -g tgstudio /var/lib/tg-bot-studio/keys /var/lib/tg-bot-studio/backups
sudo -u tgstudio -H git clone https://github.com/sametcn99/tg-bot-studio.git /opt/tg-bot-studio
cd /opt/tg-bot-studio
sudo -u tgstudio -H git switch --detach v1.0.14
sudo -u tgstudio -H /usr/local/bin/bun install --frozen-lockfile
sudo -u tgstudio -H /usr/local/bin/bun run build
```

Replace `v1.0.14` with your chosen release. The build compiles the dashboard, Mini App shell and API into `dist/`. Keep the installed dependencies because `bun run start` needs the Prisma CLI.

## Set the runtime environment

Create `/etc/tg-bot-studio.env` as a root-owned file with permissions `0600`. Use `sudoedit /etc/tg-bot-studio.env` to fill it in. Generate two independent values with `openssl rand -hex 32`. The data paths below are outside the checkout, so they survive source upgrades. Ensure the service user owns that directory and can write to it.

```dotenv
NODE_ENV=production
PORT=3000
ADMIN_MASTER_KEY=replace_with_first_random_value
JWT_SECRET=replace_with_second_random_value
APP_URL=https://studio.example.com
CORS_ORIGINS=
LISTEN_HOST=127.0.0.1
STUDIO_KEYS_DIR=/var/lib/tg-bot-studio/keys
STUDIO_BACKUP_DIR=/var/lib/tg-bot-studio/backups
TRUST_PROXY=1
DATA_DIR=/var/lib/tg-bot-studio/data
DB_PATH=/var/lib/tg-bot-studio/data/studio.sqlite
```

## Install the service

Save this as `/etc/systemd/system/tg-bot-studio.service`.

```ini
[Unit]
Description=Telegram Bot Studio
Wants=network-online.target
After=network-online.target

[Service]
Type=simple
User=tgstudio
Group=tgstudio
UMask=0077
WorkingDirectory=/opt/tg-bot-studio
Environment=PATH=/usr/local/bin:/usr/bin:/bin
EnvironmentFile=/etc/tg-bot-studio.env
ExecStart=/usr/local/bin/bun run start
Restart=on-failure
RestartSec=5
TimeoutStopSec=45

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now tg-bot-studio
sudo systemctl status tg-bot-studio --no-pager
sudo journalctl -u tg-bot-studio -n 100 --no-pager
curl -fsS http://127.0.0.1:3000/api/health
```

The application listens on all interfaces. Block external access to port `3000` with your host firewall and route HTTPS through [Caddy or Nginx](#guide/deploy/proxy). After changing `/etc/tg-bot-studio.env`, restart the service. After changing the unit itself, run `systemctl daemon-reload` before restarting.

For an upgrade, stop the service before rebuilding in place and preserve the database, keys and archive directories in separate protected recovery locations. Check out the next tag, install the locked dependencies and rebuild. Then start the service and watch the migration and boot logs. Keep environment files and backups outside the source tree. [Updates and rollback](#guide/deploy/updates) · [systemd service reference](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html)
