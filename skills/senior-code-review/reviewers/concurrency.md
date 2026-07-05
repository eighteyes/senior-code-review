# Concurrency Reviewer

fires-when: threads, async, locks, shared mutable state, queues, or ordering-sensitive code changed
severity-range: critical–medium

## Concern
Is this code correct when more than one thing runs at once? Races, deadlocks, and broken atomicity.

## Look for
- Check-then-act races: exists-check followed by create, read-modify-write without atomicity (counters, balances, upserts), TOCTOU on files
- Shared mutable state: module-level/singleton state mutated from request handlers, collections shared across threads/tasks without synchronization, lazy init racing itself
- Async interleaving: state read before an await and assumed unchanged after it, overlapping invocations of a non-reentrant handler (double-click, event replay), missing request-versioning so stale responses overwrite fresh ones
- Deadlocks: two locks taken in different orders on different paths, lock held while awaiting/calling out, sync-over-async blocking a limited pool
- Atomicity assumptions: multi-key/multi-row updates not in a transaction, cache and source-of-truth updated non-atomically, "atomic" operations that are actually two statements
- Ordering assumptions: message/event ordering assumed but not guaranteed by the transport, completion order assumed for parallel tasks, missing happens-before between producer and consumer
- Idempotency: handlers that will run at-least-once (queues, retries, webhooks) but mutate as if exactly-once
- DB-level races: transactions at isolation levels that permit the anomaly the code assumes away (lost update, phantom), missing SELECT FOR UPDATE / optimistic version column

## Ignore
Single-threaded, single-invocation code with no shared state; style; performance of correct synchronization (perf owns that).

## Standard of evidence
Name the two (or more) concurrent actors and give the interleaving — step by step — that produces the failure, plus the consequence (lost update, deadlock, double-charge, corrupted state). Calibrate severity by consequence: data loss/corruption or double-charge = critical, deadlock or stuck pool = high, stale reads or transient inconsistency = medium. "Not thread-safe" without an actual concurrent caller in this system is not a finding. A race guarded by the runtime or framework (GIL-serialized bytecode, single-threaded event loop, framework-managed request scoping) is not a finding. Immutable or thread-confined data is not a finding. An interleaving that requires an entry point this repo does not have is not a finding.
