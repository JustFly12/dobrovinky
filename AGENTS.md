# Dobrovinky project rules

- Work only within the assigned task and preserve the brief, plan and ledger. The hub owns LEDGER.md.
- Never commit or expose secrets, credentials or private keys.
- Do not copy reference-site code, assets, icons, branding or font files. Reference captures remain ignored and are never deployed.
- Owner decisions in plan section 3.1 take precedence over the brief where they differ.
- Report worker results in this format:

  RESULT T-xxx: done | partial | blocked  
  Changes: paths or none  
  Validation: commands and results or evidence  
  Findings: facts and sources  
  Risks: unverified points  
  Blockers / questions: or none

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
