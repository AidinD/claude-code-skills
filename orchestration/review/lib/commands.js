// What a command is worth as evidence, judged from the command itself.
//
// Both predicates here are deliberately narrow and deliberately name-based. A broader
// guess in either direction is worse than none: one that cries wolf on a correct
// command teaches people to ignore it, and one that waves through a subset teaches
// them to trust a number that is not true.

/**
 * Shell tricks that turn a real command into a guaranteed pass.
 *
 * Checks are spawned through a shell, so `node test.mjs || exit 0` exits 0 whatever
 * the test does - a GENUINE signed green, from a command that cannot fail. And the
 * command was truncated on screen, so the tail that did the work was rendered off the
 * end of the line.
 *
 * This is the attack that needed no forgery at all. It was detected and then ignored:
 * the flag was carried alongside the result while the pass/fail decision came purely
 * from the exit code, so `node test.mjs || exit 0` read "Checks passing (1/1)", landed
 * under "Ready to stamp", counted zero towards anything unconfirmed, raised no badge,
 * and signed off on one click.
 *
 * It FLAGS rather than refuses the write: a legitimate command can contain a pipe, and
 * a check that refuses to be written is a check that gets deleted. The teeth are at
 * scoring time, where such a check can never be a pass however green it went.
 */
const PASS_FORCING_PATTERNS = [
  { re: /\|\|/, why: "|| always-succeeds fallback" },
  { re: /;\s*(exit\s+0|true)\b/, why: "; exit 0 appended" },
  { re: /\|\s*true\b/, why: "piped to true" },
  { re: /--passWithNoTests\b/, why: "--passWithNoTests" },
  { re: /\bexit\s+0\s*$/, why: "ends in exit 0" },
];

/** Why this command cannot be trusted to fail, or null. */
export function passForcingReason(cmd) {
  const s = String(cmd || "");
  for (const { re, why } of PASS_FORCING_PATTERNS) {
    if (re.test(s)) {
      return why;
    }
  }
  return null;
}

/**
 * True for a command that runs the project's whole test suite rather than one file.
 *
 * THE RUNNER IS CHECKED FIRST. `node scripts/run-tests.mjs` names a .mjs file and IS
 * the whole suite, so a "names a specific file" rule rejected a repo's own canonical
 * way of running everything.
 *
 * Then filters, because a filter argument turns the runner into a SUBSET of the suite,
 * which is exactly what this predicate exists to distinguish: `npm run test:fast --
 * worktree` ran 2 of 49 files and was accepted as the whole suite. Anything left after
 * the runner that is not a flag, not the `--` separator and not a run-everything
 * wildcard selects a subset.
 */
export function runsWholeSuite(cmd) {
  const c = String(cmd || "").trim();
  const runner = /\brun-tests(\.[cm]?js)?\b|\bnpm (run )?test\b|\byarn test\b|\bpnpm (run )?test\b|\bvitest run\b|\bjest\b|\bpytest\b|\bcargo test\b|\bdotnet test\b|\bgo test\b/.test(c);
  if (!runner) {
    return false;
  }
  // GREEDY, not lazy. A lazy prefix takes the EARLIEST runner-ish token in the string,
  // and a PATH says "test" long before the command does: `node skills/review/test/run-tests.mjs`
  // was stripped at the directory, leaving `/run-tests.mjs` behind - which then read as a
  // filter selecting a single file. So the caveat cried wolf on a command that really is
  // the whole suite, which is exactly what teaches people to ignore it.
  const withoutRunner = c.replace(/^.*\b(run-tests(\.[cm]?js)?|test(:[a-z0-9-]+)?|vitest run|jest|pytest|cargo test|dotnet test|go test)\b/, "");
  const args = withoutRunner.split(/\s+/).filter(Boolean);
  const filters = args.filter((a) => a !== "--" && a !== "run" && !a.startsWith("-") && !a.includes("..."));
  return filters.length === 0;
}
