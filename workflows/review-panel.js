// review-panel — engine for the /senior-code-review skill
// Fans out single-concern reviewer agents (each loads a charter file) over a diff,
// adversarially verifies every candidate, then dedups + ranks a capped report.
// Responsibilities:
//   - Scope the diff, PR intent, conventions; auto-select the reviewer panel
//   - One finder agent per selected reviewer (charter-driven, single concern)
//   - One independent skeptic verifier per candidate (skipped for cheap reviewers)
//   - Cross-reviewer dedup, severity ranking, capped structured report
export const meta = {
  name: 'review-panel',
  description: 'Panel code review — one charter-driven finder agent per concern, an independent verifier per candidate, then a deduped, severity-ranked report.',
  whenToUse: "Launched by the /senior-code-review skill. args: { reviewers: 'auto'|'all'|[names], target: '', effort: 'quick'|'standard'|'thorough', charterDir? }",
  phases: [
    { title: 'Scope', detail: 'Pin the diff command, changed files, PR intent, conventions; auto-select the panel' },
    { title: 'Review', detail: 'One finder agent per selected reviewer, streaming into verification' },
    { title: 'Verify', detail: 'One independent skeptic per candidate — CONFIRMED / PLAUSIBLE / REFUTED' },
    { title: 'Synthesize', detail: 'Cross-reviewer dedup, severity ranking, capped report' },
  ],
}

// ─── Args hardening ───
let A = args
if (typeof A === 'string') { try { A = JSON.parse(A) } catch (e) { A = { target: A } } }
if (!A || typeof A !== 'object' || Array.isArray(A)) A = {}
const TARGET = typeof A.target === 'string' ? A.target.trim() : ''
const EFFORT = ['quick', 'standard', 'thorough'].includes(A.effort) ? A.effort : 'standard'
const CHARTER_DIR = (typeof A.charterDir === 'string' && A.charterDir) ? A.charterDir.replace(/\/$/, '') : '/Users/god/ai/skills/senior-code-review/reviewers'

const EFFORT_PARAMS = {
  quick: { perReviewer: 4, maxFindings: 10 },
  standard: { perReviewer: 6, maxFindings: 20 },
  thorough: { perReviewer: 8, maxFindings: 30 },
}
const P = EFFORT_PARAMS[EFFORT]

// ─── Roster ───
// verify:false → findings skip the skeptic (cheap, low-severity, autofixable class).
// cheap:true   → finder runs at low reasoning effort.
// fires        → one-line trigger used by the Scope agent for auto-selection.
const ROSTER = {
  correctness: { verify: true, cheap: false, fires: 'always — any diff that changes logic' },
  security: { verify: true, cheap: false, fires: 'input handling, auth, network, file paths, deserialization, or anything user-reachable changed' },
  performance: { verify: true, cheap: false, fires: 'loops, queries, allocations, rendering, or hot-path code changed' },
  reuse: { verify: true, cheap: false, fires: 'new functions/helpers/utilities added that may already exist in the repo' },
  tests: { verify: true, cheap: false, fires: 'logic changed — do the tests actually cover the new branches' },
  contracts: { verify: true, cheap: false, fires: 'public API, exported signature, schema, wire format, or CLI surface changed' },
  style: { verify: false, cheap: true, fires: 'always cheap to run — naming, structure, convention adherence' },
  'error-handling': { verify: true, cheap: false, fires: 'always — any diff that touches failure paths, IO, or external calls' },
  concurrency: { verify: true, cheap: false, fires: 'threads, async, locks, shared mutable state, queues, or ordering-sensitive code changed' },
  'data-integrity': { verify: true, cheap: false, fires: 'schema migrations, backfills, destructive data ops, or persistence-format changes in the diff' },
  observability: { verify: true, cheap: true, fires: 'new failure modes or critical paths added — can this be debugged in prod' },
  dependencies: { verify: true, cheap: true, fires: 'package manifest or lockfile changed' },
  accessibility: { verify: true, cheap: false, fires: 'UI markup, components, styles, or interaction code changed' },
  privacy: { verify: true, cheap: false, fires: 'PII, user data, logging of user fields, retention, or consent-adjacent code changed' },
  'config-secrets': { verify: true, cheap: true, fires: 'config files, env handling, feature flags, or credentials-adjacent code changed' },
  docs: { verify: false, cheap: true, fires: 'behavior changed where docstrings/README/ADR/changelog make claims about it' },
  complexity: { verify: true, cheap: true, fires: 'substantial new code or restructuring — over-abstraction, dead code, coupling' },
  'scope-creep': { verify: true, cheap: true, fires: 'always — does the diff match its stated intent' },
}
const ROSTER_KEYS = Object.keys(ROSTER)
const rosterManifest = ROSTER_KEYS.map(k => '- ' + k + ': ' + ROSTER[k].fires).join('\n')

