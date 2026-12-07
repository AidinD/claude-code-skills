---
name: review
description: Write the review record that hands a piece of work over for judgment, run its declared checks, and render the whole review queue as an interactive page where each record can be read and given a verdict. Use when finishing a piece of work that someone else has to accept ("this is ready for review", "hand this over", "write the review record", "skriv en review record"), when asked what is waiting in review ("what's in review", "vad ligger i review", "show me the review queue", "render the review page"), when running or re-running a record's checks, or when reading verdicts back off the page to act on them.
---

# Review

The bottleneck is not producing work. It is reviewing it.

What makes a queue of finished work expensive is that every item looks equally heavy:
nothing says which ones are settled and which ones actually need a decision, and nothing
says how to check. So each item gets read from scratch, or - far more often - none of
them do. Ten records once got approved in a row without any being read, and the reason
given was the length of the text.

This skill is one record per piece of work, written at hand-over time, plus the page
that presents them all.

## The failure this exists to prevent

**Work that looks reviewed and is not.**

Every rule below traces to a specific instance of that, and none of them are
hypothetical:

- A feature shipped whose tests all passed while the feature was broken, because the
  tests exercised the layer the author had already reasoned about.
- A "Jump in" button shipped doing nothing visible. The test that covered it *counted
  the buttons*.
- A record read "Checks passing (1/1), ready to stamp" with **no command ever
  executed** - the run was a line of JSON the author wrote.
- A check read green for months as `node test.mjs || exit 0`. The tail that did the
  work was rendered off the end of a truncated line.
- Twenty-two of twenty-three autonomous runs reported success without reaching their
  goal.

A record that only lists what passed is a sales pitch. The field that keeps it honest is
`notVerified`, and it is required.

## The concepts

Five names do real work. Reason with them rather than with the field list.

**Verdict: stamp or judgment.** A *stamp* says "verified end to end - read the evidence
and move on". A *judgment* says "there is a real decision here that only you can make",
and it must state `ask`: which decision. Prose cannot be parsed for this distinction,
which is why it is a field.

**The criticality gradient.** `critical` / `core` / `cosmetic`, required, no default.
It decides what evidence is *required*, not merely how carefully to work. Uniform rigour
is what makes "I don't read diffs any more" unsafe: it spends the same shallow pass on an
auth path as on a misaligned pixel. The gradient is what lets a reviewer stop reading
diffs while keeping the veto where being wrong is expensive. A missing tier is the author
declining to say how much it costs to be wrong - so silence must never resolve to the
lenient option.

`cosmetic` is the escape hatch in the whole design: no check required, no independent
pass, nothing amber on the page. So it is the one tier that has to cost you a sentence -
`whyNotCritical` - and that sentence is the thing the reviewer can disagree with.

**The gauntlet.** `evidence` is what you *claim*. `checks` are commands. `checkRuns` are
what happened when a runner actually spawned them - exit code, when, against which
commit, signed. They are separate fields because the entire reason a cheap review is
worth anything is that *some of the evidence is not the author's word*.

**Blast radius.** A pass stops applying when the code moves. The question is which
code - and that is answered by a fact, never a guess: the paths you declare in `scope`,
or failing that the files your own pinned `commits` touched. With neither, every later
commit in the repository ages the run, and the page says it is *counting* rather than
knowing.

**Decide, then actuate.** The page records a verdict. It does not run anything, open a
diff, or move a branch - checks run where the repository is. A verdict recorded on the
page is a verdict recorded; a session reads it back and does the work. Never report a
recorded verdict as if it had been carried out.

## What the gates refuse, and why they are three

An incomplete record is **refused**, never stored hollow. The three gates answer
different questions and fail for different reasons:

| Gate | Asks | Retroactive? |
|---|---|---|
| **Admissibility** | Is this record allowed to claim anything? | Yes. An old record breaking one of these renders as incomplete too. |
| **Readability** | Can a person read it before clicking anything? | No. Applying it backwards would mark ninety existing records incomplete at once, and noise is the thing being fixed. |
| **Intent** | Does it say what was *asked for*? | No, and only for `core` and `critical`. |

The asymmetry is the point. Two writes are not the author's text and are gated
differently:

