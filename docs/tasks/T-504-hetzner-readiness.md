# T-504 single-host preflight

On December 5, 2026 at 00:48 Prague, a read-only SSH check confirmed Ubuntu 22.04.5, two vCPUs, 3.1 GiB available memory, no swap and 28 GiB available root disk. Nginx and Docker were active. HTTP and HTTPS listened on ports 80 and 443 on both IPv4 and IPv6. Port 3218 had no listener. The existing bot container was running. The Иичко Wrapped IP-certificate renewal timer and unattended upgrades were active. A host reboot marker was present. These are point-in-time observations. They support an isolated preview plan and leave peak load, backup capacity and reboot scheduling to the operational review.

## Preview candidate

Use a standalone Next.js build and two separate service identities or containers. For a first disposable test, start only the loopback reader on port 3218 and seed one generated SQLite fixture with synthetic Czech and original-language text and owned images. Mount the reader's database and media read-only. Plan the worker separately and keep the preview offline from model providers and schedulers. Build the amd64 artifact locally or in a separate build environment before asking to change the host. A small isolated preview can measure headroom without relying on a production load estimate.

The existing Nginx IP virtual host currently redirects HTTP to HTTPS and serves the Wrapped pages from its HTTPS location. Plan a narrow `/dobrovinky/` proxy using that listener and certificate. Verify direct and hard-refresh navigation, prefixed static files and images, the private refresh route if used, anonymous mobile access, robots/noindex, TLS, and the original Wrapped routes. Give the preview its own path, directory and service. Rollback removes that path and stops its service. Existing site and bot service files are outside the change.

Capture the exact diff, new service limits, synthetic fixture and operator recovery evidence before host activation. D-036 chooses the architecture. Ask for the scoped Hetzner preview before writing to the server or reloading Nginx. Separate follow-ups cover real news, the scheduler, off-host backups, reboot maintenance and production release.
