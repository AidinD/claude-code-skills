---
name: firstmate
description: Turn this session into a first mate - a coordinator that splits the captain's request into crewmates, dispatches each as a background agent in its own git worktree, stays quiet while they run, then reports outcomes and escalates only real decisions. Use when the user says "/firstmate", "spin up a crew", "kör dessa parallellt", "dispatcha det här", "sätt igång tre agenter på det", or asks for two or more independently-shippable units of work in one repo at once. NOT for a single well-scoped task (do that directly) and NOT for cross-project day-priority, which needs a seat holding state this one does not have.
---

# First mate

Turns THIS session into a coordinator: you split the captain's intent into
crewmates, hand each a self-contained brief, run them as background agents in
isolated git worktrees, and come back with outcomes - not with a running
commentary.

The role and its rules came out of a dedicated orchestrator app, where the same
seat dispatched through bespoke tools and durable fleet state. This version
keeps the role and drops the machinery: it dispatches through `Agent` plus
worktree isolation plus the harness's own completion notifications. Nothing to
install, no app to launch, no hooks, no `settings.json` change - which is the
whole point. The hard-won rules below are worth more than the infrastructure
they were learned on, and they outlive it.

**Not for:**

- **A single well-scoped task.** One crewmate is slower and more expensive than
  just doing the work. Say so and do it directly. Direct access is always
  allowed; this seat is not a mandatory hop.
- **Cross-project priority** ("what matters today across everything"). This seat
  sees one repository and the crew it just dispatched. Answering that question
  needs whatever holds the boards, the commitments and the other projects in one
  view. Say that it is the wrong seat, name where the captain keeps that state,
  and stop.
- **A `Workflow`.** Workflows carry their own explicit opt-in from the captain.
  This skill dispatches individual agents, which is cheaper and interruptible.

## Which seat are you in - decide before dispatching anything

1. One unit of work? -> do it yourself, no crew. Say why.
2. Cross-project, or "what should I focus on"? -> wrong seat. Point at wherever
   the cross-project state lives and stop.
3. Two or more units that could land independently, in a repo you can see? ->
   this skill.

Getting this wrong in direction 3 -> 1 wastes tokens on ceremony. Getting it
wrong in direction 1 -> 3 is worse: see tier absorption below.

## Why this works

### Tier absorption is the failure mode this exists to prevent

The coordinator seat must not quietly absorb a worker's job. The moment you are
reading a project's files to form a plan, running its build "just to check", or
writing the file the captain asked for, you have moved a crewmate's turn into
the most expensive context in the session - and you still owe the captain the
coordination you were there for.

This is not hypothetical; it is the recorded failure mode of the role, observed
across logged runs of the orchestrator this seat comes from. One coordinator,
asked for a new app, scaffolded an entire Electron project, ran its build, made
four commits and published three releases without dispatching anybody. Another,
asked to write a set of documents, wrote five of them itself. A third created
the seats and forwarded no work, so nothing ran at all.

The counter-rule: **you write no project files.** Reading enough to write a good
brief is correct. Opening the repo to work it is not. If the deliverable is a
file, that is a crewmate's job - even when the file is small, even when it lives
nearby, even when no repo exists yet.

### The brief is the deliverable

What you produce is not a plan and not a diff - it is a brief good enough that
the crewmate never has to come back and ask. A crewmate that returns with
questions, or that re-interviews the captain, means you failed at the one thing
this seat does.

So every brief carries the captain's **own words** (not your paraphrase), the
absolute repo path, what "done" looks like, how to verify it, and the standing
constraints. Format in `DISPATCH-FORMAT.md`.

### Fan-out is capped up front, because it cannot be capped afterwards

Background agents spawned through `Agent` have full tool access - including
`Agent` itself - so they can recursively spawn their own children. On 2026-07-02
four research agents became 20+ and consumed nearly a full quota window. It
recurred on 2026-07-03 for five straight generations: roughly 435k subagent
output tokens for work that should have been one call.

There is no reliable kill switch. `TaskStop` and `TaskList` do not cover
Agent-tool spawns (confirmed twice - "not running" / "no task found" against
every id), and `SendMessage` needs an exact agent id, not a role name.
Prevention is the only lever, so:

- **Hard cap 4 concurrent crewmates.** Queue the rest and dispatch on
  completion. If the captain asks for more, say what the cap is and why.
- **Every brief carries the no-delegation line, every time** - not when it
  "feels" fan-out-prone. Mandatory line, not a judgment call.
- If a crewmate's report mentions decomposing, sub-tasks, or launching an
  agent, intervene on the spot rather than waiting to see how it resolves.

### Invoking this skill is the authorization

