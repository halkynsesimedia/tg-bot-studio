# Contributing to Telegram Bot Studio

Bug fixes, documentation corrections, translations and feature proposals are welcome. Search [existing issues](https://github.com/sametcn99/tg-bot-studio/issues) first. For a change that affects several modules, changes the database or alters how operators work, open a proposal so the approach can be discussed before implementation.

Follow the [Code of Conduct](CODE_OF_CONDUCT.md). Use the [support guide](SUPPORT.md) to choose the right channel and the [security policy](SECURITY.md) to disclose vulnerabilities privately.

## Toolchain compatibility

Bun discovers tests under `src`, so building the project cannot double the test count. Production compilation excludes test files. Use the compiler selected by `bun run typecheck`. The `@typescript/native` alias installs TypeScript 7 for `tsc`. The `typescript` alias uses Microsoft's [TypeScript 6 compatibility package](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-6.0) for the JavaScript API used by ESLint. Verify both linting and compilation on upgrades.

Keep the Prisma CLI, client and libSQL adapter on the same stable release. Prisma 7.10.1 pins an older `effect` dependency. The lockfile override keeps the compatible 3.x line on a [patched release](https://github.com/advisories/GHSA-7589-6fvf-x4pw). Revisit it when upgrading Prisma. Run `bun audit`, `bun run prisma:generate`, the migration drift check and `bun run smoke:studio` after updating the lockfile.

## Set up a local checkout

Fork the repository and branch from `master`. Install Git and the Bun version pinned in the [Dockerfile](Dockerfile) and [CI workflow](.github/workflows/ci.yml). Run the following from a fresh checkout of your fork. Set local credentials in `.env` and use a disposable database and test bot for Telegram work.

```sh
git clone https://github.com/YOUR-GITHUB-USER/tg-bot-studio.git
cd tg-bot-studio
git switch -c fix/short-description
bun install --frozen-lockfile
cp .env.example .env
bun run prisma:deploy
bun run dev
```

The development dashboard opens at `http://localhost:5173`. The API health check is `http://localhost:3000/api/health`. The Mini App development server uses port `5174` and the `/tma/` base path. Test Telegram-specific behavior with a test bot and a reachable HTTPS URL when the feature requires it. [Deployment and Telegram setup](https://sametcn99.github.io/tg-bot-studio/#guide/deploy/telegram)

## Find the right part of the codebase

| Path              | Purpose                                                     |
| ----------------- | ----------------------------------------------------------- |
| `src/server/`     | NestJS API, bot runtime, module services and persistence    |
| `src/client/`     | React dashboard, module registry and dashboard translations |
| `src/client-tma/` | Telegram Mini App shell                                     |
| `prisma/`         | SQLite schema and versioned migrations                      |
| `website/`        | GitHub Pages landing page and documentation                 |

## Validate your change

Run the relevant checks before opening a pull request. The CI workflow also verifies migration consistency and builds the production Docker image.

```sh
bun run format:check
bun run lint
bun run typecheck
bun test
bun run build
```

- **Dashboard or Mini App** — use the affected screen in a browser. For Telegram-specific features, test inside Telegram as well. Show visible changes with screenshots using fictional English sample data.
- **Database** — when changing `prisma/schema.prisma`, create and review a matching versioned migration against a disposable local database. Check that both a fresh install and an upgrade of representative existing data work.
- **Translations** — update the corresponding locale entries and preserve placeholders such as `{{name}}`. Run the existing locale checks.
- **GitHub Pages** — run `bun run docs:dev` and `bun run docs:build`. If you need the release archive in the preview, sign in to GitHub CLI and run `bun run docs:releases` first.
- **Environment or deployment** — update the environment template and the relevant deployment guide when an operator needs to change a value or take an extra step.

## Open a pull request

1. Target `master` and keep the pull request focused on one change. Link the related issue if one exists.
2. Explain the behavior that changed, how to verify it and any operator impact. Include migration, configuration or compatibility notes when applicable.
3. Keep credentials, chat IDs, user data, SQLite databases and production logs out of commits, fixtures and screenshots. Use generated sample data.
4. Use the pull request template to record the checks you ran and any checks you could not run. Review the diff before submitting.

The project is licensed under [The Unlicense](LICENSE).
