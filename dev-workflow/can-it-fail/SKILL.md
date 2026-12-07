---
name: can-it-fail
description: Prove a check can actually fail before trusting it, and keep a reproduction of an unfixed bug without teaching anyone to ignore red. Installs two mechanisms into any repo - a mutation run (break the code on purpose and watch the check go red; SURVIVED is the finding) and a known-open register (a check that reproduces an open bug reports `open`, and FAILS the suite the day it starts passing). Use when the suite is green and you do not trust it, when a test was written after the fix, when asked "is this test actually testing anything", "does this test catch the bug", "prove the check works", when adding a reproduction for a bug nobody is fixing yet, or when a skipped/todo/xit test has been skipped for months.
---

# Can it fail?

One question, asked of a check rather than of the code:

> If the thing this check protects were broken, would this check go red?

A test suite answers "did anything break" only to the extent that every check in it can. Nobody
can tell by reading. A check is a claim about the code, and like any other claim it is worth
what the evidence behind it is worth - and the only evidence that a check can catch a defect is
having watched it catch one.

This skill installs the two mechanisms that produce that evidence, and they are two because the
question has two failure modes.

| | The failure | The mechanism |
|---|---|---|
| **Green that means nothing** | The check passes and would pass just as happily against broken code. | **The mutation run** - break the code on purpose, watch the check go red. |
| **Red that gets silenced** | A reproduction of a real, unfixed bug is failing, so somebody deletes it, comments it out, or marks it skip. | **The known-open register** - the reproduction reports `open`, and fails the suite the day it starts passing. |

## Install it, do not explain it

```bash
node <this-skill>/install.mjs <target-repo>
```

It detects the runner shape, copies the harness in, prints the wiring it cannot write itself,
and then **proves the copies work in that repo** by running `verify.mjs` against a throwaway
fixture: a mutation killed, a mutation survived, all four refusals, and the known-open register
in each of its three states. That last step is not optional decoration. An installed mechanism
nobody has watched working is the same mistake as a check nobody has watched failing.

`--dry-run` shows what it would write. `--into <dir>` picks the folder. Re-running never
overwrites `known-open.mjs`, because that file holds the repository's own list of open bugs.

Then read [MUTATION.md](MUTATION.md) to write mutations that prove something, and
[KNOWN-OPEN.md](KNOWN-OPEN.md) before registering an entry.

## Why a mutation run finds what review does not

A reviewer reads a check and asks "is this right?". A mutation run asks "is this load-bearing?",
and those are different questions with different answers. The most common bad check in any
repository is not wrong - it is **true but not load-bearing**: it asserts something that stays
true when the feature breaks.

Two real shapes, both found by mutating the checks that were supposed to catch them:

- **Asserting a NAME rather than a BEHAVIOUR.** The check asserted that a total line appeared in
  the output. The total was computed by subtraction. The line still appeared. Green.
- **Asserting two things that are no longer independent.** A comment said the two halves of the
  check were computed separately, and a refactor had made one derive from the other, so the
  check compared a value with itself. It could not go red. It had been green for weeks, and
  reading it did not reveal that - the code it described had moved.

Both were invisible to review and obvious in one mutation run, because a mutation run does not
ask what the check says. It asks what the check does.

### SURVIVED is the finding

A mutation that does not turn any check red is the output you came for. Say what it means in
those words: *nothing in this suite notices when the total is computed by subtraction.* That is
a defect that would ship green.

The harness reports survivors as the headline and exits non-zero, deliberately, so a run cannot
be read as "fine" when nothing was protected.

### The four lies a hand-rolled mutation run tells

These are why the harness exists rather than a fresh 30 lines each time. Each one produces a run
that LOOKS like it proved something:

1. **A non-unique anchor.** `String.replace` takes the first match, which may be somewhere else
   entirely. The guard stays green and gets reported as worthless when it was fine.
2. **An unparseable mutant.** Every check fails, for a reason that has nothing to do with the
   defect. Reads exactly like a working guard.
3. **A no-op mutation.** An anchor that is not in the file replaces nothing; a `to` identical to
   `from` changes nothing. Both come back green, and green means "the checks ran against the
   original code".
4. **A baseline that was already red.** Every mutation comes back killed by a failure that was
   already there, and the report calls that full coverage.

All four are refused with a reason rather than guessed at. A refused mutation is counted apart
from a killed one, because a refusal means it never ran.

## Why the known-open register, and what it fixes about `skip`

A reproduction is the most valuable thing an investigation produces: the difference between "we
think X happens" and "run this". A reproduction of an unfixed bug fails. So the suite goes red,
and one of three things happens, all bad:

- The suite stays red, and a permanently red suite teaches everyone to ignore red.
- The reproduction is deleted, and the evidence goes with it.
- It is marked `skip` / `todo` / `xit`, and it stops existing in every way that matters.

The register gives the reproduction a third outcome: **`open`** - counted as neither a pass nor
a failure, named at the end of every run with its reason and its reference.

**And the half that keeps it honest: if a registered check PASSES, the suite FAILS.**

That is the novel part, and it is the answer to what every skip mechanism gets wrong. `skip`,
`todo` and `xit` never expire. Nothing in any of them ever makes a human come back. The day the
bug is fixed - often by accident, in unrelated work - a skipped reproduction stays skipped
forever, and the repository has a permanently ignored test. Making the good news fail the run is
the only thing that forces the visit.

### It has to prove it failed for the documented reason

Classifying on the exit code alone means a crash before the reproduction starts, a broken
import, or an unrelated regression all come out as the same reassuring sentence about a bug we
already know about, and never as a failure. Every entry therefore carries `expect` - the
evidence that this failure is *that* bug. Silence is not an excuse.

## Which one to reach for

- **A check exists and you want to know if it is worth anything** - mutation run.
- **You are about to trust a green suite for something that matters** (a release, a claim in a
  PR description, "the tests prove it works") - mutation run against the specific checks backing
  the claim, not the whole suite.
- **You just fixed a bug and wrote a regression test** - mutation run with exactly one mutation:
  undo the fix. If it survives, the regression test does not test the regression. This is the
  highest-value single use of the mechanism and it costs a minute.
- **You have a reproduction of a bug nobody is fixing today** - known-open register.
- **You are about to `skip` a test** - known-open register, or delete it. Those are the two
  honest options.

## Where it stops, and what it is not

- **It is not a coverage tool and does not want to be.** Nobody should run every possible
  mutation. Three to six hand-chosen mutations against one check, naming defects a person could
  plausibly write, beat a generated thousand.
- **It does not review code.** A survivor says a defect is uncovered. It does not say the code
  is wrong, and it will not find the bug you have not thought of.
- **A mutation run edits the working tree.** It restores in a `finally` and verifies by hash, but
  do not point it at a tree somebody else is building from, and do not run two at once against
  the same repository.
- **It cannot tell a flaky check from a covering one.** A check that fails at random kills every
  mutation. Fix the flake first, or the run is measuring noise.
- **Nothing here detects an entry in the register whose check has been deleted.** The register
  can outlive the reproduction it describes. If this becomes real, add a check that asserts every
  key in `KNOWN_OPEN` is claimed by a check that exists.
- **It does not judge whether a bug is worth fixing.** An entry is a decision to leave something
  broken on purpose, with a name on it. Ask before registering one on somebody else's behalf.
