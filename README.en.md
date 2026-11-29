# EasyMode

[简体中文](./README.md) | [繁體中文](./README.zh-Hant.md) | **English**

A beginner-friendly skin for Decent espresso machines (manifest id `easy-mode`): pick a drink from a cover flow and brew with the group-head physical button — no parameter knowledge required.

## Features

- Cover-flow drink picker: swipe horizontally; once the centered card settles, the recipe syncs to the machine, and brewing starts from the group-head physical button — there is no on-screen "start" button
- Three-step drink wizard: basics → recipe parameters and basket → profile selection, with multilingual drink content
- Free creation: a structured multi-stage editor for real DE1 v2 profiles, plus profile library management
- Shot history: real shot records with an interactive chart, stage reports, and sharing
- Hot water, steam, and group-head flush parameter settings, plus water-level display
- System settings and a two-second hold-to-sleep; UI in Simplified Chinese, Traditional Chinese, and English

## Runtime host and boundaries

EasyMode is a web skin that runs inside the official Decaid App (a Flutter host) and talks to the DE1 machine and Bluetooth devices through the host's REST and WebSocket APIs. This project does not modify the official Decaid App, nor does it treat installing plugins as a product requirement.

This repository is self-contained: cloning, building, and testing do not require any sibling repositories.

## Development

Requires Node 22 and npm.

```bash
git clone https://github.com/xiaoyu830411/decaid-skin.git
cd decaid-skin
npm ci               # clean install from package-lock (same as CI)
npm run dev          # browser dev preview
npm test             # vitest single run (TDD red-green-refactor)
npm run test:watch   # vitest watch mode
npm run typecheck    # tsc --noEmit
npm run build        # tsc --noEmit + vite build → dist/ (with legacy output for old WebViews)
npm run preview      # preview the built dist/ locally
```

## Build output and installing into Decaid

`npm run build` outputs `dist/`. Two existing installation methods:

1. **Live-edit**: Decaid Settings → "Live-edit from folder..." pointing at `dist/` (changes visible immediately)
2. **ZIP install**: from inside `dist/`, zip its contents (with `manifest.json` at the ZIP root), then Decaid → Launcher → Skins → Install skin → choose the ZIP

## Testing, build, and CI

- Tests: vitest + jsdom + Testing Library; strict TDD red-green-refactor, all green before any commit.
- Build: `npm run build` (type check + Vite production build, including legacy output).
- CI: GitHub Actions (`.github/workflows/build.yml`) runs `npm ci`, `npm test`, and `npm run build` on pushes to main and on pull requests, and packages `dist/` as an `easy-mode.zip` artifact.
- Verification status: automated tests and isolated browser HTTP/WebSocket fixture checks have been run. The maintainer reports one real-device review round of the current feature set; this is not coverage of every device or scenario. Decaid `simulate=1` sessions, real phone QR-code scans, and LAN downloads have not been separately confirmed. Each release package requires separate approval bound to its commit and SHA-256.

## Documentation

- Design consensus: [docs/DESIGN.md](./docs/DESIGN.md)
- Page-by-page implementation plan: [docs/IMPLEMENTATION-PLAN.md](./docs/IMPLEMENTATION-PLAN.md)
- Domain glossary: [CONTEXT.md](./CONTEXT.md)
- Architecture decision records: [docs/adr/](./docs/adr/)
- AI collaboration guidelines: [AGENTS.md](./AGENTS.md)

Note: DESIGN, IMPLEMENTATION-PLAN, CONTEXT, and the ADRs are currently written in Chinese only and have not been translated.

## License

This project is released under the [MIT License](./LICENSE). Installation packages also include `LICENSE` and `THIRD_PARTY_NOTICES.md`.

## AI-assisted development

This project is developed with AI assistance. To continue with Claude Code, Codex, Copilot, or another AI tool:

1. Open this repository in the tool and explicitly ask it to read [AGENTS.md](./AGENTS.md) first; that file is the tool-neutral source of truth for contributors.
2. Have it read `CONTEXT.md`, `docs/DESIGN.md`, `docs/IMPLEMENTATION-PLAN.md`, and relevant ADRs as needed, then agree on the change scope and public test seams.
3. Give it one clearly bounded task at a time. Require TDD, real test output, and an honest distinction between fixture and real-device verification; authorize commits or pushes only after your review.

### Suggested project kickoff prompt

Copy the following into a new AI session with this repository open, then replace the task placeholder on the last line:

```text
You are taking over the EasyMode (decaid-skin) repository. Do not change source code or documentation yet. Start in this order:

1. Read AGENTS.md as the single collaboration baseline, then read README.md, CONTEXT.md, docs/DESIGN.md, docs/IMPLEMENTATION-PLAN.md, and the relevant decisions in docs/adr/ as needed.
2. Check the current branch, worktree, and available scripts without disturbing existing changes. Set up Node 22 and dependencies as described in the README, then run npm test and npm run typecheck to establish a baseline. If either fails, report the actual output; never describe it as passing.
3. Restate this task and propose the change scope, public test seams, and implementation steps. Ask me about alternatives or missing requirements first; wait for my confirmation before implementing.
4. Work in one clearly bounded vertical slice at a time. Write a failing test at the public seam first, then make the minimal implementation pass. Validate all external data, keep leveled logs on critical paths, and never swallow errors silently. If the task includes pages, send each completed page for my review before continuing.
5. When finished, run the relevant tests, the full npm test suite, npm run typecheck, and npm run build. Report actual results and unverified scope; never present fixtures or simulators as real-device verification.
6. Send the result for my review. Commit only after I explicitly approve the review or authorize a commit; do not push, create tags, or publish a Release without separate authorization.

[TASK: Replace this with one clearly bounded task]
```
