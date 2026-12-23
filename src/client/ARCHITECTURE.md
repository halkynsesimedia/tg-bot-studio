# Studio dashboard

The browser dashboard, the operator view inside Telegram and the Mini App management tools share this React tree. The member-facing Mini App runs in its own build under `src/client-tma`.

## Trace a screen

1. Start in `src/App.tsx`. The query client wraps authentication. An unauthenticated deep link stores the intended local route in router state. A signed Telegram launch checks the current operator before showing any bot.
2. Find the route in `AuthenticatedRoutes.tsx`. The accepted URL identifies the active bot. Navigate first and let `BotProvider` remember a valid bot. Keep chat and bot IDs in the route when opening a scoped editor.
3. Look up the key in `registry/modules.ts`. A config entry uses `ModuleConfigPage` and a CRUD entry needs a resource. `defineCrud` checks field names against the resource defaults. Add a dedicated page when an interaction has its own workflow, such as reviewing a broadcast.
4. Keep page-specific components and types close to the page. Examples include `pages/crud/payload.ts`, `pages/modules/support/ReplyEditor.tsx` and `pages/modules/score`. Shared controls in `components/ui` take slots or callbacks. Their callers supply guides, module-specific buttons and cell renderers.

## Read and change data

- Use `useResource<T>(path)` for an observed JSON resource. Pass `null` while its required identifiers are missing. Display the first load, an empty result and a failed refresh separately. Offer a GET retry when a refresh fails after a successful save.
- Use `read<T>` for an imperative query such as looking up a delivery receipt. Both APIs use TanStack Query. Keys include the session generation, path segments and sorted parameters. Avoid credentials and message bodies in URLs and query keys.
- Use `command` for an imperative write or a dedicated mutation hook for shared state transitions. Define the affected resource prefixes in `services/query.ts`. The bot list uses exact invalidation. Tests must cover the neighboring bot as well as the one being edited.
- Writes have no automatic retries. For an uncertain support reply, read the receipt by request ID. Resolve an uncertain broadcast review through the existing resolve endpoint. Keep the original ID until the outcome is known.
- `services/api.ts` owns the JSON transport and download handling. `services/upload.ts` owns chunk progress, cancellation, offset recovery and cleanup. `useLiveStream` owns the EventSource lifecycle. A stream event refreshes the relevant resource.
- Session changes abort work and clear cached data. Mounted observers subscribe to session changes so a successful sign-in can reconnect without discarding open forms.

## Forms and navigation

Use React Hook Form with the Zod resolver. `useStudioForm` initializes a set of values once and `useFormField` connects controlled widgets, including compound editors. Prefer typed field schemas. Check domain constraints before sending the wire payload. Keep presentation state such as focus, popovers and drag handles local.

Use `FormProvider` for sections sharing one submit operation. The support editor reads its own draft from the parent form. Independent actions get independent forms. Preserve unsent edits on errors and avoid clearing text entered while a save is in flight. `useUnsavedGuard` registers each dirty editor with the one navigation blocker.

Keep shareable selection, sort and page values in search parameters. Preserve unrelated parameters when changing a filter. Keep subscriber search text private to the editor. Add visible labels and help in English, Turkish, German and Russian.

## Dashboard theme

`src/theme.tsx` restores the browser's `studio-theme-mode` preference and defaults to dark. In Telegram the operator view also follows the host's color scheme. `src/studioTheme.ts` builds one MUI theme for both modes and defines typography and disclosure styles. Keep keyboard navigation, reduced motion and Telegram safe areas in `src/styles.css`.

- Define both color schemes in `src/theme/palette.ts`. Use `background.default` for the workspace and `background.paper` for cards and menus. Use `primary` for the main action and `action.selected` for selected items. Pair status colors with text.
- Put shared field, button, switch and tab styles in `src/theme/controls.ts`. Keep cards, dialogs, menus, tables and feedback in `src/theme/surfaces.ts`. Use MUI palette keys in page styles so a change of mode updates the whole screen.
- Run `bun test src/client/src/theme` to check foreground contrast. Check selection, keyboard focus, disabled controls and narrow layouts in both modes in a browser.

## Verification

Run these commands from the repository root. The smoke script requires the compiled application and Playwright Chromium. It boots a temporary SQLite installation with a disabled bot and intercepts external browser traffic.

```sh
bun run format:check
bun run lint
bun run typecheck
bun test
bun run build
bun run check:bundles
bun run bench:panel
bun run smoke:studio
bun run docs:build
```

`scripts/panel-regressions.ts` checks registry routes and guides, isolated support drafts, receipt recovery, cancelled navigation, activation without draft submission and a failed save. Include a focused regression when changing any of these contracts. Use the gallery fixtures for screenshots and keep live tokens and personal data out of the captures.
