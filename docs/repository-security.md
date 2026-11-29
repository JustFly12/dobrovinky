# Repository security

Install the pinned Gitleaks CLI into ignored `.local/tools` with `npm run security:install` (Node.js, Git and tar required; macOS arm64 and Linux x64 supported). The installer checks the official release archive's pinned SHA-256 before extracting the binary. It does not install globally.

Run `npm run security:hooks` in each clone to opt into the repository's pre-commit hook. It refuses an existing custom hooks path or active default hooks instead of overwriting them. Review and integrate any existing hooks manually. The hook checks staged paths and scans staged changes with Gitleaks, with findings redacted. It requires the local binary. Hooks are local and can be bypassed; GitHub Actions checks tracked paths and runs independent full-history and tracked-index scans on pushes and pull requests, with read-only repository permissions.

Use `npm run security:staged`, `npm run security:history`, and `npm run security:snapshot` for staged changes, all Git history, and the tracked index respectively. Snapshot scanning uses index contents, not ignored or untracked working files. The `.env.example` and `ops/sampling/env.example` files must contain sanitized placeholders only. Never commit actual environment files, private keys, databases, logs, archives, backups, reference captures or generated output.

A scanner cannot detect every secret or establish that a finding is safe. Review changes before publishing. If a real credential was exposed, revoke or rotate it promptly with its provider; deleting it from a later commit does not remove it from history. Handle any history cleanup separately and coordinate with collaborators.

Release sources: [Gitleaks 8.30.1](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1) and [actions/checkout v7.0.1](https://github.com/actions/checkout/releases/tag/v7.0.1).
