# Birla project rules

## Versions and release notes

- Every user-visible change must include a version bump in `frontend/package.json` and `frontend/package-lock.json`, plus a matching entry in `CHANGELOG.md`. A related batch of changes can share one version; do not leave completed changes under an old displayed version.
- Use semantic versions: patch for fixes and presentation changes, minor for added functionality, major for incompatible changes. The current source of truth is `frontend/package.json`; the sidebar, About page and backend version read it.
- From `frontend`, use `npm version patch --no-git-tag-version` (or `minor`) to update both manifests. Do not hand-edit dependency versions while bumping the application version.
- Add dated release notes describing actual shipped behavior, feature gates and material limitations. Do not claim external API delivery or publication was tested unless it was verified.
- Build the frontend and restart the local backend after updating the version. Confirm `/api/health` returns the expected version and the built frontend includes it.
- Commit version changes with the implementation. When a GitHub push/release is authorized, push the changes and create a matching immutable `vX.Y.Z` tag for the release. Never move an existing published tag.

## Documentation

- Every change or addition must also update `README.md` (or the matching `docs/` page it links to) in the same commit, so other agents can understand the current state without reading the history. Keep the README's version line, worker table, configuration table and feature sections current.

## Existing product decisions

- Preserve the Birla UI kit and established Overview design and reporting period.
- Telegram sales reports are one photo message with formatted text in the caption, not separate text/photo messages.
- Preserve unrelated work and never commit credentials, local databases or untracked personal instruction files.

## Languages

- All user-facing interface changes must support Russian, English and Uzbek (Latin script). Add matching entries to both `frontend/src/finance/i18n/en.json` and `uz.json`; do not ship Russian-only labels, hints, errors or dynamic messages.
- Use the selected locale for dates and numbers. Keep product names, customer messages, store names and identifiers unchanged. Marketplace product-content languages are independent from the interface language.
- Keep AI advice and Telegram notification/report presentation available in all three languages. Telegram language is saved per linked chat.
- Run `node frontend/src/finance/i18n/i18n.test.cjs` before releasing interface changes.
