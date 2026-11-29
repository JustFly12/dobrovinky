# Dobrovinky

A Czech calm-news reader with whole-article Czech/original versions, varied images and source-attributed jokes. The approved mobile design reads published articles from the local database. There is no visitor password. Desktop work and production deployment remain separately gated.

## Project records

| File | Purpose |
|---|---|
| [SPEC.md](SPEC.md) | Current product requirements |
| [DECISIONS.md](DECISIONS.md) | Dated decisions, changes and superseded requirements |
| [Implementation plan](Dobrovinky_implementation_plan_v2.md) | Task structure, owner amendments and deferred backlog |
| [LEDGER.md](LEDGER.md) | Progress, validation, blockers and commit references |
| [HANDOFF.md](HANDOFF.md) | Concise resume checkpoint; verify current Git and worker state |
| [Architecture decisions](docs/adr) | Significant technical tradeoffs |
| [Architecture contracts](docs/architecture/contracts.md) | Module interfaces and invariants |
| [AGENTS.md](AGENTS.md) | Agent scope, coordination and commit rules |

## Local development

Use Node 22.23.3 or a compatible supported Node 22 runtime.

```sh
npm ci
npm run security:install
npm run security:hooks
```

For a local preview, follow the [database guide](docs/database/README.md) to migrate an empty database or explicitly seed a separate G2 demo database. Then run the reader with a locally generated cursor key. Copy settings from [.env.example](.env.example) into an ignored local environment file when needed.

```sh
npm test
npm run typecheck
npm run lint
npm run test:security
npm run security:history
npm run security:snapshot
npm run test:mobile:production
```

The [visual-test guide](docs/visual/README.md) explains platform-specific own baselines and local-only reference inputs. Reference captures and research scratch are excluded from Git; reviewed demo images and own test baselines are deliberately versioned.

## Git and secrets

Each agent commits its verified task, using explicit paths and a serialized staging window. Review fixes receive separate commits. [Repository security](docs/repository-security.md) describes the checksum-pinned Gitleaks scanner, clone-local pre-commit setup and independent GitHub CI checks. Credentials, local databases, backups, logs and generated caches stay out of Git. A scanner supplements review; it cannot guarantee that every secret will be found.

Check the configured destination before any push. Remote changes, repository visibility and publishing require explicit owner instructions.
