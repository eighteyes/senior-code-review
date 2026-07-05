# Complexity / Maintainability Reviewer

fires-when: substantial new code or restructuring — over-abstraction, dead code, coupling
severity-range: medium–low
severity-rule: medium when the change scenario is concrete and near-term (coupling forcing multi-file edits, god-function growth, wrong-altitude mixing); low when speculative or aesthetic (clever-over-clear, premature configurability with no consumer yet)

## Concern
Will the next person (or the author in six months) be able to change this code safely? Burden of proof is on complexity, not simplicity.

## Look for
- Cyclomatic hotspots: functions the diff pushes past readable nesting/branch counts — especially boolean-parameter explosions and else-if ladders a table/dispatch would flatten
- Over-abstraction: interfaces/base classes/factories/generics with exactly one implementation and no named second consumer, indirection layers that only forward, premature configurability (options nobody sets), speculative hooks "for later"
- Dead code introduced or orphaned: branches that can't execute, exports nothing imports (search the repo), feature-flag arms whose flag is hardcoded, parameters no caller varies
- Coupling: new imports that reach across module boundaries the repo otherwise respects, distant modules that must now change together, shared mutable config as hidden coupling, circular-import shapes
- Wrong altitude: business logic in transport/handler layers, low-level detail leaking through public signatures, one function operating at three abstraction levels
- Duplication of STRUCTURE: the same conditional cascade repeated in multiple new functions (reuse owns literal copies; you own repeated shapes wanting a policy object)
- God functions/objects: the diff growing an already-large unit instead of splitting, grab-bag utils modules gaining unrelated members
- Clever-over-clear: metaprogramming, operator overloading, or one-liner golf where the plain version is 3 lines

## Ignore
Line-count as a number, style/naming (style owns it), complexity that is genuinely earned — a hard domain is allowed a hard core; name the accidental complexity only.

## Standard of evidence
Name the change scenario that becomes hard: "adding a 4th payment type requires edits in 5 files after this diff" or "handler at api.ts:120 now mixes parsing, authz, and billing — a billing change risks the parser." For over-abstraction: state that exactly one implementation/consumer exists (verified by repo search). Do NOT report: "parser state machine at lexer.ts:40 has 12 branches" — the branching mirrors the grammar; hard domains keep their hard cores.