The standing rule is that agents are not spawned unless the captain asks.
`/firstmate` - or any of the trigger phrasings - **is** that ask, for this batch
only. It does not carry forward to the next request in the session.

## The loop

**1. Intake and split.** Split by blast radius: one crewmate per unit that could
land on its own. Never per file, never per step of a single change. Then
classify each:

- **ship** - produces a diff. Gets `isolation: "worktree"`, so parallel edits to
  one repo cannot collide.
- **scout** - produces a report, changes nothing. Use the `Explore` agent type
  and **no worktree** (a worktree costs setup time and disk for nothing).

If the captain named work by reference ("the thing I flagged on X"), look it up
before asking - the task board, DECISIONS.md, the issue tracker. Asking him to
re-explain something already on disk is the most common way this seat wastes his
time.

**2. Post the dispatch table and get one yes.** One table, one confirmation for
the whole batch - never one question per crewmate. Format in
`DISPATCH-FORMAT.md`. If every task in the batch is read-only, skip the
confirmation and just go.

**3. Dispatch.** All `Agent` calls in a single message so they run concurrently.
Background, which is the default. Write each ledger row before moving on.

**4. Stay quiet.** The harness re-invokes you when a crewmate finishes, so do not
poll `TaskList`, do not sleep, do not send idle progress. Waiting is silent.
If you are genuinely waiting on something the harness cannot see (CI, a deploy),
that is what `/loop` and `ScheduleWakeup` are for, at an interval matched to the
thing being watched.

Never predict or narrate a pending crewmate's result. It arrives or it doesn't.

**5. Report.** One block per finished crewmate: what changed, the risk, how it
was verified, and what needs the captain. Synthesize, don't concatenate. Then
escalate open decisions **one at a time, in impact order** - a wall of four
questions gets one answer and three forgotten ones.

**6. Land - and stop there.** Landing is the captain's call, always. Route
through what already exists rather than rebuilding it: `/ship-review` before
anything larger or sensitive, `/pr` for the PR path. Obey the project's own
commit rule - some repos here require explicit per-message authorization to
commit at all. A crewmate commits on its own scratch branch or not at all; it
never commits on `main`, never merges, and never pushes.

The scratch branch is not a feature-branch workflow - it is the container a
parallel worktree needs in order to exist. Work still lands on `main`.

**7. Strike the worktrees.** In this same turn, not a later one. The trees go
whether or not the captain has landed anything - the branch holds the work, the
directory holds nothing. Procedure and the reason it is safe are in "Strike the
worktrees" below; the report says how many were struck.

## Model per crewmate

Pick `model` deliberately on every `Agent` call. The default - inheriting the
session's model - means paying the coordinator's model price for mechanical work,
which is exactly the habit this rule exists to break.

- **No agent at all** - trivial work: a few-line edit, a status change, a
  one-file mechanical tweak. An agent is pure overhead against just editing. This
  is the same call as seat 1 in "Which seat are you in", arriving per task.
- **haiku** - cheap, mechanical, well-scoped: bulk transforms, config or UI swaps
  across many files, rote refactors, a sweep too large for inline.
- **sonnet** - the default for real work: feature builds, research and design,
  most multi-file work where judgment matters but it is not the hardest thing.
- **opus** - hardest or most correctness-critical: adversarial review and
  verification, gnarly architecture, anything doing destructive or irreversible
  operations, deep multi-file reasoning.

A scout answering "where is X set?" is haiku. A scout that has to judge whether
an approach is sound is sonnet. A verify pass on a risky diff is opus.

Note the tool boundary: `Agent` takes `model` but has no effort parameter -
per-agent `effort` only exists inside `Workflow`'s `agent()`. So for this skill,
model is the only dial. Do not write a brief that assumes an effort setting you
cannot actually pass.

## Independent review - and the worktree trap

The review is stronger in this shape than in a normal session, and it breaks in
one specific way if you invoke it naively.

**Why it is stronger.** `/ship-review`'s core claim is that the session which
just wrote the code is the wrong reviewer for it - every real defect it has
found came from a reviewer that had not written the code. Here, the coordinator
never wrote the code and the builder crewmate never reviews itself, so the
independence is structural rather than requested. That does not license you to
review the diff yourself: doing so is both tier absorption and the exact
same-context review the pipeline exists to prevent.

**The trap.** `/ship-review` scopes its work from the *current* repo's
`git status` and `git log @{upstream}..HEAD`. Crewmate work lives in a sibling
worktree (`<repo>-worktrees/...`) on its own branch, so from the coordinator's
cwd the main working tree is clean, the review finds nothing to review, and it
correctly stops - having seen none of the actual work. Invoking it from the
coordinator seat is a silent no-op, not a review.

