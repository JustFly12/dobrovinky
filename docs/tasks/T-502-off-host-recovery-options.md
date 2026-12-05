# T-502: off-host recovery destination options

Research checked 2026-12-05. This is decision preparation, not a destination choice, authorization, configured backup or restore. No account, secret or host was inspected.

## Evidence and requirements

The [single-host checklist](T-503-single-host-boundary.md#t-502-single-host-backup-checklist-offline-preparation-2026-12-05) requires authenticated encrypted generations containing the fenced SQLite snapshot, media manifest and verified objects, and separately retained recovery journals. D-043 keeps the two latest verified full backups off-host. Restore the ciphertext using separately held owner-controlled recovery material, verify every object and replay subsequent tombstones and uncertain attempts. The objectives remain at most 24 hours of data loss and two hours for recovery, pending a timed drill. Keep later journal entries and retain the prior verified backup if a new transfer fails.

The [workspace Hetzner runbook](../../../knowledge-base/infrastructure/hetzner.md) says no backup policy was verified and the manual host-local procedure is not a record of a backup. It also states off-host backups remain unverified. The [project summary](../../../knowledge-base/projects/dobrovinky.md) records a disposable local restore and says independent off-host recovery remains open. These records establish neither an existing independent destination nor access, available space, retention, automation or restore evidence. The owner's Mac exists in the workflow, but its storage capacity, continuous availability and suitability as a recovery destination were not established. Local rehearsal does not prove host-loss recovery.

## Options

| Destination | Practical assessment |
| --- | --- |
| Owner-managed Mac or another already owned independent machine | Potentially no new subscription if the owner supplies sufficient independent storage. Requires reliable scheduled connectivity, authentication scoped to the backup area, monitoring and a tested pull or transfer; a sleeping, offline or travelling laptop cannot be assumed to receive a daily generation or separately retained journals within the 24-hour objective. Plain synchronization can propagate deletion; protect retained generations using independently controlled snapshots or an offline copy, and test that host-side credentials cannot delete them. Capacity, power, connectivity, restore time and deletion controls are unverified. A manually connected disk is useful as an additional offline copy, but its cadence alone does not demonstrate the objective. |
| Backblaze B2 private bucket | Different provider and account from Hetzner; a purpose-built remotely accessible backup target. The [current pricing page](https://www.backblaze.com/cloud-storage/pricing) advertises the first 10 GB free, starting at $6.95/TB per 30-day month, and free egress up to three times average monthly storage, then $0.01/GB; ordinary Class A/B/C calls are free, while Class D has a separate allowance and charge. Provider pricing pages disagree: the [transaction page](https://www.backblaze.com/cloud-storage/transaction-pricing) still says $0.005/GB/month. Confirm actual region/account price, free headroom and terms before any commitment. Retained versions, manifests and journals all count; actual production size, growth and restore downloads are unknown, so no project bill or free-tier fit is established. Scoped [application keys](https://www.backblaze.com/docs/en/cloud-storage-application-keys) can omit permanent deletion authority, though write access can hide a file version; test listing and recovery of versions. [Object Lock](https://www.backblaze.com/docs/cloud-storage-object-lock) can prevent deletion during retention; governance bypass and compliance-mode irreversibility must be considered against deletion requirements and cost. Provider account compromise or closure remains a shared failure domain within that account. Restore bandwidth and target access must be exercised. |
| Hetzner Storage Box | Separate host storage, but still Hetzner; the same provider or account failure may affect both production and backup. [BX11](https://www.hetzner.com/storage/storage-box/bx11/?country=OTHER) lists 1 TB, unlimited traffic and Germany/Finland locations, but the fetched official page did not expose a price; verify the current account-specific total before comparing costs. Subaccounts restrict directories, but write/delete isolation and credentials must be tested. [Snapshots](https://docs.hetzner.com/storage/storage-box/snapshots/) share box capacity and are not independent full backups; full-box snapshot restore can remove newer data and snapshots. Explicit complete generations and protected last-good copies are still necessary. No existing box or usable headroom is evidenced. |

## Conditional recommendation and owner choice

Prefer an already owner-managed independent destination only if the owner identifies one and its capacity, automated availability, retention, restricted deletion and isolated restore are demonstrated. Otherwise, prepare Backblaze B2 as the low-cost different-provider candidate, subject to verified account terms and actual retained-data measurement. It may fit the advertised free allowance; do not assume that it does. Keep an additional offline owner-held copy when practical. The Hetzner box is a secondary convenience, not equivalent protection against a Hetzner account/provider incident.

Use authenticated client-side encryption before transfer, with recovery decryption material held by the owner separately from the production host, destination account credentials and repository. Separate the limited routine uploader from recovery/retention administration; test a compromised uploader cannot remove protected generations. Arrange independent access to retrieve and decrypt after total host loss, plus alerts on failed/late backups and a measured isolated restore. Encryption keys, remote credentials, retention and deletion policy must be selected and tested together; immutability can prevent timely deletion until expiry. Verify actual size of complete generations and growth, free quota shared with other workloads, and worst-case restore egress and time before choosing limits. A cap that blocks uploads requires an alert and preserves the last verified copy; a spending cap does not prove that backups are succeeding.

The owner chose to measure backup size before selecting a destination. D-043 reduces the retention requirement. Once the destination is chosen, verify actual capacity, cost, recovery-key custody and a restore from the retained copy. [Decision record](../../DECISIONS.md)

## Local encryption rehearsal · 2026-12-05

Temporarily downloaded `age` v1.4.0 for Linux amd64 and macOS arm64 and checked both SHA-256 digests against the upstream release. A nonroot Linux container with disabled networking encrypted a disposable multi-chunk fixture archive using only the public recipient. The recovery identity remained in a private temporary directory on the Mac. Local decryption reproduced the exact archive and its manifest size and SHA-256. A wrong identity, modified ciphertext and truncated ciphertext each failed. Decrypted output stayed in a private staging path and was verified before use. The fixture, tools and disposable keys were removed after the run. [Release assets and checksums](https://github.com/FiloSottile/age/releases/expanded_assets/v1.4.0) · [age manual](https://github.com/FiloSottile/age/blob/main/doc/age.1.ronn)

The hub repeated the test with the exact accepted `2085102` fixture and a complete synthetic generation. Linux encrypted its archive with only the recipient. The Mac decrypted it and compared the marker against the separately captured fixture witness. The archive contained exactly 36 bound files. SQLite and both journals matched the cutoff receipt, and all 30 media hashes matched the manifest. The same fixture separately passed the application replay checks. [Synthetic restore](T-502-local-generation-restore.md)

`age` is a locally verified format candidate. Before using a production backup, verify a completed generation against its independently retained expected identity and digest. The public recipient lets any holder create new ciphertext. Host packaging, production key custody, the destination, transfer and recovery from an independently retained copy remain open.

## Backup size measurement · 2026-12-05

The exact `2085102` fixture ran in the accepted network-disabled Linux worker image. It verified the restore and produced a complete generation with 36 files, including 30 generated WebPs. The hub packed the generation with `tar`, measured it both with and without `gzip -n`, encrypted each archive with the checksum-verified `age` v1.4.0, decrypted the compressed copy and compared it byte for byte. All counts below use bytes rather than allocated filesystem blocks. [Restore fixture](T-502-local-generation-restore.md)

| Measured item | Bytes |
| --- | ---: |
| SQLite snapshot | 909,312 |
| Two captured journals | 748 |
| 30 generated WebPs | 165,352 |
| Receipts, marker and manifest | 6,819 |
| Complete generation, file contents | 1,082,231 |
| Encrypted tar | 1,118,091 |
| Gzip-compressed encrypted tar | 225,553 |
| Separate post-cutoff journal witnesses, including the captured prefixes | 2,570 |

The latest saved private pilot had an 831,488-byte SQLite file, a 1,394-byte attempt journal and five prepared WebPs totalling 144,728 bytes. Their digests matched the five files in the prior trial, so this is one distinct photo set. Those three measured components total 977,610 bytes before packaging. The pilot inventory measured existing files in place. The complete archive measurement used generated media and does not establish compression for production photos.

For a 180-day planning scenario, the existing capacity plan uses 50 published stories a day, 726 MB of SQLite and up to 400 kB of WebP per story. Applying the measured pilot photo set and the design limit gives two inputs for full-copy planning. GB below are decimal. Each retained copy is counted at the 180-day size as a conservative simplification. The estimate uses uncompressed sizes. [Workload envelope](../architecture/capacity.md#workload-envelope)

## Retention and capacity · 2026-12-05

Keep the two most recent verified encrypted generations off-host, including the database, journals and stored images. Keep one temporary staging generation on Hetzner. Keep both verified copies until the replacement upload has passed its integrity checks. With one upload in progress, the destination may temporarily hold three copies. A nightly schedule, destination and recovery-key custody remain pending.

| Full-copy planning input | One generation | Two retained off-host | During replacement upload |
| --- | ---: | ---: | ---: |
| 144,728 bytes of media per story | 2.03 GB | 4.06 GB | 6.09 GB |
| 400,000 bytes of media per story | 4.33 GB | 8.65 GB | 12.98 GB |

Allow separately for recovery journals, packaging and retained held and retired media. On Hetzner also budget the live data, temporary archive space and other services. One photo is a sizing scenario, and 50 releases a day is a workload assumption. Measure actual free disk, generation size and growth before committing to a storage allowance. The older eleven-copy estimate of 22–48 GB remains historical sizing evidence.
