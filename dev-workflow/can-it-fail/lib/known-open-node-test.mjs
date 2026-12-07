// The known-open convention, wired into node's built-in test runner.
//
// `node --test` already has a third outcome: a `todo` test is run, its failure is printed, and
// it is counted as neither a pass nor a failure. That half is right and is used as-is here.
//
// The half node does not have is the one that matters: a todo test that starts PASSING is
// reported as a quiet tick and nothing ever makes anyone come back to it. That is how a skip
// becomes permanent. So every registered reproduction gets a second, ORDINARY test beside it
// whose whole job is to fail the day the reproduction stops reproducing - and to fail, too,
// when it failed for a reason nobody documented.
//
// Usage, in an ordinary `*.test.mjs` file:
//
//   import { knownOpenTest } from "./lib/known-open-node-test.mjs";
//
//   knownOpenTest("a live holder's lock is not taken", async () => {
//     ...assertions that throw while the bug is present...
//   });
//
// The name is the key in known-open.mjs. An unregistered name is a hard failure rather than a
// self-granted excuse: registering is the act that makes somebody write down the ref and the
// reason.
import { test } from "node:test";
import { knownOpenReason, reproducedKnownOpen } from "./known-open.mjs";

/**
 * Register a check that is expected to fail because the product is still broken.
 *
 * @param {string} name  The key in KNOWN_OPEN, and the test's name.
 * @param {(t: any) => any} fn  The reproduction. It must throw while the bug is present.
 */
export function knownOpenTest(name, fn) {
  const entry = knownOpenReason(name);
  if (!entry) {
    test(name, () => {
      throw new Error(
        `This check is registered as known-open in code but has no entry in known-open.mjs, so nothing records WHY it is allowed to fail or WHEN that stops being true. Add an entry with a ref and a reason, or make it an ordinary test.`
      );
    });
    return;
  }

  // The outcome is captured here rather than re-derived, because the reproduction must run
  // exactly once: several of these are slow, and a few mutate state that cannot be set up twice.
  let outcome = null;

  test(name, { todo: `open bug ${entry.ref} - ${entry.why}` }, async (t) => {
    try {
      await fn(t);
      outcome = { threw: false, evidence: "" };
    } catch (err) {
      outcome = { threw: true, evidence: `${err?.message || err}\n${err?.stack || ""}` };
      // Rethrown so node prints the assertion under the todo line. A reader has to be able to
      // see what the bug currently does, not just that something is open.
      throw err;
    }
  });

  // Registered second and on purpose: node runs the tests in a file in order, so by the time
  // this one runs the reproduction above has finished and left its verdict behind.
  test(`known-open entry for "${name}" is still needed`, () => {
    // An in-process reproduction produces a thrown error, never the printed marker line that a
    // process-level check uses, so the default `expect` cannot match here. Left to default it,
    // every such entry would be excused as "failed for an undocumented reason" no matter what
    // it did, which is a correct-looking failure for the wrong reason - the exact thing the
    // evidence rule exists to stop.
    if (entry.expect === undefined) {
      throw new Error(
        `The known-open entry for "${name}" has no \`expect\`. A reproduction that runs in-process is judged on the error it throws, so the entry has to say which error means "the documented bug" - otherwise any crash is excused under ${entry.ref}'s name.`
      );
    }
    if (outcome === null) {
      throw new Error(
        `The reproduction "${name}" never ran, so its known-open entry proved nothing this run. A filter, a bail-out or a crash before it started will do this - find out which before trusting the green.`
      );
    }
    if (!outcome.threw) {
      throw new Error(
        `"${name}" PASSES now, so the bug behind ${entry.ref} is fixed: ${entry.why}\n` +
          `Delete its entry from known-open.mjs and let the check be an ordinary test. This failure is the good news, and it is deliberately loud because an excuse that never expires is how a skipped test becomes a permanently ignored one.`
      );
    }
    if (!reproducedKnownOpen(name, outcome.evidence)) {
      throw new Error(
        `"${name}" failed, but not with the evidence its known-open entry documents (${String(entry.expect ?? `OPEN BUG REPRODUCED - ${entry.ref}`)}).\n` +
          `It is being excused under ${entry.ref}'s name for a failure that may have nothing to do with it - a broken import, a crash before the reproduction starts, or an unrelated regression all look like this. Read the failure above before assuming it is the known bug.`
      );
    }
    // Said only once it is true. Printing it before running the reproduction announces an open
    // bug on the run where the bug turned out to be fixed.
    console.log(`OPEN (${entry.ref}) ${name} - ${entry.why}`);
  });
}
