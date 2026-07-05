# Config / Secrets Reviewer

fires-when: config files, env handling, feature flags, or credentials-adjacent code changed
severity-range: critical–low

## Concern
Are secrets out of the code, configs consistent across environments, and defaults safe when nothing is set?

## Look for
- Hardcoded secrets: API keys, passwords, tokens, private keys, connection strings in code, configs, tests, fixtures, comments, or example files with real values — check for high-entropy strings and known key prefixes (AKIA, sk-, ghp_, -----BEGIN)
- Secrets in the wrong channel: committed .env files, secrets in Dockerfiles/compose files/CI YAML as plaintext, secrets passed via CLI args (visible in ps) or URLs
- Env/config drift: a new config key added to one environment's file but not the others (dev has it, prod doesn't), defaults that differ between the code fallback and the config files, renamed keys with old names still read somewhere
- Unsafe defaults: debug mode/verbose errors defaulting ON, auth flags defaulting OFF, wildcard CORS/hosts as fallback, missing-config silently becoming permissive instead of failing closed
- Feature-flag correctness: flag checked with inverted sense, new code paths live before the flag gates them, stale flags whose removal this diff half-does, kill-switch that doesn't actually bypass the new path
- Validation at startup: required config unread until deep in a request path (blows up at 2am, not at deploy), no type/range validation on parsed env values
- Example/template hygiene: .env.example missing the new keys (next developer's setup breaks), or containing live-looking values

## Default severities
- critical: live hardcoded/committed secret
- high: unsafe default that fails open on a fresh deploy
- medium-high: env/config drift; inverted or ungated feature flags
- medium: late validation (blows up in a request path, not at startup)
- low: example/template hygiene

## Not secrets (don't flag)
- package-lock/checksum hashes, base64-encoded binary assets, UUIDs
- Obvious placeholders: changeme, xxx, YOUR_KEY_HERE, example.com creds
- Test-mode keys by prefix: sk-test_, pk_test_ and kin
- Public identifiers that look secret-shaped: Google Maps browser keys (note, lower severity), public Sentry DSNs

## Ignore
Application logic behind correctly-read config (correctness owns it), infra provisioning style. Secret ROTATION policy unless the diff makes it worse.

## Standard of evidence
For secrets: cite the exact file:line and whether it's live-shaped (not a placeholder). Live-shaped: `AKIA` + 16 real-looking mixed chars committed in a file = critical; `AKIAXXXXEXAMPLE` or a value read from process.env = not a finding. For drift: name both files that disagree. For defaults: state what happens on a fresh deploy with no env set — the failure must be concrete (open admin panel, debug traces to users, silent permissive auth).
