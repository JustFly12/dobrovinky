# Run Dobrovinky on one Hetzner host

On December 5, 2026 the owner selected the existing Hetzner server as the target for the Next.js reader, SQLite, image storage and the scheduled ingestion worker. The password-protected Иичко Wrapped site already demonstrates Nginx ingress and IP-certificate renewal on that host. Dobrovinky needs its own dynamic application, reader and worker permissions, storage and recovery procedures.

Use the existing Nginx listener for a proposed disposable preview under `/dobrovinky/`. Reuse the machine's HTTPS endpoint after verifying route isolation and browser behavior. Keep the reader on a loopback port and give it read-only access to the publication database and media. Keep the worker's write authority, secrets and state private under separate service identities and paths. Validate a durable SQLite restore and independently retained off-host backups before production operation.

This direction replaces the multi-provider production design in [ADR 0001](0001-publication-and-hosting.md). Route layout and the local package still require a reproducible dry run. The earlier G4 approval applied to a Vercel test preview. D-037 approves the scoped synthetic HTTPS preview after local verification. The worker schedule, domain and production remain subject to separate approvals. [Hetzner preflight](../tasks/T-504-hetzner-readiness.md)