- **A check stamp** skips readability and intent. Measured on the real corpus, 89 of 96
  records failed the readability limits while 93 declared a check - so gating stamps on
  presentation silently dropped genuine results on 89 records, a check that really passed
  reading as never run. It does **not** skip admissibility: a record that is not allowed
  to claim anything must not quietly accumulate green ticks.
- **A verdict** (`apply`) skips both. Refusing to store "I sent this back" because the
  record is inadmissible is backwards - an inadmissible record is exactly the one a
  reviewer sends back.

Neither bypass trusts the caller's flag. Both are granted only when the content really is
unchanged from what is on disk, so the bypass can carry evidence or a decision and
nothing else.

## Doing it

Field-by-field shape, with what each field is for: **`RECORD-FORMAT.md`**.

```bash
node skills/review/bin/review.mjs check  <record.json>   # would it pass? (no write)
node skills/review/bin/review.mjs write  <record.json>   # store it, or refuse with reasons
node skills/review/bin/review.mjs run    <id> [label]    # run declared checks, stamp signed results
node skills/review/bin/review.mjs list                   # the queue, as text
node skills/review/bin/review.mjs page --out queue.html  # render the page
node skills/review/bin/review.mjs apply  <verdicts.json> # write verdicts read back from the page
node skills/review/bin/review.mjs id                     # mint a record id
```

**Writing one.** Draft the JSON, run `check` until it passes, then `write`. Then `run` -
a declared check that was never executed is not evidence, and the page says so on the
row. Do not hand-write `checkRuns`: an unsigned run renders as *unverified*, which is
neither a pass nor a fail, and that is deliberate.

**Publishing the page.** The page is an Artifact declaring the `db` capability, which
holds the verdicts durably and makes the artifact organization-internal. Generate the
HTML with `page`, then publish the file with the Artifact tool and
`capabilities: {db: {}}`.

**Reading verdicts back.** `Artifact` with `action: "read_db"`, `db_op: "list"`,
`collection: "decisions"`. Save what comes back to a JSON file, run `apply`, and it
writes each verdict onto its record. **Then do the work the verdict asks for** - `apply`
only records the decision, and says so.

## Where the records live

`<store home>/.review/reviews/`. The store home is the directory of the file that the
`@import` line in `~/.claude/CLAUDE.md` points at (the home directory when there is no
such stub), or `REVIEW_HOME` when set. `node bin/review.mjs where` prints all three.

A store that already exists under another folder name keeps it: put
`{"storeSubdir": "<folder>"}` in `local.json` at this skill's root, and read `LOCAL.md`
there if it exists - both are this machine's, not part of the shared skill. Moving the
records instead would buy a tidier name at the cost of the one thing the store is for, a
single place where every claim ever handed over can be read back.

## When NOT to use this

- **Reviewing a diff.** That is `/ship-review` (or the `no-mistakes` gate where one is
  configured). Those read the code; this records the claim. They compose: a `critical`
  record *requires* an independent pass, and `/ship-review` is how you get one.
- **Opening a pull request.** That is `/pr`.
- **Work nobody has to accept.** A throwaway script, an experiment, an answer to a
  question. A record is for a hand-over, and writing one where there is no hand-over is
  ceremony.
- **Deciding whether work is good.** Nothing here judges the work. It records what backs
  a claim and what does not, so a person can judge in two minutes instead of forty.

## Honest limits

- **The signature is tamper-evident, not tamper-proof.** The key sits on disk, so
  anything that can read the folder can forge one. What it actually buys is the line
  between "a runner executed this and stamped the result" and "the author wrote down an
  outcome they believed" - and the second is the failure that keeps happening. A real
  guarantee needs a runner outside the author's reach; `externalRuns` cites one and
  deliberately cannot score a check with it.
- **An intent you wrote is your paraphrase.** A reviewer given it inherits your
  misreading. `source` records whose words they are, and the page says so on the row. That
  bounds the problem; it does not solve it.
- **Mutation evidence is matched on the sentence's own words.** A boolean would be ticked
  by the same optimism that writes a guard nobody tried to break. The matcher is
  deliberately strict and will occasionally reject a true sentence badly phrased - at the
  critical tier only, where that costs a rewrite and the opposite error costs the gate.
