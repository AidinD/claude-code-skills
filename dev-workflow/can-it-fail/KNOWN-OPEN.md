# Registering a check that fails on purpose

An entry in `known-open.mjs` is a decision to leave something broken, in writing, with a name on
it and an expiry that fires by itself. Treat it as a decision, not as bookkeeping.

## What belongs, and what does not

**Belongs:** a check that fails because the PRODUCT is wrong, and nobody is fixing it today.

**Does not belong,** and each of these has a different right answer:

| Not this | Because | Do this instead |
|---|---|---|
| A badly written check | The bug is in the check | Fix the check |
| A flaky check | It does not fail *for* a reason | Fix the flake or delete it |
| A check needing a dependency this runner has no way to install | That is a lane problem, not an open bug | Move it to the lane that can run it, or gate it |
| A feature that is not built yet | There is no bug; there is unwritten code | An issue, not a register entry |
| A check somebody wants to stop looking at | This is the exact thing the register exists to prevent | Say that out loud instead |

The register is not a quarantine for inconvenient checks. The moment it becomes one, the suite
has a place where checks go to stop mattering, which is what it was built to prevent.

## The entry

```js
export const KNOWN_OPEN = Object.freeze({
  "test-a-live-holders-lock-is-not-taken.mjs": {
    ref: "#412",
    why: "the lock directory is published before the claim is written into it, so a waiter arriving in that two-syscall window takes a live holder's lock",
    expect: /took a lock whose holder was still alive/,
  },
});
```

- **The key** is the check's identity in your runner: the file name where checks are files, the
  test's name where they are named tests.
- **`ref`** is where the finding lives - issue, card, commit, document. Required, because
  without it the reason quietly becomes "it has always been like that".
- **`why`** is one sentence on what is broken, in terms of the product. Not "it fails". Somebody
  reading the run output six weeks from now has only this sentence.
- **`expect`** is the evidence that this run reproduced *that* bug rather than breaking some
  other way.

## `expect` is the whole honesty mechanism

Without it, every way of failing is excused under the open bug's name: a broken import, a crash
before the reproduction starts, an unrelated regression. The check would be reporting the bug it
was TOLD to expect rather than the one it saw, and that is a green-looking run that proves
nothing - the same class of lie as a mutation that never ran.

The evidence differs by runner shape, and only in where it comes from:

- **Checks run as processes** (each check is its own `node` process): the evidence is the
  check's own output, and the check must print
  ```
  OPEN BUG REPRODUCED - <ref>
  ```
  on the path where it *actually* reproduces - not at the top of the file. This line is the
  default `expect`, so an entry may omit the field. The `ref` in the line is the `ref` in the
  entry, so a marker cannot drift away from the thing it excuses.
- **Checks run in-process** (`node --test` and friends): the evidence is the error the
  reproduction throws, so `expect` must match the assertion message. It is required there, and
  an entry without it fails rather than matching nothing.

Make `expect` specific enough to be wrong. `/error/` excuses everything.

## Wiring, by runner shape

### node's built-in test runner

`node --test` already has the third outcome: a `todo` test runs, its failure is printed, and it
counts as neither a pass nor a failure. That half is used as-is. The half node does not have is
the expiry, so the adapter registers a second, ordinary test beside the reproduction whose only
job is to fail when the reproduction stops reproducing.

```js
import { knownOpenTest } from "./lib/known-open-node-test.mjs";

knownOpenTest("the receipt total is wrong when an item is refunded", async () => {
  // ...assertions that throw while the bug is present...
});
```

An unregistered name fails rather than excusing itself. Registering is the act that makes
somebody write down the ref and the reason, so it cannot be skipped.

### Your own runner

`install.mjs` prints the classifier to paste where your runner turns one check's exit code and
output into a verdict. Three obligations come with it, and dropping any one of them dismantles
the mechanism:

1. `open` is counted in **neither** total. Counting it as a pass makes the suite lie about how
   much is working; counting it as a failure puts you back to a permanently red suite.
2. Every open check is **named at the end of the run**, with its reason. A third outcome nobody
   reads is a silent one.
3. A registered check that passes sets a flag that makes the whole run **exit non-zero**, with
   the message that the entry has to be deleted.

## The moment the entry is removed

The run says:

```
1 check(s) listed as open now PASS - the bug is fixed, so remove the entry from known-open.mjs
```

This is the good news, and it is deliberately loud. Do exactly two things: delete the entry, and
leave the check in place as an ordinary test. It is now a regression test for a bug that really
happened, written before the fix, which is the best kind there is.

Do not re-register it "until we are sure". That is where the mechanism turns back into a skip.

## What this does not do

Nothing detects an entry whose check has been deleted - the register can outlive the
reproduction it describes. For a process-level runner this is cheap to add (the runner already
has the full list of check files; assert every key in `KNOWN_OPEN` matches one). For a per-file
in-process runner it is not, because no single file can see the whole run.
