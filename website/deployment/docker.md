## Choose a host and a release

Use a Linux VPS, home server or VM with Docker Engine, the Compose plugin, Git and enough free disk to build the image and keep SQLite backups. The shipped Compose service caps runtime memory at 1 GiB. Allow additional memory for image builds and your reverse proxy, and size storage for media, database growth and multiple backups.

- Install Docker Engine and the Compose plugin using the [Docker Ubuntu guide](https://docs.docker.com/engine/install/ubuntu/) or the guide for your host OS.
- Confirm `docker version` and `docker compose version` work for the deployment user. Docker group access grants host-level control.
- Reserve one deployment for each set of bot tokens. The checked-in stack uses fixed host names for its data, keys and backup volumes. Give staging distinct names for all three as well as separate bot tokens.
- Choose a stable tag in the [release archive](#releases). `v1.0.16` below is a concrete example. Substitute your chosen tag.

```bash
git clone https://github.com/sametcn99/tg-bot-studio.git
cd tg-bot-studio
git fetch --tags
git switch --detach v1.0.16
umask 077
cp .env.example .env
openssl rand -hex 32
openssl rand -hex 32
```

Set `ADMIN_MASTER_KEY` and `JWT_SECRET` in `.env` to the two different values you generated. For a public deployment set `APP_URL=https://studio.example.com`, leave `CORS_ORIGINS` empty when the dashboard uses the same host, and set `TRUST_PROXY=1` only behind one trusted proxy. Replace the example domain throughout. For an SSH-only preview use `APP_URL=http://localhost:3000`, `TRUST_PROXY=0` and an empty `CORS_ORIGINS`. See the [configuration reference](#guide/deploy/configuration) for every optional value.

## Make the internal port reachable

The base file exposes `3000` to the Compose network. A proxy on that network can use `http://studio:3000`. A proxy installed on the host, or an SSH tunnel, needs a loopback mapping. Save this as `compose.override.yml` in the checkout.

```yaml
services:
  studio:
    ports:
      - '127.0.0.1:3000:3000'
```

Keep the override in the following `-f` commands. If a host port is occupied, change the middle value to `3100` and update your proxy or tunnel target. The container continues to listen on `3000`. For an existing container proxy, use its shared network and the internal port instead. See [HTTPS and reverse proxies](#guide/deploy/proxy).

## Build, start and verify

```bash
docker compose -f docker-compose.yml -f compose.override.yml config --quiet
docker compose -f docker-compose.yml -f compose.override.yml up -d --build
docker compose -f docker-compose.yml -f compose.override.yml ps
docker compose -f docker-compose.yml -f compose.override.yml logs --tail=100 studio
curl --fail-with-body http://127.0.0.1:3000/api/health
```

The entrypoint runs pending Prisma migrations and starts the server when they succeed. The health endpoint returns `status: ok` in its JSON payload once the HTTP listener responds. Confirm the service is healthy in `ps`. Keep the rendered Compose configuration private because it may contain credential values.

To open an SSH-only installation on your workstation, forward the port and browse to `http://localhost:3000`.

```bash
ssh -N -L 3000:127.0.0.1:3000 deploy@your-server
```

For a public installation, verify `https://studio.example.com/api/health` from another network. Sign in with the configured master key, connect a test bot and confirm it replies in Telegram. Then test any published Mini App as a member inside Telegram.

## Operate the stack

- SQLite is `/app/data/studio.sqlite`. Mount `/app/keys` and `/app/backups` separately and preserve all three volumes when rebuilding.
- Environment edits require container recreation. Use `docker compose -f docker-compose.yml -f compose.override.yml up -d --force-recreate studio`. A restart alone keeps the old container environment.
- `docker compose stop studio` preserves all three volumes. Keep `tg_bot_studio_data`, `tg_bot_studio_keys` and `tg_bot_studio_backups` together across upgrades, with separate off-host copies for keys and archives. `docker compose down --volumes` removes the named volumes, including the recovery keys. Use `stop` during backup and maintenance.
- Reuse the full file set for upgrades and redeployments. Follow [Updates and rollback](#guide/deploy/updates) and [Backup, restore and migrate](#guide/deploy/backups).

## Give Studio time to stop

After migrations the image starts Bun as PID 1. Compose gives the service 45 seconds to close its workers and database. Check shutdown logs for a clean exit before maintenance.

Confirm that the container has stopped before taking a cold copy. Preserve any SQLite WAL files with the database when archiving the complete volume.

[Docker Compose documentation](https://docs.docker.com/compose/gettingstarted/)