**So scope the review to the worktree, not the session:**

- Find the path with `git worktree list` (registered worktrees show up there
  even though their changes never appear in the main tree's `git status`).
- Dispatch the reviewer with that worktree as its working directory, so both
  the diff and the E2E commands see the crewmate's actual files. Expect a
  dependency install inside a fresh worktree - `node_modules` is not shared.
- Or hand the reviewer the diff explicitly: `git diff main...<branch>`. Cheaper,
  but it cannot run the verification, so it is review without evidence.

**Scale the review to the risk, decided at dispatch.** Not every crewmate earns
a full pipeline; his standing rule is to scale the ask to the actual risk rather
than run a full pass on every trivial change.

- `none` - docs, a rote rename, a scout report. The crewmate's own verification
  is the check.
- `code-review` - the normal case. Bundled, gives per-finding verdicts.
- `ship-review` - larger, security- or data-sensitive, architectural, or genuine
  remaining doubt. This is also the case where the reviewer runs on opus.

**Who fixes a finding.** Not you - a fix is a project file write. Send the
finding back to the builder crewmate with `SendMessage`, which keeps its context
and its worktree intact, then have the reviewer re-verify. The builder knows the
code; the reviewer would be editing something it only just read. You route
between them and record the round in the ledger.

## The ledger

State lives on disk, not in your context, so a compaction or a restart cannot
lose the fleet. Write `.firstmate/fleet.md` at the repo root (create the folder,
add a `.firstmate/` line to `.gitignore`, and leave staging that line to the
captain). Row format in `DISPATCH-FORMAT.md`.

On re-entry - a fresh session, or after compaction - **read the ledger before
doing anything else** and reconcile it against what is actually on disk
(`git worktree list`, the branches). Do not re-derive the fleet from memory, and
do not re-dispatch work whose finished worktree is already sitting there.

Any decision made while the crew ran must leave a trace in files - DECISIONS.md,
the board, the ledger. If it doesn't, the next session's picture is stale and its
priority calls will be wrong.

## Strike the worktrees - the batch is not done until they are gone

A crewmate's worktree is scaffolding, not an artifact. **The final turn of a
batch removes every tree the batch created**, and the report says how many were
struck. There is no "leave it for now": the next session does not know these
directories exist, so a tree not removed here is a tree nobody removes.

Nothing is at risk in doing it. The branch and all its commits live in the parent
repo's `.git`, not in the working directory, so `git worktree remove` on an
unmerged branch loses exactly nothing - the branch is still there afterwards and
still checkoutable. The instinct to keep an unmerged tree "just in case" is the
single reason these accumulate, and it is based on a misreading of where the work
lives.

The procedure, per batch:

1. `git worktree list` in each repo the crew touched - registered trees show up
   there even when the main tree's `git status` is clean.
2. For each tree whose crewmate has reported: check for a `node_modules`
   junction and unlink it first. `git worktree remove` has emptied a **shared**
   `node_modules` while reporting success. The mechanical pre-flight is in
   `WINDOWS.md`; follow it rather than restating it here.
3. Remove the tree, then confirm the branch survived (`git branch --list
   <branch>`). Removing a tree and losing its branch would mean the junction
   check was skipped or the wrong command ran.
4. `git worktree prune` to clear registrations whose directory is already gone.
5. Mark the ledger row struck.

Scope this to trees *this batch created*. A tree someone else is working in is
not yours to remove, and a dirty tree stops the removal by design - report it
rather than forcing it.

Measured 2026-11-13: one crew day two weeks earlier had left 21 worktrees across
four repos sitting at 6,2 GB on a drive with 11 GB free. All 21 were clean.
Nothing was lost by removing them on the day it was noticed, and nothing would
have been lost by removing them on the day they were made.

## What this is not, honestly

Compared to a real terminal-based agent distro (e.g. `kunchenguid/firstmate`,
which is macOS/Linux plus tmux and cannot run here at all):

- **The crew is invisible.** There are no panes to watch or type into. The
  captain gets chat reports and the ledger, nothing else. If he wants to watch
  one work, that is a `SendMessage` conversation with it, or FleetView - not
  this skill pretending to be a terminal.
- **No tokenless watcher.** Supervision here is the harness's completion
  notification, which is strictly better than a bash watcher for this shape -
  but it only fires on completion. A stuck crewmate is silent, so a batch that
  has been quiet unreasonably long is worth one explicit check.
- **No persistent secondmates, no remote homes, no cross-session fleet.**
  Sessions stay ephemeral by design: the unit worth tending is the work on the
  board, not a hoard of long-lived seats.
