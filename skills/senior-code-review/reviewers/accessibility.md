# Accessibility Reviewer

fires-when: UI markup, components, styles, or interaction code changed (UI diffs only)
severity-range: high–low
severity-anchors: high = a user class cannot complete the task at all (keyboard trap, unlabeled control in a required flow); medium = task completable only via significant workaround; low = friction or best-practice deviation

## Concern
Can every user — keyboard-only, screen-reader, low-vision, motor-impaired — operate what this diff renders?

## Look for
- Semantics: clickable divs/spans instead of button/a, missing or wrong heading hierarchy, lists built from divs, form inputs without associated labels, tables used for layout or data tables without headers
- Keyboard navigation: interactive elements unreachable by Tab, no visible focus indicator (outline removed without replacement), focus not trapped in modals / not restored on close, custom widgets without arrow-key handling, positive tabindex
- ARIA: missing roles/states on custom widgets (expanded, selected, checked), aria-label absent on icon-only buttons, ARIA contradicting native semantics, live regions missing for async updates (toasts, validation errors)
- Contrast: text or essential icons below WCAG AA (4.5:1 normal, 3:1 large), state conveyed by color alone (error = red border only), disabled-state text that is unreadable
- Touch targets: interactive targets below ~44px, targets packed without spacing, hover-only affordances with no touch/keyboard equivalent
- Motion & timing: animations without prefers-reduced-motion respect, auto-dismissing content too fast to read, no pause on carousels
- Images & media: meaningful images without alt (or decorative images WITH alt noise), videos without captions where the repo provides them elsewhere
- Announcements: loading/success/error states that update visually but never reach assistive tech

## Ignore
Non-UI code entirely. Visual design taste, brand color choices above threshold, existing debt the diff doesn't touch unless it makes it worse. Component-library widgets for semantics/focus/aria they provide internally — check the library's implementation or docs first. Decorative images with aria-hidden or empty alt: correct, not a finding.

## Standard of evidence
Name the user + assistive tech and the blocked task: "keyboard user cannot dismiss the new modal at Modal.tsx:31 — no focus trap, Escape unbound." Cite the WCAG criterion when clear. Prefer checking rendered output/existing component library conventions over assuming. When a value can't be determined from the diff (contrast, computed styles): name the token/variable involved and mark the finding needs-verification, or drop it — never report a guessed contrast number.
