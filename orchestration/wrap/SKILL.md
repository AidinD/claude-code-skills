---
name: wrap
description: End a session by putting its durable state where it belongs - a topic handoff for ongoing work that owns no repo, a memory entry for a fact that outlives the work, both, or neither. Use when the user says "/wrap", "wrap up", "wrap this session", "wrap this up before I close it", "arkivera sessionen", "spara innan jag stänger", or is closing a session whose state exists nowhere but the transcript.
disable-model-invocation: true
---

# wrap

A session ends. Everything it worked out is in the transcript, and a transcript is searchable but not readable: nobody opens one to find out where a thread stood. So the next session on the same subject starts from zero, re-derives what was already settled, and sometimes settles it differently. The cost is not the lost words. It is the contradicted decision.

`wrap` moves the part worth keeping out of the transcript and into a store that gets read.

**Local setup first.** If a `LOCAL.md` sits beside this file, read it before step 1: it carries this machine's own conventions (who the user is, where the stores are, extra rules), and where it differs from this file it wins. Store paths the script needs go in `local.json` beside it. Neither file is part of the shared skill.

## The failure in the other direction, which is why this is invoked and not automatic

A wrap that writes something every time writes something untrue most times. Most sessions produce no durable state: they answer a question, run a test, fix a typo. A handoff claiming otherwise is worse than silence, because the next session believes it, and a claim that nothing verified is exactly the failure mode that retired the tool this replaces.

**Writing nothing is a correct outcome of this skill.** Say so and stop. Never pad a thin session into a handoff just to have produced something.

It is also why there is no end-of-session hook. A hook that fires at every session end produces one unverified claim per session end. The person who was in the conversation invoking this deliberately is the only verification step that exists, and it is worth more than the convenience of it being automatic.

## Two stores, and the distinction that keeps them apart

- **A handoff answers "where was I".** The live state of one ongoing topic: what is done, what is half-done, what the next move is, what is still open. It expires when the work finishes.
- **A memory entry answers "what is true".** One fact that outlives the topic it came from: how the user wants something done, a constraint that will bite again, where an external thing lives.

Call it **state versus fact**. State has a sell-by date; a fact does not. Almost every routing mistake is a piece of state written as though it were a fact, so a session six weeks later reads a stale next-step as a standing rule and works from it.

The test on any candidate line: *will this still be true once this work is finished?* Yes means memory. No means handoff.

A session can produce both, one, or neither, and the branches are independent. Do not let a clear handoff talk you into inventing a memory entry to go with it.

## Where each one goes

### Handoff: only for a subject that owns no folder

The handoff store is keyed by **topic**, not by path, because it exists for the subjects that have no path: a durable thread of work rather than a repository.

A subject that does own a repository already has better places for its state, and they are places someone will actually open: `DECISIONS.md`, `PLAN.md`, the commit message, the task board. A handoff filed in a separate store for such a subject becomes a second copy that drifts from the first, and the drift stays invisible until the two disagree.

So:

- **The subject owns no folder** -> the handoff store.
- **The subject owns a repository** -> that repository's own documents. `wrap` does not write a topic handoff for it. If the state genuinely fits nowhere there, say that out loud and stop. Do not invent a third place.

**Ask it about the subject, not about the session's working directory.** These come apart in two ways, and both have a wrong answer that looks right:

- A session sitting in the notes home has no subject folder *by default* - the notes home is where homeless subjects live, not a project of their own. Such a session takes the handoff branch even though its shell is inside a git repository.
- A subject can span several repositories and own none of them - a migration, a retirement, a thread of work that touches three codebases and belongs to no one of them. That is a handoff subject, not a repository subject, and picking one of the repositories to host it is how the state ends up somewhere nobody looks.

The exception that proves it: a session whose subject genuinely *is* the notes repository, such as changing the rules or the skills that live in it. That one is repository-rooted and its state belongs in the repository's own documents.

### Memory: the store belonging to the project the fact is about

A fact is filed with the project it constrains, not the project you happened to be sitting in when you learned it. Sessions load their own project's memory directory, so a fact filed in the wrong one is a fact that never loads again.

Resolve the target directory **explicitly**, by path, rather than trusting the ambient one. A session running in a git worktree, or under a project folder whose memory directory was never linked, is handed a path that is empty or belongs to something else, and writing there looks like it worked: the file appears, the write succeeds, and no future session ever loads it. The one-command check is that a real memory store has a `MEMORY.md` in it. If it does not, it is not the store.

The memory directories live at `memory/<project>/` under the same notes home as the handoff store; `node handoff-file.mjs topics` prints that path. Find the directory whose `MEMORY.md` indexes the project the fact is about, and confirm it is the one you mean before writing.

