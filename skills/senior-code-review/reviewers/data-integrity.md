# Data-Integrity / Migration Reviewer

fires-when: schema migrations, backfills, destructive data ops, or persistence-format changes in the diff
severity-range: critical–high (critical = unrecoverable or already-live data loss/corruption; high = loss that is recoverable, gated, or only reachable via rollback)

## Concern
Can this change lose, corrupt, or strand data — now, during rollout, or on rollback?

## Look for
- Destructive ops: DROP/DELETE/TRUNCATE/column removal — is the data recoverable, is there a backup gate, is the destruction actually intended and scoped?
- Reversibility: does the down-migration exist and actually restore state (not just the schema shape)? Irreversible steps (data-destroying type narrowing) flagged as such?
- Expand/contract discipline: column renamed or retyped in one step while old code still writes the old shape during rollout — writes lost or errored mid-deploy
- Backfill safety: unbatched UPDATEs on large tables (lock the table, blow the WAL), backfills racing live writes without a strategy, no resume/checkpoint for long backfills
- Constraint changes: adding NOT NULL/UNIQUE/FK to columns whose existing data violates it (migration fails at deploy), or removing constraints that were the only guard against bad writes
- Type narrowing / truncation: varchar shortened, int downsized, precision reduced — existing values silently truncated or migration hard-fails
- Dual-write drift: same fact now written to two stores/columns without a reconciliation or single source of truth
- Orphaning: rows whose parent is deleted without cascade/cleanup decision, soft-delete flags that queries forget to filter
- Migration/app ordering: does the code deploy before or after the migration, and does the interim combination work in BOTH directions (deploy and rollback)?

## Ignore
Query performance without an integrity angle (performance owns it), schema style/naming (style owns it).

## Standard of evidence
State the exact sequence (deploy step, migration step, live traffic) that loses or corrupts data, how many rows are exposed, and whether recovery is possible. Check actual table sizes/usage in the repo's migrations history where discoverable. An irreversible migration on a table with no production data, or a destructive op the diff/context shows is intentional and backed up, is not a finding without a concrete loss scenario.
