# Publish on Vercel from an outbound worker and one transactional database

On 2026-11-28 we selected Vercel Hobby for the mobile reader, hosted Turso **libSQL** for publication and an isolated Node process on the existing Hetzner machine for ingestion, after G4. The worker prepares media locally and stores five immutable renditions in Cloudflare R2 Standard, served anonymously through a bounded read-only image handler. This preserves local SQLite compatibility, avoids putting durable files or paid inference in a Vercel invocation, and accommodates the upload rate that exceeds Blob Hobby. [Provider evidence and alternatives](../architecture/capacity.md)

## Consequences

The worker owns every editorial write, publishes read-only projections in the same database transaction as the article, and keeps working credentials outside the website. The additional object-delivery handler makes a purchased domain unnecessary and bounds the R2 origin reads that strangers could generate. The design requires independent account checks and restore evidence before deployment. [Publication contract](../architecture/schema.md) · [Delivery and recovery](../architecture/contracts.md)
