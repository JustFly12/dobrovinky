# Access — updated 2026-11-28

The owner removed the password requirement on 2026-11-28, superseding the adopted plan's passphrase gate. Pages and images open directly without login, cookies, or access environment variables. The old password form, hashing helper and cookie-validation code have been removed. Existing ACCESS_* variables have no effect and can be removed from deployment configuration.

Robots exclusion and noindex headers remain enabled. They are indexing preferences, not access control. The local preview listens on 127.0.0.1:3000. No deployment or infrastructure change was made.

The image optimizer remains disabled in favor of precomputed images. Canonical trailing-slash handling and no-store headers remain. Future architecture and security reviews must apply this owner decision rather than restoring a password gate.
