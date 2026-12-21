## Create the application

1. In Coolify, open the target project and environment. Add a Git-backed application from `https://github.com/sametcn99/tg-bot-studio`. Choose the server that will own the persistent data.
2. Choose the **Docker Compose** build pack. Set the repository root as the base directory and select `/docker-compose.yml`. The service name is `studio` and it builds using the repository's `Dockerfile`.
3. Choose the source revision. If the Git source selector supports tags, use a stable release tag. Otherwise connect a fork or deployment branch pinned to that tag's commit. Disable auto-deploy if you want to gate releases on backups and a maintenance window.
4. In the per-service domain settings, assign `https://studio.example.com:3000` to `studio`. The `:3000` selects the container port in Coolify. The external URL is `https://studio.example.com`. Point DNS to the Coolify proxy and confirm certificate issuance.
5. Preserve `studio_data:/app/data`, `studio_keys:/app/keys` and `studio_backups:/app/backups`. Check actual mount names and assign separate names for staging. Copy recovery keys off-host separately from archives.

## Set runtime variables

Set these under the application's environment variables. Use two independent random values from `openssl rand -hex 32` for the credentials.

```dotenv
ADMIN_MASTER_KEY=replace_with_first_random_value
JWT_SECRET=replace_with_second_random_value
APP_URL=https://studio.example.com
CORS_ORIGINS=
TRUST_PROXY=1
```

Set `APP_URL` explicitly even if Coolify can inject a domain variable. Keep the internal port at `3000` and leave public host port publishing disabled. Configure optional values such as metrics, backups and the private operator bot with the [configuration reference](#guide/deploy/configuration). Keep credentials scoped to runtime.

## Deploy and confirm

1. Deploy and watch the build log. The deployment should build the dashboard, Mini App shell and API into the same image.
2. Open runtime logs for `studio`. Check that migrations finish, the listener starts and the health probe becomes healthy.
3. Request `https://studio.example.com/api/health`, sign in, and verify a bot reply and a Mini App launch. Inspect the persistent volume if Studio opens as a fresh installation after an update.
4. For a `502` or **No Available Server**, check the domain's service and port, proxy and DNS, then check the running container and health status. A startup credential error needs a runtime environment change and redeploy.

## Update the same resource

Follow the [preflight and backup checklist](#guide/deploy/backups) for data, keys, archives and runtime secrets first. Advance the selected revision, then redeploy the same application on the same server with the same mounts. Avoid parallel deployments that overlap bot polling. Inspect the migration logs and run the [post-deploy checks](#guide/deploy/updates). Coolify image rollback restores code. Use a matching database and volume snapshot if the newer code already changed the schema.

[Coolify Docker Compose guide](https://coolify.io/docs/applications/builds/docker-compose) · [Coolify storage mounts](https://coolify.io/docs/core/persistent-storage/storage-mounts/overview)
