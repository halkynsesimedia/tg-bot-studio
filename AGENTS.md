# Documentation and in-app help

Keep documentation and in-app help current as part of every code change.

- Compare affected behavior with the implementation, tests and visible UI. Check setup, prerequisites, permissions, defaults, scope, commands, limits, side effects, examples and recovery steps.
- Update affected GitHub Pages content in `website/` in the same change. Check the getting-started guides, module reference, deployment articles and screenshot gallery. Keep linked README sections and other relevant docs in sync.
- Update affected in-app information in the same change, including usage guides, help dialogs, field descriptions, tooltips, examples, warnings and empty states. Check `src/client/src/registry/`, the feature components and all supported catalogs in `src/client/src/i18n/locales/` (English, Turkish, German and Russian). Preserve interpolation variables.
- Reuse shared registry data and localized labels where possible. When adding or renaming a module, update its navigation, guide, related links and gallery entry. Refresh outdated images using the sample data in `scripts/gallery/`. Keep real user data and credentials out of documentation and captures.
- Verify the affected paths and examples before pushing. Run `bun test` and `bun run docs:build`, then check changed pages and help text in the UI. Add regression coverage for new behavior or documentation gaps. Distinguish simulated checks from live Telegram verification.

For changes with no effect on documented behavior or UI, check both surfaces and leave accurate content unchanged.
