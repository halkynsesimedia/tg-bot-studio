## Common settings

Use one long-running web service with an attached volume. Choose a versioned source revision, keep one instance, and preserve the Dockerfile's default startup command so migrations run after the volume is mounted. Static hosts, sleeping services and ephemeral filesystems cannot reliably run Telegram polling and preserve Studio data.

Set these runtime values on either platform. Configure secrets in the platform's variable store.

```dotenv
NODE_ENV=production
PORT=3000
ADMIN_MASTER_KEY=replace_with_first_random_value
JWT_SECRET=replace_with_second_random_value
APP_URL=https://studio.example.com
CORS_ORIGINS=
DATA_DIR=/app/data
DB_PATH=/app/data/studio.sqlite
STUDIO_KEYS_DIR=/app/data/keys
STUDIO_BACKUP_DIR=/app/data/backups/encrypted
TRUST_PROXY=1
```

Use the public HTTPS origin in `APP_URL`. Leave `CORS_ORIGINS` empty for same-origin hosting. On a single disk the keys and archives share a failure domain. Keep separate protected copies of both off-host and [verify recovery](#guide/deploy/backups). Start with the platform-generated HTTPS URL if you do not have a custom domain. Plan disk capacity for the database, media and local backups. Check that the mount is writable by the service before connecting real bots.

## Railway

1. In a new project, deploy a GitHub repository. Connect a deployment branch pointing at the intended release. Use the repository root as the service source. The build log should show the root `Dockerfile`.
2. Create a volume, attach it to the Studio service and set mount path `/app/data`. Set the runtime variables above and assign the health check path `/api/health`. Keep the service active for Telegram polling.
3. The repo image runs as the `bun` user. Railway documents `RAILWAY_RUN_UID=0` for writing to its root-mounted volumes with non-root images. On Railway this setting runs the container process as root. Keep it scoped to this service and verify the mounted path.
4. Generate a public domain in **Networking**, with target port `3000`. Apply the final domain to `APP_URL`, deploy, then verify the public health endpoint and sign-in.
5. Download an application backup and check the attached volume in Railway before each upgrade. Railway can take a volume backup for recovery within the same project and environment. Deploy the next release from the same service with the same volume, inspect migrations and confirm the previous deployment has stopped polling.

[Railway Dockerfiles](https://docs.railway.com/builds/dockerfiles) · [Railway volumes](https://docs.railway.com/volumes) · [Railway volume backups](https://docs.railway.com/volumes/backups)

## Render

1. Create a **Web Service** from the repository or deployment fork. Select **Docker** as the runtime, repository root as the context and `./Dockerfile` as the Dockerfile path.
2. Choose an instance type that supports persistent disks. Attach a disk at `/app/data` in Advanced settings before adding production bots. Use one instance with automatic scaling disabled. Set the variables above and set **Health Check Path** to `/api/health`.
3. Use the service's `onrender.com` URL or configure custom DNS and TLS. Set `APP_URL` to the chosen origin. Keep the default Docker command.
4. Check the deploy log and confirm that Prisma can write the mounted database. If the disk owner blocks the `bun` user, correct the mount's ownership or provision a writable data subdirectory and update **both** `DATA_DIR` and `DB_PATH` to point inside it.
5. Preserve the same service and disk for each release. Use a deliberate deploy from your pinned branch after backing up, and expect a brief interruption while the disk moves to the replacement instance. Use the Studio backup endpoints to download encrypted database snapshots off the service. Back up any companion files from the running service using its shell access and check [restore options](#guide/deploy/backups) before depending on platform rollback.

[Render Docker deployments](https://render.com/docs/docker) · [Render persistent disks](https://render.com/docs/disks) · [Render health checks](https://render.com/docs/health-checks)
