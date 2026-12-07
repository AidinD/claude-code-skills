// Checks that FAIL on purpose, because they document a bug that is still open.
//
// THE PROBLEM THIS SOLVES. A reproduction is the most valuable thing an investigation produces -
// it is the difference between "we think X happens" and "run this". But a reproduction of an
// unfixed bug fails, and a suite that is permanently red teaches you to ignore red, which is the
// same disease as a flaky check. The usual escapes are worse: deleting the reproduction throws
// the evidence away, and commenting it out leaves a file nobody runs, which rots into a file
// nobody CAN run.
//
// SO: a check listed here is reported as OPEN. It is counted as neither a pass nor a failure,
// it is named at the end of every run with its reason, and it does not turn the suite red.
//
// AND THE HALF THAT KEEPS IT HONEST: if a check listed here PASSES, the suite FAILS. That is not
// a quirk. The bug is fixed at that moment, and the only thing standing between the repository
// and a permanent excuse is that somebody must come back and delete the entry. Making the good
// news fail the run is what forces that visit. Without it this file becomes the place checks go
// to stop mattering - which is what every `skip`, `xit` and `todo` in every test framework
// becomes, because none of them expire.
//
// AND IT HAS TO PROVE IT FAILED FOR THE DOCUMENTED REASON. Classifying on the exit code alone
// makes every other way of failing - a crash before the reproduction starts, a broken import, an
// unrelated regression - come out as the same reassuring sentence about a bug we already know
// about, and never as a failure. The check would be reporting the bug it was TOLD to expect
// rather than the one it saw. So every entry carries `expect`, matched against the evidence the
// run produced: the check's own output for a runner that spawns checks as processes, the thrown
// error for a runner that calls them in-process. Anything that fails without producing that
// evidence is an ordinary failure. Silence is not an excuse.
//
// WHAT BELONGS HERE. Only a check that fails because the PRODUCT is wrong. A check that fails
// because it is badly written, or flaky, or needs a dependency this runner does not install,
// does not belong - the first two are bugs in the check, and the third is a lane problem. Every
// entry names the `ref` that carries the finding (issue, card, commit, doc), so the reason
// cannot quietly become "it has always been like that".
//
// EMPTY IS THE NORMAL STATE, and an empty file is the mechanism working rather than a file
// nobody uses.

/**
 * @typedef {object} OpenEntry
 * @property {string} ref     Where the finding lives: issue number, card id, commit, doc.
 * @property {string} why     One sentence on what is broken. Not "it fails".
 * @property {string|RegExp} [expect]
 *   The evidence that proves this ran and reproduced THE DOCUMENTED BUG rather than breaking
 *   some other way. Defaults to the marker line `OPEN BUG REPRODUCED - <ref>`, which a
 *   process-level check prints on the path where it actually reproduces. For an in-process
 *   runner, match something from the assertion message instead.
 */

/** @type {Readonly<Record<string, OpenEntry>>} */
export const KNOWN_OPEN = Object.freeze({
  // The key is the check's identity in your runner: its file name where checks are files,
  // its test name where they are named tests. Example of the shape, delete when you add a real
  // one:
  //
  // "test-a-live-holders-lock-is-not-taken.mjs": {
  //   ref: "#412",
  //   why: "the lock directory is published before the claim is written into it, so a waiter arriving in that window takes a live holder's lock",
  //   expect: /took a lock whose holder was still alive/,
  // },
});

/** The keys of every registered entry. */
export function knownOpenKeys() {
  return Object.keys(KNOWN_OPEN);
}

/** True when this check is expected to fail because the thing it checks is still broken. */
export function isKnownOpen(key) {
  return Object.hasOwn(KNOWN_OPEN, key);
}

/** The entry for a known-open check, or null. */
export function knownOpenReason(key) {
  return KNOWN_OPEN[key] || null;
}

/**
 * Did this run actually reproduce the documented bug, or just fail?
 *
 * @param {string} key        The check's identity, as registered above.
 * @param {string} evidence   What the run produced: the check's output, or the thrown error.
 * @returns {boolean}
 */
export function reproducedKnownOpen(key, evidence) {
  const entry = KNOWN_OPEN[key];
  if (!entry) {
    return false;
  }
  const want = entry.expect ?? `OPEN BUG REPRODUCED - ${entry.ref}`;
  const text = String(evidence || "");
  return want instanceof RegExp ? want.test(text) : text.includes(want);
}
