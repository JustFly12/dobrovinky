# Local sampler container verification

Verified 2026-11-29. This validates the prepared T-103 image locally; it does not establish a seven-day measurement or authorize remote operation.

All nine files in the [input manifest](../tasks/T-103-portable-report.md) matched their SHA-256 values before being copied to a fresh temporary build context. No saved data, article corpus, credentials or repository metadata was included. Docker client29.9.0/server29.5.2 built `ops/sampling/Dockerfile` on the existing local Colima engine. No service was restarted.

- Base image resolved to `node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb`.
- Result: arm64, `sha256:60b4283f99c381b45786e57073a79df5fa5fc94cc85ff4b8617d31f7d8f4a35a`.
- Runtime: Node22.23.5, Python3.11.2; Debian python3 `3.11.2-1+b1`, python3.11 `3.11.2-6+deb12u9`.

The offline runtime checks used `--network none`, a fresh labeled named volume and the proposed resource/security flags. They verified UID/GID10001, a write rejected by the read-only application filesystem, writable private data, and one synthetic saved run read by a second container. The built catalogs contain22 candidates and1 benchmark with only id/language/feed_url fields. No live feed requests were possible. An expired UTC deadline exited0 without creating a run; an invalid deadline failed. The stopped deadline container had exit0 and restart count0 under `on-failure:3`.

Inspection confirmed768MiB RAM,1 CPU,64 PIDs, no published ports, read-only root, dropped capabilities, no-new-privileges and json-file rotation10m×3. A32MiB temporary filesystem was configured. Resource configuration was inspected; load/stress behavior was not measured. Only the exact labeled test container and volume were removed afterward. The local image/build cache remain available for inspection; no broad Docker pruning occurred.

Compose is unavailable locally. Its YAML was not executed or validated by Compose. The test named volume does not verify the proposed server bind mount or Linux ownership there. Failure retries, remote architecture, capacity, DNS/TLS and sustained live collection remain unverified. The base tag and Debian repositories remain mutable; recorded digests describe this build only. Fresh host checks and owner approval remain prerequisites for remote operations. The existing laptop collector and dataset were untouched.
