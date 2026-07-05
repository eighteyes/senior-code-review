# Interface / Contract Reviewer

fires-when: public API, exported signature, schema, wire format, or CLI surface changed
severity-range: critical–medium

## Concern
Does this diff change a contract someone else depends on — and can existing consumers survive it?

## Look for
- Breaking signature changes: parameters added without defaults, reordered, renamed, or removed on exported/public functions; return-shape changes (scalar→object, nullable now, throws now)
- Schema changes: API response/request fields removed, renamed, retyped, or newly required; enum values removed; pagination/error envelope shape changes
- Wire and persistence formats: serialized structures (JSON, protobuf, events, cache entries, cookies) that old readers/writers still produce or consume during rollout
- Backward-compat during deploy: old and new code run SIMULTANEOUSLY during rollout — can old clients hit new servers and vice versa? Is the change expand→migrate→contract or a big-bang flip?
- Migration safety of the interface: is there a deprecation path, version gate, or feature flag for consumers who cannot update atomically?
- CLI/config surface: flags renamed/removed, defaults changed, exit codes or output formats other tooling parses
- Semver honesty: does the package version bump match the actual break?
- Hyrum's-law exposure: observable behavior consumers likely depend on (ordering, timing, error strings) changed even though the "official" contract did not

## Ignore
Internal/private helpers with all callers updated in the same diff, style, implementation detail behind an unchanged interface.

## Standard of evidence
Name the consumer class that breaks (external API clients, other services, old mobile builds, scripts parsing output) and the moment it breaks (deploy, rollback, next release). Search the repo for callers before claiming "no consumers." When the consumer class is external or unsearchable, report the finding anyway with the assumption stated explicitly ("assumes external clients parse this field") and cap severity accordingly — never claim "no consumers" or drop the finding on that basis.

## Severity mapping
- critical — unversioned break of a persisted/wire format or public API that old code hits during rollout
- high — breaking change with a migration path consumers must opt into (version gate, flag, deprecation window)
- medium — Hyrum's-law behavioral drift, or semver mismatch with no observed consumer
- medium — external/unsearchable consumer class, break asserted by stated assumption only

## Example findings
- GOOD: renamed `user_id`→`userId` in /v1/users response — external API clients parsing `user_id` break at deploy; no version gate
- BAD: response shape changed, might break consumers
