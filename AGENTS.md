# Birla project rules

## Versions and release notes

- Every user-visible change must include a version bump in `frontend/package.json` and `frontend/package-lock.json`, plus a matching entry in `CHANGELOG.md`. A related batch of changes can share one version; do not leave completed changes under an old displayed version.
- Use semantic versions: patch for fixes and presentation changes, minor for added functionality, major for incompatible changes. The current source of truth is `frontend/package.json`; the sidebar, About page and backend version read it.
- From `frontend`, use `npm version patch --no-git-tag-version` (or `minor`) to update both manifests. Do not hand-edit dependency versions while bumping the application version.
- Add dated release notes describing actual shipped behavior, feature gates and material limitations. Do not claim external API delivery or publication was tested unless it was verified.
- Build the frontend and restart the local backend after updating the version. Confirm `/api/health` returns the expected version and the built frontend includes it.
- Commit version changes with the implementation. When a GitHub push/release is authorized, push the changes and create a matching immutable `vX.Y.Z` tag for the release. Never move an existing published tag.

## Existing product decisions

- Preserve the Birla UI kit and established Overview design and reporting period.
- Telegram sales reports are one photo message with formatted text in the caption, not separate text/photo messages.
- Preserve unrelated work and never commit credentials, local databases or untracked personal instruction files.
