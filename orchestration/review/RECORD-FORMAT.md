# The record format

One JSON file per piece of work, at `<store home>/<store folder>/reviews/<id>.json` - the folder is `.review` unless `local.json` names another (see SKILL.md).

Read `SKILL.md` first for what the fields are *for*. This file is the shape, and for each
field, the thing that goes wrong when it is missing or wrong.

## A complete record

```json
{
  "taskId": "4f2c1a9e-8b33-4d21-9f10-6a7c5e2b8d04",
  "title": "Back off a failing auto-triage instead of retrying every minute",
  "intent": {
    "text": "A failed triage should stop spending a model call every 60 seconds forever.",
    "source": "captain"
  },
  "summary": "A failed triage now backs off with doubling waits, 2 minutes to a cap of an hour, per card.",
  "verdict": "stamp",
  "criticality": "core",
  "projectPath": "D:/Code/acme-web",
  "scope": ["src/lib/autoCaptain.js", "scripts/e2e"],
  "commits": ["f261da8"],
  "acceptanceCriteria": [
    "A card that fails triage waits longer each time instead of retrying every pass"
  ],
  "testSteps": [
    {
      "step": "Turn the Auto lane on with a card whose triage cannot complete.",
      "expect": "The card reports a stated wait, and the wait grows each time.",
      "ac": 1
    }
  ],
  "checks": [
    { "label": "backoff arithmetic and ordering", "cmd": "node scripts/e2e/test-auto-triage-backoff.mjs" },
    { "label": "the whole pure lane", "cmd": "node scripts/run-tests.mjs" }
  ],
  "evidence": [
    { "claim": "The test lifts the real functions out rather than reimplementing the arithmetic",
      "detail": "It asserts 2/4/8/16/32/60/60 minutes with the cap holding at 20 attempts." }
  ],
  "notVerified": [
    "Not exercised against a real failing triage - the failure path was reasoned about.",
    "Whether 2 minutes to an hour is the right curve. It is a guess, not a measurement."
  ]
}
```

## Required of every record

| Field | Shape | Goes wrong without it |
|---|---|---|
| `taskId` | whole uuid | A record filed under the eight-character prefix everybody quotes in conversation lands in a filename nothing ever reads. The row then says "no record", which is indistinguishable from nobody having written one. Six records were invisible this way; three still are. `bin/review.mjs id` mints a good one. |
| `summary` | ≤ 240 chars | The reader does not know what changed. |
| `verdict` | `stamp` \| `judgment` | Everything looks equally heavy, which is the original problem. |
| `criticality` | `critical` \| `core` \| `cosmetic` | Silence would resolve to the lenient tier, which is exactly the judgement the gradient exists to force. |
| `testSteps` | ≥ 1 of `{step, expect}` | A claim with no way to check it is an assertion. Required even for a stamp. |
| `evidence` | array (`[]` is allowed) | - |
| `notVerified` | array (`[]` only if there truly are none) | A record listing only what passed is a sales pitch. This is the useful half. |

## Required in context

| Field | When | Why |
|---|---|---|
| `ask` | `verdict: "judgment"` | "Someone should look" is a hope. This is a required statement of *which decision*. |
| `whyNotCritical` | `criticality: "cosmetic"` | This tier requires no evidence at all, so it is the one that has to be argued for. Placeholders are refused: the check is length, word count *and* distinct words, because a length gate accepted `"..............."` and a word count accepted `"n/a n/a n/a n/a"`. |
| `intent` | `core` or `critical` | Work can satisfy every criterion it was given and still answer the wrong question, because the criteria came from the same misreading as the code. This is the only artifact that catches that. |
| `independentReview` | `critical` | `{by, summary, findings: number}`. At this tier the author's own passing tests are not evidence. Three features once shipped broken under green self-written tests. |
| mutation evidence | `critical` | An evidence entry describing a guard you broke on purpose, and which named check went red. A guard whose removal leaves the suite green is not a guard. |
| `projectPath` *or* `checks[].cwd` | any declared check | A check with nowhere to run fails for a missing directory, not for a real result - and the row then reports a problem that looks like the code. |

`critical` also **cannot be a stamp**. Security, auth, data loss, money and irreversible
actions always need a person, so it must be a `judgment` naming what wants a second pair
of eyes.

## Optional, and worth it

**`scope`** - path prefixes the work touched, relative to the repo root. This is what
keeps a pass from going stale for somebody else's commit. Without it (and without
`commits`) every later commit in the repository ages every check on this record.

**`commits`** - the shas this work landed as. Two jobs: the last one is the staleness
baseline the checks are measured against, and together they *derive* a scope when none is
declared, from the files they actually touched.

**`acceptanceCriteria`** - what was agreed *before* the work. Every criterion must be
linked to a test step with `ac: <index>`. Coverage is by explicit link, never by counting:
five vague steps would "cover" five criteria while checking none of them. Absent means
"this predates criteria"; `[]` is an explicit claim that there were none, and the page
shows the difference.

**`externalRuns`** - a citation of a CI run nobody here performed:
`{provider, runId, url, conclusion, covers}`. It is a *pointer*, not a signature, and it
**cannot score a check** - if it could, a pass could be minted out of a string. `covers`
is required, because a citation with no stated scope reads as "CI passed" when the
workflow behind it may run one lane out of two.

**`title`**, **`release`** - free text, shown on the row.

## Written by the tools, not by you

**`checkRuns`** - written by `bin/review.mjs run`. Each carries the exit code, the commit,
whether the tree was dirty, the output tail, and an HMAC signature. **Do not hand-write
one**: an unsigned run renders as *unverified*, which is neither a pass nor a fail, and it
can no more condemn the work than vouch for it.

**`disposition`** - written by `bin/review.mjs apply` from verdicts recorded on the page:
`{state: "accepted" | "sent-back" | "parked", note, at}`. A record with one leaves the
queue; `list --all` and `page --all` bring it back.

**`createdAt`**, **`updatedAt`**, **`contentUpdatedAt`** - stamped on write.
`contentUpdatedAt` is the staleness baseline and moves only when the *claim* changes.
Recording a check run or a verdict does not move it: with one baseline for both, running N
checks made the first N-1 read as stale, so a multi-check gauntlet could never reach
"passing" however green the checks were.

## Keeping it readable

Limits measured from the real corpus, not picked by feel - the median summary ran 393
characters, a paragraph rather than a sentence, with a longest of 2104.

| | limit |
|---|---|
| `summary`, `intent.text` | 240 chars |
| a visible `evidence` / `notVerified` line | 120 chars |
| `testSteps[].step`, `.expect` | 120 chars |
| `evidence`, `notVerified` entries | 5 each |
| `testSteps` | 6 |

**A `detail` is uncapped.** The point is never less information - it is that the long half
goes behind the expander instead of in the line:

```json
{ "claim": "Fourteen mutations, all caught", "detail": "Including the id losing its prefix, which only test/shared-meetings.test.mjs noticed." }
```

When a limit bites, split the entry. Do not delete the honest half.
