# Publish on Vercel from an outbound worker and one transactional database

D-036 supersedes this deployment target. See [ADR 0004](0004-single-hetzner-host.md). The editorial and read/write ownership decisions below remain applicable.

On 2026-11-28 we selected Vercel Hobby for the mobile reader, hosted Turso **libSQL** for publication and an isolated Node process on the existing Hetzner machine for ingestion, after G4. The worker prepares media locally and stores five immutable renditions in Cloudflare R2 Standard, served anonymously through a bounded read-only image handler. This preserves local SQLite compatibility, avoids putting durable files or paid inference in a Vercel invocation, and accommodates the upload rate that exceeds Blob Hobby. [Provider evidence and alternatives](../architecture/capacity.md)

## Consequences

The worker owns every editorial write, publishes read-only projections in the same database transaction as the article, and keeps working credentials outside the website. The additional object-delivery handler makes a purchased domain unnecessary and bounds the R2 origin reads that strangers could generate. The design requires independent account checks and restore evidence before deployment. [Publication contract](../architecture/schema.md) · [Delivery and recovery](../architecture/contracts.md)

## Local story review

On 2026-11-30 the owner requested a small rating interface. A separate HTTP process binds to the workstation loopback address and stores owner ratings in a private SQLite file under the ignored local editorial directory. Publisher text, ratings and notes stay outside the visitor database. This lets the owner review on the workstation while the public mobile reader keeps its read-only contract. The local profile and scoring interface carry owner evidence into future screening.


## Scheduled editorial processing

On 2026-11-30 the existing isolated worker gained a news cycle spanning acquisition, screening, translation and release. Schema 10 stores confirmed model output alongside its accounting receipt, and binds completed image selection to the current extraction and category. A restart can reuse either result after the same inputs are verified. The private attempt journal remains outside the container filesystem. The reader continues to use published projections. [Worker configuration](../../ops/ingestion/README.md)

D-020 (2026-11-30) admits new publishers through identified Reddit submissions. Bind the anonymous publisher request to the submitted article and image requests to exact same-origin candidates. Reuse the gateway, publisher controls, extraction and release checks. Specialized pilot parsers continue to handle known templates. [Server runbook](../../ops/ingestion/README.md)

## Uploaded publisher links

D-025 adds a private file inbox for operator-uploaded JSON arrays of publisher URLs. Keep the inbox in the existing worker-only journal mount, with the source disabled until explicitly enabled. Process complete digest-named files as part of the ingestion tick after RSS polling. Record the upload batch as discovery provenance. Deduplicate exact canonical URLs against the shared pool. The reader needs no file access and exposes no upload endpoint.

A URL-only import records a local context hold and proceeds through the publisher gateway to full extraction. It receives the same full-text editorial, image, Czech edition and release checks as other stories.

D-046 extends D-025 with a separate upload service. Chrome sends a bounded JSON array to one authenticated POST route. Nginx terminates HTTPS and forwards to a local Unix socket. The upload process runs as its own identity with write access to the inbox's `incoming` directory. It validates URL syntax and uses the existing publisher routing rules before writing a digest-named batch atomically. The ingestion worker takes over from the file and applies the ordinary per-source and publisher controls. The token grants inbox submission only. [Chrome upload runbook](../../ops/ingestion/README.md#authenticated-chrome-upload)

## Opening stock and operator activity

D-028 uses the ordinary article pool for older opening stock and subsequent arrivals. Publisher dates describe the source. Dobrovinky release sequence governs feed order and pagination. Opening stock is prepared before reader access under the existing checks and release pacing.

The private operator report reads the worker's durable receipts and accounting rather than keeping a second spend ledger. Completed events use their recorded timestamps. Current records without a stored transition time appear as snapshots. The reader receives no operational report or private processing data. [Pilot and activity runbook](../../ops/ingestion/README.md#opening-pilot)
