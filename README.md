# Claude Code skills

A curated sample of personal [Claude Code](https://docs.claude.com/en/docs/claude-code) skills - instruction files that teach Claude a specific workflow and when to trigger it automatically.

These 18 are pulled from a larger personal/work skill library and picked to show range: everyday dev workflow automation, multi-agent orchestration design, leadership coaching, and small self-contained tooling. A couple reference "an orchestrator app I maintain" without naming it - that's a private project, kept out of this sample deliberately, not an oversight.

## What's here

### dev-workflow

| Skill | Triggers on | What it does |
|---|---|---|
| [`catchup`](dev-workflow/catchup/SKILL.md) | "what changed here", "bring me up to speed" | Summarizes a git branch's diff into themes and gaps - a catch-up, not a code review. |
| [`kickoff`](dev-workflow/kickoff/SKILL.md) | "start a new session for X", "kickoff X" | Drafts a self-contained brief, checks for duplicate sessions, recommends model/effort, hands off to a fresh session rooted in the right repo. |
| [`pr`](dev-workflow/pr/SKILL.md) | "/pr", "ship this branch" | Reviews the diff for bugs, commits, pushes, opens the PR with a summary and test plan. |
| [`skill-builder`](dev-workflow/skill-builder/SKILL.md) | "make a skill for this" | Turns a repeated workflow into a new skill via a short interview, then writes the file. |
| [`triage`](dev-workflow/triage/SKILL.md) | "clean up my sessions", "triage my board" | Surveys sessions and task board, proposes a cleanup batch - read-only, human approves every action. |
| [`pr-triage`](dev-workflow/pr-triage/SKILL.md) | "review this PR", "what should I look at in this diff" | Triage for someone else's change: ranks it by what a failure would cost, answers what git and the PR text can answer without reading code, then reads only the critical intersection and names the evidence that would make the change believable. |
| [`can-it-fail`](dev-workflow/can-it-fail/SKILL.md) | "does this test actually catch anything", before trusting a new check | Proves a check can fail before it is trusted. Installs a mutation run (break the code on purpose; a check that stays green is the finding) and a known-open register (a reproduction of an unfixed bug reports `open`, and fails the suite the day it starts passing). Ships with its scripts. |
| [`docs-drift`](dev-workflow/docs-drift/SKILL.md) | "do the docs still match the code", before archiving or handing over a repo | Finds documentation that names a file, folder or path the history once had and no longer has, and reports each finding with the commit that removed it and the likely new location. Settles only what a machine can settle. |

### orchestration

| Skill | Triggers on | What it does |
|---|---|---|
| [`council`](orchestration/council/SKILL.md) | "let two AIs debate this", "council on X" | Adversarial multi-agent debate - opposed advocates, a prosecutor attacking all of them, a judge that must pick one answer and name its own strongest objection. Built to defeat the failure mode where two LLM instances told to "discuss" just agree with each other. |
| [`ship-review`](orchestration/ship-review/SKILL.md) | "review this before I ship it", "/ship-review" | Adversarial pre-ship review pipeline: independent fresh-context reviewer, required E2E evidence, fix-or-escalate, stops short of pushing. Includes a 15-item failure catalog of real historical near-misses the pipeline was built to catch. |
| [`firstmate`](orchestration/firstmate/SKILL.md) | "/firstmate", "spin up a crew", "run these in parallel" | Turns the session into a coordinator: splits a request into crewmates, dispatches each as a background agent in its own git worktree, stays quiet while they run, then reports outcomes and escalates only real decisions. Tears down every worktree it created in the same session. |
| [`wrap`](orchestration/wrap/SKILL.md) | "/wrap", "wrap up before I close this" | Ends a session by moving its durable state out of the transcript: a topic handoff for ongoing work that owns no repo ("where was I"), a memory entry for a fact that outlives the work ("what is true"), both, or - most often - neither. Keeps the replaced handoff before overwriting, and asks instead of guessing when a topic only nearly matches. |
| [`review`](orchestration/review/SKILL.md) | finishing work someone else has to accept | Writes a review record for a hand-over - intent, claims, the checks that back them - runs the declared checks and signs each run, then renders the whole queue as a page where every record gets a verdict. Separates "a runner executed this" from "the author wrote down an outcome they believed". Ships with its tests. |

### leadership

| Skill | Triggers on | What it does |
|---|---|---|
| [`people-skills`](leadership/people-skills/SKILL.md) | "how should I approach this conversation", a 1-1, a review, a negotiation | Coaches the judgement rather than writing the script: reads the other person on the Big Five axes, names which Radical Candor quadrant the plan is drifting into, and pushes back when the direct sentence is being avoided. Four reference files for 1-1s, performance reviews, salary negotiation and conflict. |

### tooling

| Skill | Triggers on | What it does |
|---|---|---|
| [`gdrive-pdf-extract`](tooling/gdrive-pdf-extract/SKILL.md) | reading a view-only Google Drive PDF | Extracts text from copy-protected PDFs by jumping a virtualized viewer to force lazy-loaded pages to render. |
| [`summary-page`](tooling/summary-page/SKILL.md) | after a medium/large task, or "show as html" | Renders the end-of-task summary as a self-contained local HTML page instead of a wall of chat text. |
| [`present-instructions`](tooling/present-instructions/SKILL.md) | "give me the steps", "a checklist I can tick off" | Renders a procedure the user will carry out over time - a runbook, setup guide, cutover plan - as an interactive HTML checklist with a what-and-why per step, exact commands, who owns each step and a progress counter. The counterpart to `summary-page`: that one shows what was done, this one what is to be done. |
| [`proposal-page`](tooling/proposal-page/SKILL.md) | "send this proposal to X", "a mock I can send" | Builds a proposal as one standalone HTML file for someone outside the session: a short slide deck first, compact details after, a comment box under every section, and one button that copies all answers and comments back in a single paste. |

## How to read a SKILL.md

Each skill is a folder containing one `SKILL.md`:

```
---
name: skill-name
description: one-line pitch + trigger phrases - this is what Claude matches against
---

(the actual instructions Claude follows once triggered)
```

The frontmatter's `description` is what Claude Code uses to decide when to load the skill; the body is the workflow itself. Most skills here are just that one file; a few carry supporting files beside it - a format reference, a template, or scripts the skill runs (`can-it-fail`, `docs-drift`, `review`, `wrap`).

## Local setup: `LOCAL.md` and `local.json`

A skill that has to know about one machine - who the user is, where a store lives, a folder name kept for history - reads a `LOCAL.md` beside its `SKILL.md` first if one exists, and its scripts read store paths from a `local.json`. Neither is in this repository (see `.gitignore`), so the shared version stays general and every default here works without them. That is how the copies in this repo are the same files the author runs day to day.