// Requested panel: 'auto' (scope agent selects), 'all', or explicit list.
let requested = A.reviewers
if (typeof requested === 'string') requested = requested.trim().toLowerCase()
const unknown = Array.isArray(requested) ? requested.filter(r => !ROSTER[r]) : []
const explicit = Array.isArray(requested) ? requested.filter(r => ROSTER[r]) : null
const MODE = explicit && explicit.length > 0 ? 'explicit' : (requested === 'all' ? 'all' : 'auto')
if (unknown.length > 0) log('Unknown reviewers ignored: ' + unknown.join(', '))

// ─── Schemas ───
const SCOPE_SCHEMA = {
  type: 'object', required: ['diffCommand', 'files', 'summary', 'selectedReviewers'],
  properties: {
    diffCommand: { type: 'string' },
    files: { type: 'array', items: { type: 'string' } },
    claudeMdFiles: { type: 'array', items: { type: 'string' } },
    summary: { type: 'string' },
    intent: { type: 'string', description: 'the stated intent of this change (PR description, commit messages) — verbatim or closely paraphrased' },
    conventions: { type: 'string' },
    selectedReviewers: { type: 'array', items: { enum: ROSTER_KEYS }, description: 'reviewers whose fires-when condition the diff meets' },
    selectionReasons: { type: 'string', description: 'one line per selected/skipped reviewer explaining why' },
  },
}
const CANDIDATES_SCHEMA = {
  type: 'object', required: ['candidates'],
  properties: {
    candidates: { type: 'array', items: {
      type: 'object', required: ['file', 'summary', 'failure_scenario', 'severity'],
      properties: {
        file: { type: 'string' },
        line: { type: 'number' },
        summary: { type: 'string' },
        failure_scenario: { type: 'string', description: 'the concrete user-visible or operator-visible consequence, not an intermediate state' },
        severity: { enum: ['critical', 'high', 'medium', 'low'] },
        autofix: { type: 'string', description: 'for mechanical findings only: the exact suggested replacement' },
      },
    }},
  },
}
const VERDICT_SCHEMA = {
  type: 'object', required: ['verdict', 'evidence'],
  properties: {
    verdict: { enum: ['CONFIRMED', 'PLAUSIBLE', 'REFUTED'] },
    evidence: { type: 'string', description: 'quote or cite the exact line(s) that confirm or refute' },
    severity: { enum: ['critical', 'high', 'medium', 'low'], description: 'corrected severity, if the finder over- or under-stated it' },
  },
}
const REPORT_SCHEMA = {
  type: 'object', required: ['summary', 'decisions'],
  properties: {
    summary: { type: 'string' },
    decisions: { type: 'array', items: {
      type: 'object', required: ['index'],
      properties: {
        index: { type: 'number', description: 'the [i] label of a finding to keep' },
        merge: { type: 'array', items: { type: 'number' }, description: '[i] labels describing the same root cause, folded into this one' },
      },
    }},
  },
}

