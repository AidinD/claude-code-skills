# Writing a mutation that proves something

The harness refuses the four ways a run lies about itself. It cannot refuse the fifth: a
mutation that breaks something nobody claimed to check. That one is judgment, and it is this
file.

## The rule for choosing one

**A mutation must be a defect a person could plausibly write, aimed at a claim a check actually
makes.**

Both halves matter.

- *Plausible defect*: an off-by-one, an inverted comparison, a dropped `await`, a sign flip, a
  short-circuit that returns early, a guard that was never reinstated after debugging. Not
  `return undefined` from the middle of a module - nobody writes that, and killing it proves
  nothing about the checks.
- *Aimed at a claim*: name the sentence in the check you expect to go red before you run it.
  If you cannot name it, you are not testing a check, you are fishing.

Write the expected verdict down before the run. A mutation whose result you could not predict
teaches you something either way; a mutation whose result you predicted wrongly teaches you
more, and only if you wrote the prediction first.

## Mutations that earn their keep

| Shape | Example | What a survivor proves |
|---|---|---|
| **Invert a decision** | `if (ok)` to `if (!ok)` | The branch is never distinguished - both sides pass the check. |
| **Flip a sign or a direction** | `sum + x` to `sum - x`, `a < b` to `a > b` | The check asserts shape, not value. |
| **Weaken a guard** | delete a `throw`, turn a rejection into a warning | Nothing asserts the refusal. The happy path is the only path checked. |
| **Drop a step** | remove an `await`, skip a write, return before a side effect | The check asserts the return value and never looks at the effect. |
| **Break an identity** | change what is compared, or compare a value with itself | The classic: the check compares two things that a refactor made the same thing. |
| **Rename a thing the check looks for** | change a label, a field name, an event name | A KILL here is worth reading twice - see below. |

## A kill is not automatically good news

The last row is the trap. If the only mutation your check kills is a renamed string, the check
asserts a NAME rather than a BEHAVIOUR: it will go red when someone edits a label and stay green
when the feature breaks. That is not coverage, it is a spelling test.

**A check should kill behaviour mutations and be indifferent to cosmetic ones.** A check that
does the reverse is worse than no check, because it produces noise on harmless edits and silence
on real ones.

So run both kinds on purpose: one mutation that breaks the behaviour, one that only changes a
name. What each does tells you what the check is actually made of.

## Reading the report

```
KILLED   the total is added up in the wrong direction
         test/receipt.test.mjs: 1 failing - the receipt total is the sum of its items (4.25 !== 0.75)
REFUSED  an anchor that appears twice
         the anchor appears 2 times - replace() would take the first, which may not be the one you mean.
SURVIVED the item amount is formatted with no decimals
         nothing went red, so no check covers this defect
```

- **KILLED** with a named failing assertion: that guard holds, and you now know which line is
  holding it. **KILLED with no failing line printed** deserves a look - the mutant may have
  crashed the check rather than failing its assertion, which is a red run that proves nothing.
- **REFUSED**: the mutation never ran. It is not a pass and it is not a failure. Fix the
  mutation and run it again.
- **SURVIVED**: the finding. Say it in words - *nothing notices when X* - then decide whether to
  strengthen the existing check or accept the gap on purpose. Accepting it is allowed. Accepting
  it silently is not.

## Scope: one check, not the suite

Point `checks` at the one check that should catch the defect, not at `npm test`.

A mutation killed by the whole suite tells you *something* failed. A mutation killed by one
named check tells you *which guard holds*, which is the thing you are trying to find out. It is
also ten to a hundred times faster, which decides whether the run happens at all.

Use `command: ["npm", "test"]` only when you genuinely want to know whether anything anywhere
notices.

## The API

```js
import { runMutations, reportMutations } from "./lib/mutate.mjs";

const result = runMutations({
  repo,                                  // absolute path to the repository root
  checks: ["test/receipt.test.mjs"],     // repo-relative, each run as `node <file>`
  // command: ["node", "--test", "test/receipt.test.mjs"],   // ...or your own runner's argv
  mutations: [
    { label: "the total is added up in the wrong direction",
      file: "src/receipt.mjs",
      from: "sum + i.cents",             // must appear EXACTLY once in the file
      to:   "sum - i.cents" },
  ],
  env: {},                               // extra environment for the checks
  failLine: /^FAIL/,                     // how a failing line looks in your suite, if not the default
});

process.exit(reportMutations(result));   // non-zero if anything survived or was refused
```

`label` is required, not defaulted. A survivor nobody can name is the one result here that must
be actionable, and inventing "mutation 3" would hide the caller's mistake instead of showing it.

## Two things to know before running one

**It edits the working tree.** Originals are restored in a `finally` and verified by hash, and a
restore that does not match throws rather than continuing. Still: do not run it against a tree
somebody is building from, and never two runs at once against the same repository.

**A red baseline refuses the whole run.** If the checks fail before anything is mutated, nothing
is mutated at all. Get to green first; there is no useful mutation run from a red suite.
