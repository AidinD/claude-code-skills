// Mutation testing, as one helper instead of a fresh script every time.
//
// THE DISCIPLINE THIS ENCODES: break the code deliberately and watch the check go red. A check
// nobody has watched fail is not evidence. A test written after the fix asserts what its author
// already believed, and stays green against code that no longer does the thing.
//
// It exists because the same 30 lines get written by hand over and over, and hand-rolled
// versions get four different things wrong - each of which makes a run LIE:
//
//   NON-UNIQUE ANCHOR   `String.replace` takes the FIRST match. An anchor that appears more
//                       than once mutates an unrelated call site, the guard stays green, and
//                       it gets reported as worthless when it was fine. Anchors must be unique
//                       here, and a duplicate is an error rather than a coin flip.
//
//   BROKEN MUTANT       a mutation that leaves the file unparseable makes every check fail for
//                       the wrong reason, which reads exactly like a working guard. The mutant
//                       is syntax-checked before the run counts.
//
//   NO-OP MUTATION      an anchor that is not present at all replaces nothing, the run is
//                       green, and that looks identical to a guard that does not catch the
//                       defect. Refused up front - as is a replacement that leaves the file
//                       byte-identical, which is the same lie spelled differently.
//
//   RED BEFORE YOU START  if the checks were ALREADY failing, every mutation comes back KILLED
//                       and the run reads as total coverage while proving nothing at all. The
//                       baseline is run first, and a failing one refuses the whole session.
//
// And the thing every hand-rolled version gets right but only by remembering: the original is
// restored in a `finally` and verified by hash, because a half-mutated source left behind is
// worse than no mutation run at all.
//
// SURVIVED IS THE FINDING. A mutation that does not turn the check red is the whole point of
// running one: it says the guard does not cover that defect. This reports survivors as the
// headline rather than burying them, and exits non-zero, so a mutation run cannot be read as
// "fine" when nothing was actually being protected.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

// Several output shapes are common, and a fourth is always somebody's own, so anchoring on one
// of them reports "0 failing" for checks that failed loudly. That is not cosmetic: a mutation
// KILLED with no visible reason may have been killed by a crash rather than by the assertion,
// which is a green run that proves nothing - the same class of lie the rest of this file
// refuses. Override it with `failLine` when your suite says failure some other way.
const DEFAULT_FAIL_LINE = /^\s*(?:\[[^\]]+\]\s*)?(?:FAIL|not ok\b|✖|VERIFY FAILED|AssertionError)/;

/**
 * @typedef {object} Mutation
 * @property {string} label   What this breaks, in a few words. Printed as-is.
 * @property {string} file    Repo-relative path to mutate.
 * @property {string} from    The exact text to replace. MUST occur exactly once.
 * @property {string} to      What to put there.
 */

/**
 * Run each mutation, run the checks, restore, and report which mutations SURVIVED.
 *
 * Give EITHER `checks` (repo-relative files, each run with node) OR `command` (argv for your
 * own runner, e.g. ["npm", "test"] or ["node", "--test", "test/lock.test.mjs"]). Naming one
 * check file is almost always better than running the whole suite: it is faster, and a
 * mutation killed by the whole suite tells you something failed, while a mutation killed by
 * one named check tells you WHICH guard holds.
 *
 * @param {object} args
 * @param {string} args.repo              Absolute path to the repository root.
 * @param {string[]} [args.checks]        Repo-relative check files, run as `node <file>`.
 * @param {string[]} [args.command]       Alternative: argv to run instead, from the repo root.
 * @param {Mutation[]} args.mutations
 * @param {Record<string,string>} [args.env]   Extra environment for the checks.
 * @param {RegExp} [args.failLine]        How a failing line looks in your suite's output.
 * @returns {{survived: Mutation[], killed: Mutation[], refused: {mutation: Mutation, why: string}[], baseline: object[]}}
 */
