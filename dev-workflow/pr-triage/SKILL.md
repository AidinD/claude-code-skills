---
name: pr-triage
description: >-
  Triage somebody else's pull request or diff so the reviewer reads the few
  places that matter instead of all of it. Ranks the change by what a failure
  would cost, answers the questions git and the PR text can answer without
  reading code, then reads only the critical intersection and reports findings,
  doubts, and the evidence that would make the change believable. Use when a PR
  or diff arrives for review - "review this PR", "granska den har PR:en",
  "someone sent me a code review", "what should I look at in this diff", "is
  this safe to approve". NOT for reviewing your own work before shipping.
---

# PR triage

Somebody else's change has arrived and you are the reviewer. The job is not to
read it. The job is to decide **which small part of it deserves a human**, read
that, and say what you did not read.

## Why this shape

A code review should not be a bug hunt. Tests find bugs; human attention spent
re-finding what a machine could find is the most expensive way to catch the
cheapest defects.

**But that argument assumes tests exist, and in many codebases they do not** -
games especially. The naive conclusion is that review must therefore hunt bugs
after all. It cannot: reading a whole diff for defects is unreliable at any
effort a person will actually spend, and a review that tries it produces a
uniform, shallow pass over everything and a confident approval.

So the real question is not *review versus tests*. It is: **which failure modes
are worth a human's eyes when nothing else will catch them?** That is a ranking
problem, and ranking is what this skill does.

## The four named ideas

**Criticality decides what gets read.** Not diff size, not file count. What does
a failure here cost - deleted data, wrong money, leaked access, a crash, a
misaligned button? A one-line change to a delete path outranks four hundred
lines of new UI. This also decides how much evidence the change needs before it
is believable, which is the last section of the output.

**The metadata pass comes first, because it costs no reading.** Several of the
highest-value review questions are answered by git and the PR text, not by the
code. Do them before opening a file, and they will tell you which files to open.

**Tests are structurally blind to three things**, so these stay a human's job
even in a repo with good coverage:
- *Wrong intent* - code that passes everything and solves the wrong problem.
  Only somebody who knows what was asked can see it, which is why step 0 asks
  before anything is opened. Naming this failure without a step that catches it
  is how the skill would fail at the thing it claims to be for.
- *Altitude* - a patch on a patch. Each fix is locally correct; the shape is
  wrong. Visible in history, invisible in the diff.
- *What is not there* - a removed guard, an unhandled case. An assertion can
  only speak about code that exists.

**A review that does not state its scope reads as exhaustive.** Saying "I did
not look at the CSS or the test fixtures" is what makes the rest of the report
worth anything. Without it, "looks good" and "I did not look" are the same
sentence.

## Procedure

### 0. Ask what was asked for, before opening anything

**Do this first, and do not read the diff until it is answered.** Reading first
anchors you: whatever the change does starts to look like what it was for, and
the one defect no test can catch becomes invisible precisely when you have the
most context.

Ask the reviewer, in one question:

> What was the task? What did you expect this change to do, and is there
> anything it should deliberately NOT touch?

Then hold **three** statements of intent apart, because the gaps between them
are three different findings:

| | Where it comes from |
|---|---|
| **Asked** | the reviewer, before reading. The task as it was set |
| **Claimed** | the PR description and commit messages. The author's account |
| **Done** | the diff. What the code actually changes |

- **Asked vs claimed** - the author solved a different problem from the one set.
  Either they misread it or the ask was ambiguous, and which one matters.
- **Claimed vs done** - the description does not describe the change. Either it
  is stale, or the change is incomplete, or something rode along unmentioned.
- **Asked vs done** - the worst one, and it survives a description that matches
  the code perfectly. Everything is consistent and it solves the wrong problem.

**And scope: what does the diff do beyond what was asked?** Extra work is not
automatically wrong, but it must be *visible*. A refactor riding inside a bug
fix is how a change gets approved unread, because the reviewer's attention is
spent on the part they came for.

**If the reviewer does not know the intent** - a PR from a team whose work they
did not set - say so and carry on without this step. Intent checking is then
unavailable, and that belongs in "what was not read" rather than being quietly
skipped. Do not substitute the PR description for the ask; the description is
the author's claim and may be the very thing that is wrong.

### 1. Shape the change without reading it

`git diff --stat` against the base. Note file count, size, and above all what is
**removed** - deletions are the highest-signal part of any diff and the part a
test suite is least able to complain about.

Read the PR description and the commit messages. They are claims, and step 3
asks what backs them.

### 2. Rank the touched areas by cost of failure

Score each touched area, highest first. In the absence of domain knowledge these
signals travel across languages and companies:

- **Money** - billing, invoicing, pricing, payouts, currency
- **Authorisation and identity** - who may do what, and anything deciding it
  from input the caller controls
- **Destructive writes** - deletes, cascades, migrations, overwrites, anything
  that cannot be undone by re-running it
- **Persistence** - save files, schemas, anything a user's history lives in
- **Unattended execution** - jobs, webhooks, schedulers, retries; nobody is
  watching when these go wrong
- **Concurrency** - two writers, one record

versus presentation, copy, layout and internal tooling, which fail visibly and
cheaply.

**If the repo has its own `CLAUDE.md`, `CONTRIBUTING.md` or similar, read it
now** and let it override this list. A repo that names its own dangerous areas
knows better than a generic ranking. If there is no such file, skip this and say
so in the report.

### 3. The metadata pass

Four questions, none of which require reading the change:

**How often has each touched file been fixed before?**
`git log --oneline --since="1 year ago" -- <path>` and look for repeated
corrections to the same thing. *Three fixes to one guard is not three missed
cases - it is a guard shaped as an enumeration, and the fourth case is already
on its way.* This is the altitude signal and it is the one nobody looks for.

**What does the change remove?** `git diff -U0 | grep '^-'`. Removed guards,
removed error handling, removed checks, removed cases in a switch. Ask why for
each, and treat "cleanup" as an answer that needs a reason.

**What does the description claim that nothing verifies?** Every sentence in a
PR body is an assertion. In a repo with tests, ask which test covers it. In a
repo without, ask what the author did to know it - and "it works locally" names
one machine.

**What else reads what changed?** Grep for the touched symbols, table names and
endpoints across the repo. A whole-record write, a shared constant and a schema
column all have callers the diff does not show.

### 4. Read only the intersection

Open the files that scored high in step 2 **and** produced a signal in step 3.
That is usually three to six places in a diff of any size. Everything else is
declared unread rather than skimmed.

### 5. Report

Use `REVIEW-FORMAT.md` in this folder. In short: what must not be wrong here,
findings ranked by cost, doubts that need the author rather than a fix, the
evidence that would make it believable, and what was not read.

## Non-goals

- **Not a linter or a style pass.** If a machine can find it, do not spend a
  human on it. Say once that the repo has no linter, if it does not, and move on.
- **Not your own work before shipping.** Reviewing what you just wrote is a
  different problem with a different failure mode, and it needs an independent
  reader rather than a ranking.
- **Not a rewrite.** Findings say what is wrong and what would resolve it. An
  alternative implementation is a different conversation and usually a way of
  avoiding the judgement the review was for.
- **Not a verdict.** The output is what to look at and what to ask. Approving is
  the reviewer's act, not the skill's.

## The failure this prevents

The reviewer opens a large diff, reads it uniformly from top to bottom,
understands the easy eighty percent, runs out of attention before the part that
could delete somebody's data, and approves - having genuinely read most of it.
The review felt thorough and covered exactly the code that did not need it.

Every mechanism above exists to spend the attention in the other order.