## Both stores are tracked files, so a worktree session writes the worktree's copy

The stores are versioned content of the notes repo, not a database beside it. A session running in a git worktree writes the copy inside its own working tree, where the change sits on a branch and reaches the shared store when the branch merges. Writing straight to the main checkout instead would put the change outside the branch and edit a working copy someone else may be using.

The script handles this for the handoff. For a memory entry, write into the store under your own working tree, and **say in the report that it is on a branch and not yet in the shared store**. A handoff the user believes is filed, sitting unmerged on a branch, is the same failure as one written to the wrong directory.

## Redaction applies to both branches

Keys, tokens, passwords and personal identifiers never go into either store, even though both are private. Reference where a secret lives; do not copy its value. If something was redacted, say so in the document rather than leaving a silent gap.

## The procedure

**1. Decide what the session actually produced.** Walk the conversation and list the candidates, each labelled state or fact. Be strict. Anything the commit message already says, the diff already shows, or the task board already tracks is not a candidate: duplicating it creates a second version that will go stale while looking authoritative.

**2. Announce the routing before writing anything.** Name each destination and give the one-line reason. A wrong destination is cheap to correct at this point and expensive afterwards, because a handoff overwrites its topic and a memory entry gets read as settled. If the answer is "neither", this is where you say so and stop.

**3. Write.** See the branch sections below.

**4. Close the browser tabs this session opened.** Wrap is the point where the work is finished and handed over, so it is where the Claude in Chrome tabs go - closing them earlier, at a turn that waits for the user's answer, takes away a tab the next step may need. Close every tab you created with `tabs_create_mcp` using `tabs_close_mcp`; never one you did not create. A tab the user still needs (a sign-in page, a form for them to finish) stays, and the report names it. No browser use in the session: skip this step.

**5. Report what is on disk.** Paths, and for a handoff whether it overwrote an existing topic and where the previous version went, plus any browser tab left open and why.

## Handoff branch: choosing the topic is the dangerous step

Run `node handoff-file.mjs topics` first. It lists the topics already on file.

**Match first.** Reusing an existing topic is the default, because the alternative is three near-duplicate files on one subject with no way to tell which is current.

**But reuse overwrites**, and that is what makes a wrong match destructive. Hence the rule below, rather than a cleverer matcher:

- **Exact match** with the topic you would have named: reuse it, no question needed.
- **Near match** - your proposed topic and an existing one share words, or one reads like a narrower version of the other: **ask**. Offer both the existing topic and the new one you would otherwise create, and let the user pick.
- **No match**: name a new topic after the subject, not after the session title.
- **Nothing on file yet**: anything sensible is fine, there is nothing to mis-split.

The near-match rule is not caution for its own sake. A lexical guess is structurally unable to get this right: "training" belonging inside "training-coaching" is correct and "coaching" belonging inside it is wrong, and those two are the same shape. The real incident behind the rule was a handoff about one kind of development being filed into the topic holding notes on an entirely different kind, on the strength of one shared word, silently overwriting them.

Write the body to a file, then save it:

```bash
node handoff-file.mjs save --topic <slug> --body <path-to-body-file> --title "<session title>"
```

The script copies the version it replaces into `superseded/` before overwriting, and refuses to overwrite at all if it cannot keep that copy. Latest-only is about what a later session **reads**; it was never meant to make a filing mistake unrecoverable.

Body shape: `HANDOFF-FORMAT.md`.

## Memory branch: the index line is half the work

Read the target `MEMORY.md` first, always. Two reasons, and both are load-bearing:

1. **To find the entry this fact belongs in.** Updating an existing file beats adding a near-duplicate, and near-duplicates are the normal failure here because the same subject gets learned twice in different words.
2. **To match the conventions that store already uses.** File naming and index-line style differ between stores. The existing files win over any example in `MEMORY-FORMAT.md`.

An entry nobody can find is an entry that does not exist, so the one-line pointer in `MEMORY.md` is not bookkeeping, it is the half that makes the file reachable. After writing, confirm both the file and the pointer are on disk.

Entry shape: `MEMORY-FORMAT.md`.

## When not to use this

- **Mid-session.** This is for the end. Compacting a live conversation to keep working is a different job.
- **To hand work to a process you are starting right now.** A handoff here is a document for whoever comes next, not a message to an agent you are about to spawn.
- **As a substitute for a repo's own documents.** A decision with reasoning belongs in `DECISIONS.md`, where it is read in context. If the session produced one, write it there. `wrap` does not relocate it and does not excuse skipping it.
- **On a session that produced nothing durable.** Which is most of them.
