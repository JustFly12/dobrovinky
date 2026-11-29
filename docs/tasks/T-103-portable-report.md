# T-103 portable collector proposal — 2026-11-29

Local preparation only. Existing laptop measurement had 22 runs through 14:03 Prague with eight gaps over 30 minutes; seven continuous days were not achieved. No remote operations or changes to the running local collector were performed. The main AI rubric remains dependent on T-103 evidence. The proposed research collector is separate from the production G4 worker. Owner approval and fresh capacity/identity checks are required before any remote action. See [proposal and commands](../../ops/sampling/README.md).

The following SHA-256 manifest fixes the staged build inputs; stage these files only, with their relative paths. Verify before transfer and on the destination. No saved data or source corpora are included.

```text
b64870cb0aef507860fcd04e7e80473451d9dc4e089877db6f4ef6770118861d  worker/sampling/run.mjs
3712d8d52a74a9d94167d09155edb9a6a81e36b648131dbe87d10113b76ab695  worker/sampling/poll.mjs
ded64343389dfbb7ab586485eebae0788f00bec8b5f613e8b4328a35260cade6  worker/sampling/core.mjs
c5e29d9c28c1e6cba62a67fd8a284b4dc4d881f9af1bd3a05870969360055dff  worker/sampling/parse.py
c2efda20b2e329fe3e5c4e74e1f048183476b8e7634a8baa19ea2f637d013b2e  docs/research/sources.json
a9e87cce65ef21421a258608609e6e0cfbaa4220ebbe7e757c698e09d39dbcf9  docs/research/benchmark-sources.json
507ae375175dfd03e35e0e768cc205271dc9b9f7e4ae4b6511c2f5eff9b9f48c  ops/sampling/Dockerfile
6337b74d64653b866bbd31c428787bab98921243889636d57560c79cdaf3765e  ops/sampling/compose.yaml
e1cd52e5c96828f60e8d341e81e27233d09966fd2dd2bebad7f2b3a39919f4c7  ops/sampling/env.example
```

On 2026-11-29 the 22 saved run JSON files totaled 6,949,538 bytes, mean 315,888 bytes, maximum 488,966 bytes; state was 4,282 bytes. At a hypothetical upper cadence of 96 cycles/day, an eight-day prelude-plus-window has at most 768 cycles: extrapolating the observed mean gives ~243 MB and the observed maximum ~376 MB of run JSON, before state, filesystem overhead and logs. These are not hard storage bounds: feed sizes vary and each response is bounded separately. The 30 MB rotated log limit is additional; monitor disk and reserve capacity. A cycle can contact 23 feeds, with robots plus feed per redirect hop, at most six hops: 276 HTTP requests/cycle, or 211,968 over 768 cycles as a conservative protocol ceiling; backoff, disallow and conditional responses reduce this, while actual cadence takes longer than 15 minutes. This is a request ceiling, not a forecast. No paid API is used.

Tests: deadline behavior was observed failing before implementation and passing afterwards; `npx vitest run tests/sampling/stop.test.ts tests/sampling/schedule.test.ts tests/sampling/harness.test.ts` passed 15 tests. `npm test` passed 71 tests across 10 files (Node emitted experimental SQLite warnings). The local Docker CLI has no Compose subcommand; no image pull, build, compose validation or container run was performed. Image build, non-root mount access, resource limits and restart behavior require validation after authorization. The host's last saved capacity is historical, not a fresh inspection.

## Later local validation — 2026-11-29

The hub subsequently reached the existing local Docker engine (client29.9.0/server29.5.2) and built the exact nine manifest inputs in an isolated temporary context. Offline arm64 runtime checks passed with zero feed requests. [Evidence and limits](../sampling/container-validation.md). This supersedes the earlier no-build observation, without authorizing remote operation. Compose is still unavailable and untested; remote bind ownership/restart-on-failure behavior still need validation. The original collector was not changed.
