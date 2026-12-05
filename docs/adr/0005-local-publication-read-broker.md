# Serve public story data through a local broker

For real data on the single Hetzner host, the public web process reads publication DTOs from a private Unix socket. A separate account runs the broker and opens the authoritative SQLite publication store read-only. Filesystem permissions keep the private database, its WAL, jobs and backups out of the web process. A read-only mount of the entire file only protects against writes.

The broker reuses the bounded reader queries and exposes only the operations the site needs. Keep cursor verification, current visibility checks and the fail-closed behavior that makes withdrawals take effect on subsequent requests. Restrict the socket to the intended service identities and test those exact permissions, including denial of direct database access by the web account.

A physically separate public projection file would also keep private rows out of the web process. Maintaining its atomic publication and withdrawal ordering introduces an additional synchronization and recovery protocol. The broker keeps one authoritative transaction and adds an explicit read boundary.

This decision covers offline implementation and verification. The existing synthetic preview can use its disposable file. Activating the broker with production data, writer scheduling and off-host backup still requires the corresponding deployment approvals. [Design evidence](../tasks/T-503-single-host-boundary.md)