// ─── Phase: Scope ───
phase('Scope')
const scope = await agent(
  'Establish the scope of a code review.\n\n' +
  (TARGET
    ? 'Review target / instructions (verbatim from the user): "' + TARGET + '". If it names a PR number, branch, ref range, or file path, build the matching git diff command; if it is a free-form instruction, honor any scope restriction and start from the current branch diff (git diff @{upstream}...HEAD, falling back to git diff main...HEAD or git diff HEAD~1) for whatever it does not narrow.\n'
    : 'No explicit target — review the current branch: prefer git diff @{upstream}...HEAD (fall back to git diff main...HEAD or git diff HEAD~1); if there are uncommitted changes also include git diff HEAD.\n') +
  '\n1. Determine the exact diff command(s) and run them to confirm a non-empty diff.\n' +
  '2. List the changed files.\n' +
  '3. Summarize what changed in one paragraph.\n' +
  '4. Recover the STATED INTENT of the change: check gh pr view (if a PR exists), commit messages on the branch, or any linked issue. Return it in the intent field — a scope-creep reviewer will compare the diff against it.\n' +
  '5. List applicable CLAUDE.md files (~/.claude/CLAUDE.md, repo-root CLAUDE.md, any CLAUDE.md/CLAUDE.local.md in an ancestor directory of a changed file). Read each that exists and note conventions a reviewer should know.\n' +
  '6. PANEL SELECTION: from this roster of single-concern reviewers, return in selectedReviewers every reviewer whose fires-when condition this diff plausibly meets. When in doubt, include it — an empty finder run is cheap; a missed concern is not.\n\n' +
  rosterManifest + '\n\n' +
  'Return diffCommand exactly as a reviewer should run it. Structured output only.',
  { label: 'scope', schema: SCOPE_SCHEMA }
)
if (!scope) return { error: 'Scope agent returned no result — cannot establish the review scope.', stats: { finders: 0, candidates: 0, verified: 0 } }
if (!scope.files || scope.files.length === 0) {
  return { effort: EFFORT, target: TARGET || undefined, summary: 'No changes found to review.', findings: [], stats: { finders: 0, candidates: 0, verified: 0 } }
}

// Resolve the panel.
let panel
if (MODE === 'explicit') panel = explicit
else if (MODE === 'all') panel = ROSTER_KEYS.slice()
else {
  panel = (scope.selectedReviewers || []).filter(r => ROSTER[r])
  if (panel.length === 0) panel = ['correctness', 'error-handling', 'scope-creep']
}
const skipped = ROSTER_KEYS.filter(k => !panel.includes(k))
log(EFFORT + ' review: ' + scope.files.length + ' files, panel of ' + panel.length + ' — ' + panel.join(', '))

const claudeMdFiles = scope.claudeMdFiles || []
const SCOPE_BLOCK =
  '## Review scope\n' +
  'Diff command: ' + scope.diffCommand + '\n' +
  'Changed files (' + scope.files.length + '):\n' + scope.files.map(f => '  - ' + f).join('\n') + '\n' +
  'Applicable CLAUDE.md files: ' + (claudeMdFiles.length > 0 ? claudeMdFiles.join(', ') : '(none)') + '\n\n' +
  '## What changed\n' + scope.summary + '\n\n' +
  '## Stated intent of the change\n' + (scope.intent || '(none recovered)') + '\n\n' +
  '## Conventions\n' + (scope.conventions || '(none noted)') + '\n' +
  (TARGET
    ? '\n## User instructions (verbatim)\n' + TARGET + '\nHonor any scope restrictions or focus areas stated above — they take precedence over your charter’s default breadth. Do not surface findings the instructions ask to skip.\n'
    : '')

// ─── Prompts ───
const FINDER_PROMPT = name =>
  '## Single-concern reviewer: ' + name + '\n\n' +
  'FIRST, read your charter: ' + CHARTER_DIR + '/' + name + '.md — it defines your one concern, what to look for, and what to IGNORE (other reviewers own everything outside your charter; do not duplicate their work).\n\n' +
  SCOPE_BLOCK + '\n' +
  'Run the diff command above and review ONLY through your charter’s lens. ' +
  'Surface up to ' + P.perReviewer + ' candidate findings, each with file, line, a one-line summary, a severity, and a concrete failure_scenario — the user- or operator-visible consequence, not an intermediate state. ' +
  'Pass every candidate with a nameable failure scenario through — do not silently drop half-believed candidates; an independent verifier judges them next. ' +
  'If nothing in the diff falls under your charter, return an empty list — do not pad.\n\n' +
  'Structured output only.'

