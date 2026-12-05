# Dobrovinky project rules

- Work only within the assigned task and preserve the brief, plan and ledger. The hub owns LEDGER.md.
- Never commit or expose secrets, credentials or private keys.
- Do not copy reference-site code, assets, icons, branding or font files. Reference captures remain ignored and are never deployed.
- Owner decisions in plan section 3.1 take precedence over the brief where they differ.
- Read `SPEC.md` and `DECISIONS.md` for current requirements. Later explicit owner decisions supersede the original brief and plan.
- Report worker results in this format:

  RESULT T-xxx: done | partial | blocked  
  Changes: paths or none  
  Validation: commands and results or evidence  
  Findings: facts and sources  
  Risks: unverified points  
  Blockers / questions: or none

## Git and task completion — owner decision 2026-11-29

- The current local branch is `main`. Preserve the selected checkout/branch unless the hub assigns another; do not recreate the retired `codex/bootstrap` branch.

- Each agent commits its own finished, verified task; do not accumulate all work into a final project commit. Review corrections get separate commits.
- This checkout and Git index are shared. Request a commit window from the hub before staging; only one agent may stage/commit at a time. Continue independent file work while waiting.
- Stage explicit task paths and inspect the staged file list and diff. Never use `git add .`, `git add -A`, or `git commit -a`. If unrelated changes are staged, stop and coordinate; never reset another agent's index or files.
- Run the repository's secret/path checks and relevant task validation before committing. Do not bypass hooks or hide real findings with broad exclusions. Never commit credentials, private keys, local databases, reference captures, or research scratch.
- Include the task ID in the commit message and the commit SHA in the result report. If the commit is pending, report that explicitly rather than claiming the task is fully handed off.
- The hub may split older accumulated work into honest, focused checkpoints and coordinate shared dependency changes. Do not fabricate historical commits or authorship.
- D-042 authorizes pushing completed, verified work and substantial accepted checkpoints to the existing GitHub branch `dobrovinky/main`. The hub coordinates the push with the shared staging window and verifies that the remote advanced to the intended commit. Keep pushes fast-forward. Repository creation, visibility changes and deployment require separate owner instructions.

## Recording requirement changes

- `SPEC.md` holds current product requirements; `DECISIONS.md` records dated decisions and superseded rules.
- Update the relevant plan/backlog and an ADR when an architectural tradeoff changes. `LEDGER.md` remains the hub's record of completion, validation, blockers and commit references.
- Requirement changes must be recorded before later agents can accidentally restore an obsolete behavior. Preserve original evidence and identify what supersedes it.

## Owner UI decisions — 2026-11-28

- Work on the mobile experience only. Do not begin desktop implementation or desktop-specific testing without the owner's explicit permission. T-207 is deferred; its original prerequisite must not silently initiate desktop work.
- Do not render empty advertisement/house reservations or blank “Dobrovinky” blocks. Remove their reserved dimensions and gaps. Original reference ad geometry no longer requires empty space in this project.
- News cards show a headline and a visible article preview/perex. Preserve readable natural wrapping.
- No password requirement; do not restore the retired access gate.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
