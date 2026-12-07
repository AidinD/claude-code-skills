---
name: docs-drift
description: Find documentation that makes a claim the code no longer supports, in any git repository, by settling the claims a machine can settle - a document naming a file, folder or path that this history had and no longer has. Reports CONFIRMED findings with the commit that removed the thing and the likely new location. Use when asked whether the docs still describe the code, before archiving or handing over a project, after a rename or a folder split, when a session has just been misled by a document, or on phrasings like "are the docs stale", "check the documentation against the code", "did the rename leave anything behind", "stämmer dokumentationen".
---

# Documentation that lies

A document that has fallen behind the code is not untidiness. It is **instructions**,
and sessions build to it. A design document that kept teaching a model removed five days
earlier was read by two sessions, which built to it and reported the wrong thing back.
Nobody was careless; the document was simply still there, still confident, and still
wrong.

This skill finds the subset of that failure a machine can settle without reading prose.

## The one thing it keys on

**A settleable claim: a document naming a path this repository's history held and no
longer holds.**

That is narrow on purpose, and the narrowness is the whole design. Everything else
about a document is either unknowable cheaply or too weak to act on:

| Signal | Verdict |
|---|---|
| The document names a path that was deleted or moved | **Settled.** git knows when and in which commit. Report it. |
| The document names paths that still exist, but they have changed a lot since the document was last written | **A lead.** Something to read, never a finding. |
| The document is simply old | **Dropped.** Plenty of documents are stable because what they describe is stable. |

The named concepts are worth holding on to, because they decide what goes in the report:

- **A dead reference** is a claim that is settled and wrong. It goes in CONFIRMED.
- **A moved subject** is a document whose own named files have moved under it. It goes in
  LEADS, which is a reading list, not a defect list.
- **A dated record** is prose under a `## 2026-07-04` heading. It is supposed to name
  things that are gone. It is silently correct, and flagging it is how a check teaches
  people to close it.

## Why not age, and why not "did any code change"

The tool this came from measured drift as *commits since the document was last touched*,
over the whole repository, with code and documentation told apart **by file extension**.
Both halves were wrong in the same way.

Repository-wide arithmetic answers a question nobody asked. A commit to an unrelated
subsystem does not make a design document wrong, and once every commit re-stales every
document the board reads "nothing verified" permanently. A warning you always see is not
a warning.

And extension is not subject. `.js` means "a file changed", not "the thing this document
describes changed". The fix is not a better extension list. It is to key on **what the
document itself names**: the drift figure here is computed only over the paths appearing
in that document, so a document about the storage layer is quiet while the renderer
churns.

## Running it

```bash
node <this-skill>/scan.mjs <repo-path>          # markdown documents
node <this-skill>/scan.mjs <repo-path> --code   # also comment lines in source files
node <this-skill>/scan.mjs <repo-path> --json   # machine-readable
node <this-skill>/scan.mjs <repo-path> --all    # do not abbreviate the weak buckets
```

Read-only. It spawns git and writes nothing. Exit code 1 when there is at least one
CONFIRMED finding, 0 otherwise, so it can sit in a hook if you decide it should.

`--code` is worth reaching for right after a rename or a folder split. A `// Run: node
scripts/e2e/foo.mjs` header is documentation with a different file extension, and it is
the line somebody copies. Its failure mode is the quiet one: a path in executable code
blows up on the first run, a path in a comment is wrong forever.

## Reading the report

**CONFIRMED** is the only bucket that is a task list. Each entry names the document and
line, the path, the commit that removed it with its date and subject, and, when exactly
one file in the tree carries that name, where it probably moved to. A rename that left
three hundred references behind is reported as **one** finding with examples, because a
rename is one repair.

**UNVERIFIED** is a path that starts inside this tree but that this history never held.
An aspirational file, an example, a rename older than this history. Judge them; do not
act on them.

**LEADS** is the reading list. It does not claim anything is wrong. It says: this
document names twelve files, eight of them have changed in fifty-six commits since the
document was last written, start here. Load-bearing documents sort first.

**Load-bearing** means how a wrong sentence in it travels. A repo-root `CLAUDE.md`, an
`AGENTS.md` and any `SKILL.md` are auto-loaded or loaded by name, so they are
instructions and sort first. `DECISIONS.md`, `PLAN.md` and `README.md` are read on
purpose by a session that was told to read them, and sort next.

## What it cannot see, stated plainly

**A sentence that is wrong about behaviour while every path in it still resolves.** The
document says the queue retries three times; it retries once; every file it names is
exactly where it says. Nothing here will ever catch that. It needs a reader, and the only
honest cheap contribution is to say which documents to read first, which is what LEADS
is.

It also cannot see a one-level directory that was deleted (`docs/` alone is
indistinguishable from prose), a claim about another repository, or a document whose
paths were always written as prose rather than paths.

There is no npm-script check, and the omission is measured rather than an oversight.
`npm run <name>` against package.json looks like the same kind of settleable claim; on a
corpus of twenty-six repositories it fired eight times and was wrong eight times. A
command name carries no evidence of which repository it belongs to, which is exactly what
a path does carry.

## It reports. It does not refuse.

No hook, no gate, no automatic repair. Two reasons, and the second is the real one.

The cheap reason: the check is very precise but not perfect, and a gate needs perfect.

The reason that matters: **the repair is a judgement, and it is the judgement the
detector cannot make.** A dead reference has at least three correct fixes. Repoint it, if
the thing moved. Delete the sentence, if the thing is gone. Or leave it exactly as it is
and add the date, because the sentence was a record of a day that is over. Choosing
wrongly is how a repair for staleness overcorrects into a decision record written in the
present tense as though the code had caught up, which is the same failure wearing the
opposite sign.

So when you act on a finding, decide first which of those three it is, and say so in the
commit.

## Proving it can fail, in a repository you do not know

Do not trust a clean report you have not tested. The check has a historical mode for
exactly this:

```bash
node <this-skill>/scan.mjs <repo> --at <commit-that-renamed-something>~1 --code
node <this-skill>/scan.mjs <repo> --at <that-commit> --code
```

If the count does not jump across a rename you know happened, the check is not seeing
that repository and you should find out why before believing its silence. On the
repository this was extracted from, the count went 2, then 293 the moment a folder was
split three ways, sat at 289 through four days of hand repairs, and fell to 1 when the
sweep was finally done properly. That repository's own commit message counted 293
references across 287 files by hand. The two numbers were arrived at independently.

## When not to use it

Not as a code review, and not on a repository with no documentation worth the name: it
will correctly say nothing and that is not evidence of anything. Not for prose quality,
tone or structure. And not as a substitute for reading a document before you rely on it,
which is the only check that catches the failure that actually costs a day.