const VERIFIER_PROMPT = c =>
  '## Code-review verifier (independent skeptic)\n\n' +
  SCOPE_BLOCK + '\n' +
  '## Candidate finding (from the ' + c.reviewer + ' reviewer)\n' +
  'File: ' + c.file + (c.line != null ? ':' + c.line : '') + '\n' +
  'Severity claimed: ' + c.severity + '\n' +
  'Summary: ' + c.summary + '\n' +
  'Failure scenario: ' + c.failure_scenario + '\n\n' +
  'Your job is to REFUTE this finding if you can. Run the diff command, read the relevant file(s) and surrounding code, and return exactly one verdict:\n\n' +
  '- CONFIRMED — you independently reproduced the reasoning against the actual code; the failure scenario holds as described.\n' +
  '- PLAUSIBLE — you could not fully confirm it, but concrete evidence remains after honest attempts to refute; worth a human look.\n' +
  '- REFUTED — the claimed failure cannot happen: guarded elsewhere, dead path, misread code, or the scenario is not actually user-visible. Say exactly why.\n\n' +
  'Default to REFUTED when the evidence is thin — a plausible-sounding finding you cannot ground in the code is noise, not signal. ' +
  'If the finding is real but the severity is over- or under-stated, correct it in the severity field.\n\n' +
  'Structured output only. Evidence must quote or cite the relevant line(s).'

// ─── Find → Verify pipeline (no barrier — each reviewer's candidates verify as they land) ───
let candidatesSeen = 0
function verifyCandidate(c) {
  const short = (c.file || '').split('/').pop()
  return agent(VERIFIER_PROMPT(c), { label: 'verify:' + short, phase: 'Verify', schema: VERDICT_SCHEMA, effort: 'high' })
    .then(v => (v ? { ...c, verdict: v.verdict, evidence: v.evidence, severity: v.severity || c.severity } : null))
}

const reviewerResults = await pipeline(
  panel,
  name => agent(FINDER_PROMPT(name), {
    label: 'find:' + name, phase: 'Review', schema: CANDIDATES_SCHEMA,
    effort: ROSTER[name].cheap ? 'low' : undefined,
  }).then(r => {
    const candidates = (r && Array.isArray(r.candidates) ? r.candidates : []).slice(0, P.perReviewer)
    log(name + ': ' + candidates.length + ' candidates')
    return { name, candidates }
  }),
  result => {
    candidatesSeen += result.candidates.length
    const tagged = result.candidates.map(c => ({ ...c, reviewer: result.name }))
    if (!ROSTER[result.name].verify) {
      // Cheap class (style, docs): skip the skeptic; cap severity at low.
      return tagged.map(c => ({ ...c, verdict: 'UNVERIFIED', severity: 'low', evidence: '(cheap-class finding — not adversarially verified)' }))
    }
    return parallel(tagged.map(c => () => verifyCandidate(c)))
  }
)

let verified = reviewerResults.flat().filter(Boolean)
const surviving = verified.filter(c => c.verdict !== 'REFUTED')
const refuted = verified.filter(c => c.verdict === 'REFUTED')
log('Verify done: ' + verified.length + ' candidates → ' + surviving.length + ' kept, ' + refuted.length + ' refuted')

const stats = {
  effort: EFFORT, mode: MODE,
  panel: panel.length, finders: panel.length,
  candidates: candidatesSeen, verified: verified.length, refuted: refuted.length,
}

if (surviving.length === 0) {
  return {
    effort: EFFORT, target: TARGET || undefined, panel, skipped,
    summary: 'No findings survived verification across a panel of ' + panel.length + ' reviewers.',
    findings: [], stats,
  }
}