export function runMutations({ repo, checks, command, mutations, env = {}, failLine = DEFAULT_FAIL_LINE }) {
  if ((checks && command) || (!checks && !command)) {
    throw new Error("runMutations needs exactly one of `checks` (files to run with node) or `command` (argv for your runner)");
  }

  const originals = new Map();
  const survived = [];
  const killed = [];
  const refused = [];

  const readFile = (rel) => fs.readFileSync(path.join(repo, rel), "utf8");
  const writeFile = (rel, body) => fs.writeFileSync(path.join(repo, rel), body);

  const runOne = (label, argv) => {
    const r = spawnSync(argv[0], argv.slice(1), {
      cwd: repo,
      encoding: "utf8",
      shell: false,
      env: { ...process.env, ...env },
    });
    const lines = String(r.stdout || "")
      .concat("\n", String(r.stderr || ""))
      .split("\n")
      .filter((l) => failLine.test(l));
    if (r.status === 0) {
      return null;
    }
    return {
      check: label,
      count: lines.length,
      first: (lines[0] || "(no failing line matched - it may have thrown, or your suite words it differently)").trim().slice(0, 160),
    };
  };

  const runChecks = () => {
    const failures = [];
    if (command) {
      const f = runOne(command.join(" "), command);
      if (f) {
        failures.push(f);
      }
      return failures;
    }
    for (const check of checks) {
      const f = runOne(check, [process.execPath, path.join(repo, check)]);
      if (f) {
        failures.push(f);
      }
    }
    return failures;
  };

  // BASELINE FIRST. A suite that is already red kills every mutation for free, and the report
  // then says "every one of these defects is covered" about a run in which nothing was covered
  // by anything. Nothing else in this file can detect that, because a killed mutation looks
  // identical either way.
  const baseline = runChecks();
  if (baseline.length > 0) {
    return { survived: [], killed: [], refused: [], baseline };
  }

  try {
    for (const m of mutations) {
      let source;
      try {
        source = readFile(m.file);
      } catch (err) {
        refused.push({ mutation: m, why: `cannot read ${m.file}: ${err.message}` });
        continue;
      }
      if (!originals.has(m.file)) {
        originals.set(m.file, source);
      }

      // A mutation with no label prints `SURVIVED undefined`, and a survivor nobody can name
      // is the one result here that MUST be actionable - it is the finding. Refused rather
      // than defaulted, because inventing a label ("mutation 3") hides the caller's mistake.
      if (typeof m.label !== "string" || m.label.trim().length === 0) {
        refused.push({ mutation: m, why: "the mutation has no `label`, so its result could not be attributed to anything - name what it breaks" });
        continue;
      }

      // Uniqueness, before anything else. This is the failure that reports a good guard as bad.
      const hits = source.split(m.from).length - 1;
      if (hits === 0) {
        refused.push({ mutation: m, why: "the anchor does not appear in the file - the mutation would change nothing, and a green run would mean nothing" });
        continue;
      }
      if (hits > 1) {
        refused.push({ mutation: m, why: `the anchor appears ${hits} times - replace() would take the first, which may not be the one you mean. Make it unique.` });
        continue;
      }

      const mutated = source.replace(m.from, m.to);
      // The anchor was there, it was unique, and the file came out the same: `to` equals
      // `from`. Same lie as an absent anchor, one step further along, and it slips past the
      // uniqueness test that catches the other spelling of it.
      if (mutated === source) {
        refused.push({ mutation: m, why: "`to` is identical to `from`, so the file did not change - the checks would be running against the original code" });
        continue;
      }
      writeFile(m.file, mutated);

      // A mutant that does not parse fails every check for the wrong reason - but ONLY files
      // node can parse get this gate. Running `node --check` on everything refuses a perfectly
      // good mutation of a YAML workflow with an unknown-extension error, and refusing a VALID
      // mutation is the same class of lie as accepting a broken one: the run reports nothing
      // while looking like it reported something.
      if (/\.(js|mjs|cjs)$/.test(m.file)) {
        const parsed = spawnSync(process.execPath, ["--check", path.join(repo, m.file)], { encoding: "utf8" });
        if (parsed.status !== 0) {
          writeFile(m.file, source);
          refused.push({ mutation: m, why: `the mutated file does not parse, so a red run would prove nothing: ${String(parsed.stderr || "").split("\n")[1] || ""}`.trim() });
          continue;
        }
      }

      const failures = runChecks();
      writeFile(m.file, source);

      if (failures.length === 0) {
        survived.push(m);
      } else {
        killed.push({ ...m, failures });
      }
    }
  } finally {
    // Restored whatever happened, and verified rather than assumed - an interrupted run must
    // not be able to leave an edited tree behind.
    for (const [rel, body] of originals) {
      writeFile(rel, body);
      const back = readFile(rel);
      if (sha(back) !== sha(body)) {
        throw new Error(`RESTORE FAILED for ${rel} - the file on disk does not match what was read. Fix it by hand before doing anything else.`);
      }
    }
  }

  return { survived, killed, refused, baseline: [] };
}

/**
 * Run them and print a report. Returns the process exit code to use: non-zero if any mutation
 * survived or was refused, because both mean the run did not prove what it looks like it did.
 */
export function reportMutations(result) {
  const { survived, killed, refused, baseline = [] } = result;

  if (baseline.length > 0) {
    console.log("BASELINE RED - nothing was mutated, because the checks already fail on unmodified code:");
    for (const f of baseline) {
      console.log(`         ${f.check}: ${f.count} failing - ${f.first}`);
    }
    console.log("");
    console.log("Every mutation would have come back KILLED by a failure that was already there,");
    console.log("and the report would have called that full coverage. Get the suite green first.");
    return 1;
  }

  // The missing-label refusal has, by definition, no label to print - so every line falls back
  // to something that identifies the mutation anyway. A report line nobody can trace back to a
  // mutation is the same as no line.
  const name = (m) =>
    typeof m?.label === "string" && m.label.trim() ? m.label : `(unlabelled) ${m?.file || "?"}: ${String(m?.from || "").split("\n")[0].slice(0, 60)}`;
  for (const k of killed) {
    const f = k.failures[0];
    console.log(`KILLED   ${name(k)}`);
    console.log(`         ${f.check}: ${f.count} failing - ${f.first.replace(/^FAIL\s*-\s*/, "")}`);
  }
  for (const r of refused) {
    console.log(`REFUSED  ${name(r.mutation)}`);
    console.log(`         ${r.why}`);
  }
  for (const s of survived) {
    console.log(`SURVIVED ${name(s)}`);
    console.log(`         nothing went red, so no check covers this defect`);
  }
  console.log("");
  // Survivors and refusals are BOTH failures of the run, and they mean different things: a
  // survivor is a gap in the checks, a refusal is a mutation that never ran. Describing every
  // non-clean run as a survivor sends the reader looking for a coverage gap that is not there.
  const bad = survived.length + refused.length;
  if (bad === 0) {
    console.log(`all ${killed.length} mutation(s) killed - every one of these defects is covered`);
    return 0;
  }
  const parts = [`${killed.length} killed`];
  if (survived.length > 0) {
    parts.push(`${survived.length} SURVIVED (a gap in the checks, not a pass)`);
  }
  if (refused.length > 0) {
    parts.push(`${refused.length} refused (never ran, so it proved nothing either way)`);
  }
  console.log(parts.join(", "));
  return 1;
}