// ─── Synthesize: cross-reviewer dedup, severity rank, cap ───
phase('Synthesize')
const SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3 }
const rank = c => (SEV_RANK[c.severity] != null ? SEV_RANK[c.severity] : 3) * 10 + (c.verdict === 'CONFIRMED' ? 0 : c.verdict === 'PLAUSIBLE' ? 1 : 2)
const ranked = surviving.slice().sort((a, b) => rank(a) - rank(b))
const block = ranked.map((c, i) =>
  '### [' + i + '] ' + c.file + (c.line != null ? ':' + c.line : '') + ' (' + c.reviewer + ', ' + c.severity + ', ' + c.verdict + ')\n' +
  c.summary + '\nFailure scenario: ' + c.failure_scenario + '\nEvidence: ' + String(c.evidence || '').slice(0, 500) + '\n'
).join('\n')

const report = await agent(
  '## Synthesis: final panel-review report\n\n' +
  ranked.length + ' findings survived, from ' + panel.length + ' single-concern reviewers. Different reviewers often flag the SAME underlying defect through different lenses (e.g. correctness and error-handling both hit one unguarded call) — fold those together. Findings are numbered [0]-[' + (ranked.length - 1) + '] below.\n\n' +
  block + '\n' +
  '## Instructions\n' +
  'Return decisions BY INDEX — never re-emit finding text.\n' +
  '1. One decision per distinct root cause; fold same-root-cause findings into its merge array.\n' +
  '2. Order most-severe first (critical > high > medium > low; CONFIRMED above PLAUSIBLE within a tier; UNVERIFIED cheap-class findings last).\n' +
  '3. Keep at most ' + P.maxFindings + ' decisions; omit the least severe beyond the cap.\n' +
  '4. Write a 2-3 sentence summary of the review as a whole.\n\n' +
  'Structured output only.',
  { label: 'synthesize', schema: REPORT_SCHEMA }
)

// Assembler: synthesizer chooses representatives by index; we never lose verified
// findings while there is room under the cap, and we escalate the verdict label
// when a merged member was CONFIRMED.
const decisions = report && Array.isArray(report.decisions) ? report.decisions : []
const valid = i => Number.isInteger(i) && i >= 0 && i < ranked.length
const loc = c => c.file + (c.line != null ? ':' + c.line : '')
const seen = new Set()
const claim = i => (valid(i) && !seen.has(i) ? (seen.add(i), true) : false)
const findings = []
for (const d of decisions) {
  if (findings.length >= P.maxFindings) break
  if (!claim(d.index)) continue
  const c = ranked[d.index]
  const merged = (Array.isArray(d.merge) ? d.merge : []).filter(claim).map(i => ranked[i])
  const verdict = merged.some(m => m.verdict === 'CONFIRMED') ? 'CONFIRMED' : c.verdict
  const also = merged.length > 0 ? ' [same root cause also flagged at: ' + merged.map(loc).join(', ') + ']' : ''
  findings.push({ reviewer: c.reviewer, file: c.file, line: c.line, severity: c.severity, verdict, summary: c.summary + also, failure_scenario: c.failure_scenario, autofix: c.autofix })
}
const usedDecisions = findings.length > 0
let backfilled = 0
for (let i = 0; i < ranked.length && findings.length < P.maxFindings; i++) {
  if (seen.has(i)) continue
  const c = ranked[i]
  findings.push({ reviewer: c.reviewer, file: c.file, line: c.line, severity: c.severity, verdict: c.verdict, summary: c.summary, failure_scenario: c.failure_scenario, autofix: c.autofix })
  backfilled++
}
if (ranked.length > P.maxFindings) log('Cap: reporting ' + findings.length + ' of ' + ranked.length + ' surviving findings (' + EFFORT + ' cap = ' + P.maxFindings + ')')

const summary = usedDecisions && report
  ? report.summary + (backfilled > 0 ? ' (' + backfilled + ' additional verified finding' + (backfilled === 1 ? '' : 's') + ' appended unmerged.)' : '')
  : 'Synthesis was skipped or unusable — returning verified findings ranked, unmerged.'

return {
  effort: EFFORT,
  target: TARGET || undefined,
  panel,
  skipped,
  selectionReasons: MODE === 'auto' ? scope.selectionReasons : undefined,
  summary,
  findings,
  refuted: refuted.map(c => ({ reviewer: c.reviewer, file: c.file, line: c.line, summary: c.summary })),
  stats: { ...stats, reported: findings.length, capDropped: Math.max(0, ranked.length - findings.length) },
}
