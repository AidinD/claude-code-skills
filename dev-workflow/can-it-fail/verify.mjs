// Proves the two mechanisms behave, in the repo they were just installed into.
//
// Not a demo. Every property this skill claims is asserted here against a throwaway fixture
// repository built in a temp directory, using the COPIES that were installed rather than the
// originals - so "it is installed" and "it works here" are the same statement. The mechanisms
// exist to stop a check being trusted before anyone has watched it fail, and a self-check that
// was never watched failing would be the same mistake one level up.
//
//   node <skill>/verify.mjs <installed-lib-dir>
//
// Exits non-zero on the first property that does not hold.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const libDir = path.resolve(process.argv[2] || ".");
const sha = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "OK  " : "FAIL"} - ${what}`);
  if (!cond) {
    failures += 1;
  }
};

const { runMutations } = await import(pathToFileURL(path.join(libDir, "mutate.mjs")).href);

// --- a fixture repository, small enough to read in one screen -----------------------------
const repo = fs.mkdtempSync(path.join(os.tmpdir(), "can-it-fail-"));
fs.mkdirSync(path.join(repo, "src"));

const RECEIPT = `export function receiptLines(items) {
  const lines = items.map((i) => \`\${i.name}  \${(i.cents / 100).toFixed(2)}\`);
  const total = items.reduce((sum, i) => sum + i.cents, 0);
  lines.push(\`TOTAL  \${(total / 100).toFixed(2)}\`);
  return lines;
}
`;

// One check, two assertions, and the difference between them is the whole lesson: the first
// asserts that a BEHAVIOUR happened, the second asserts only that a NAME appeared.
const CHECK = `import { receiptLines } from "./src/receipt.mjs";
let code = 0;
const ok = (c, m) => {
  console.log(\`\${c ? "OK  " : "FAIL"} - \${m}\`);
  if (!c) {
    code = 1;
  }
};
const out = receiptLines([{ name: "tea", cents: 250 }, { name: "bun", cents: 175 }]);
ok(out[0] === "tea  2.50", \`an item line shows its name and amount (\${JSON.stringify(out[0])})\`);
ok(out.some((l) => l.startsWith("TOTAL")), "the receipt has a total line");
process.exit(code);
`;

fs.writeFileSync(path.join(repo, "src/receipt.mjs"), RECEIPT);
fs.writeFileSync(path.join(repo, "check.mjs"), CHECK);
const before = sha(path.join(repo, "src/receipt.mjs"));

console.log("=== mutation harness ===");
const result = runMutations({
  repo,
  checks: ["check.mjs"],
  mutations: [
    {
      label: "an item line loses its amount",
      file: "src/receipt.mjs",
      from: "`${i.name}  ${(i.cents / 100).toFixed(2)}`",
      to: "`${i.name}`",
    },
    {
      label: "the total is computed by subtracting instead of adding",
      file: "src/receipt.mjs",
      from: "sum + i.cents",
      to: "sum - i.cents",
    },
    {
      label: "(refusal) an anchor that appears twice",
      file: "src/receipt.mjs",
      from: "/ 100",
      to: "/ 10",
    },
    {
      label: "(refusal) a mutant that does not parse",
      file: "src/receipt.mjs",
      from: "lines.push(",
      to: "lines.push((",
    },
    {
      label: "(refusal) an anchor that is not in the file",
      file: "src/receipt.mjs",
      from: "return totals;",
      to: "return [];",
    },
    {
      label: "(refusal) a replacement identical to the anchor",
      file: "src/receipt.mjs",
      from: "TOTAL",
      to: "TOTAL",
    },
  ],
});

const labelled = (list) => list.map((x) => (x.mutation ? x.mutation.label : x.label));
const has = (list, needle) => labelled(list).some((l) => l.includes(needle));
const why = (needle) => (result.refused.find((r) => r.mutation.label.includes(needle)) || {}).why || "";

ok(result.baseline.length === 0, "the baseline run is green, so a KILLED mutation means something");
ok(has(result.killed, "loses its amount"), "a mutation the check covers is KILLED");
ok(has(result.survived, "subtracting instead of adding"), "a mutation the check does NOT cover SURVIVES");
ok(result.survived.length === 1, `and it is the only survivor (${labelled(result.survived).join("; ") || "none"})`);
ok(/appears 2 times/.test(why("appears twice")), `a non-unique anchor is refused, not guessed at (${why("appears twice")})`);
ok(/does not parse/.test(why("does not parse")), `an unparseable mutant is refused (${why("does not parse")})`);
ok(/does not appear/.test(why("not in the file")), `an absent anchor is refused (${why("not in the file")})`);
ok(/did not change/.test(why("identical to the anchor")), `a replacement that changes nothing is refused (${why("identical to the anchor")})`);
ok(sha(path.join(repo, "src/receipt.mjs")) === before, "the mutated file is byte-identical to the original afterwards");

// The refusals must be refusals, not quiet passes: a refused mutation never ran, so counting it
// as killed would be the report lying about its own coverage.
ok(result.killed.length === 1 && result.refused.length === 4, `refusals are counted apart from kills (${result.killed.length} killed, ${result.refused.length} refused)`);

// --- and the property that no single mutation can show: a red baseline ---------------------
fs.writeFileSync(path.join(repo, "broken-check.mjs"), `console.log("FAIL - this check was red before anything was mutated");\nprocess.exit(1);\n`);
const redBaseline = runMutations({
  repo,
  checks: ["broken-check.mjs"],
  mutations: [{ label: "anything at all", file: "src/receipt.mjs", from: "sum + i.cents", to: "sum - i.cents" }],
});
ok(redBaseline.baseline.length === 1, "a suite that is ALREADY red refuses the whole run instead of killing every mutation for free");
ok(redBaseline.killed.length === 0 && redBaseline.survived.length === 0, "and reports nothing as killed, because nothing was proved");

// --- known-open, if the node:test adapter was installed ------------------------------------
const adapter = path.join(libDir, "known-open-node-test.mjs");
if (fs.existsSync(adapter)) {
  console.log("\n=== known-open (node --test) ===");
  const kodir = fs.mkdtempSync(path.join(os.tmpdir(), "can-it-fail-ko-"));
  fs.mkdirSync(path.join(kodir, "lib"));
  fs.copyFileSync(adapter, path.join(kodir, "lib/known-open-node-test.mjs"));
  fs.writeFileSync(
    path.join(kodir, "lib/known-open.mjs"),
    `export const KNOWN_OPEN = Object.freeze({
  "the receipt total is wrong when an item is refunded": {
    ref: "#0-fixture",
    why: "a negative line is added instead of subtracted",
    expect: /total was 4.25, expected 0.75/,
  },
});
export function knownOpenKeys() { return Object.keys(KNOWN_OPEN); }
export function isKnownOpen(k) { return Object.hasOwn(KNOWN_OPEN, k); }
export function knownOpenReason(k) { return KNOWN_OPEN[k] || null; }
export function reproducedKnownOpen(k, e) {
  const entry = KNOWN_OPEN[k];
  if (!entry) { return false; }
  const want = entry.expect ?? \`OPEN BUG REPRODUCED - \${entry.ref}\`;
  const t = String(e || "");
  return want instanceof RegExp ? want.test(t) : t.includes(want);
}
`
  );
  const testFile = (body) =>
    `import { knownOpenTest } from "./lib/known-open-node-test.mjs";\nknownOpenTest("the receipt total is wrong when an item is refunded", ${body});\n`;

  const cases = {
    "open.test.mjs": testFile(`() => { throw new Error("total was 4.25, expected 0.75"); }`),
    "fixed.test.mjs": testFile(`() => {}`),
    "other.test.mjs": testFile(`() => { throw new Error("Cannot find module './receipt.mjs'"); }`),
  };
  for (const [name, body] of Object.entries(cases)) {
    fs.writeFileSync(path.join(kodir, name), body);
  }
  const runNode = (file) => {
    const r = spawnSync(process.execPath, ["--test", file], { cwd: kodir, encoding: "utf8" });
    const out = `${r.stdout}\n${r.stderr}`;
    return { code: r.status, out, todo: /^. todo (\d+)/m.exec(out)?.[1], fail: /^. fail (\d+)/m.exec(out)?.[1] };
  };

  const open = runNode("open.test.mjs");
  ok(open.code === 0 && open.fail === "0" && open.todo === "1", `a reproduction of an open bug is a third outcome: not a pass, not a failure (exit ${open.code}, fail ${open.fail}, todo ${open.todo})`);
  ok(/OPEN \(#0-fixture\)/.test(open.out), "and the run names it, with its reference and reason");

  const fixed = runNode("fixed.test.mjs");
  ok(fixed.code !== 0 && /PASSES now/.test(fixed.out), `the same entry FAILS the suite once the bug is fixed (exit ${fixed.code})`);
  ok(/Delete its entry/.test(fixed.out), "and says the entry has to be deleted, which is the only thing that stops an excuse becoming permanent");

  const other = runNode("other.test.mjs");
  ok(other.code !== 0 && /not with the evidence/.test(other.out), `failing some OTHER way is an ordinary failure, not an excuse under the open bug's name (exit ${other.code})`);

  fs.rmSync(kodir, { recursive: true, force: true });
}

fs.rmSync(repo, { recursive: true, force: true });
console.log(failures === 0 ? "\nVERIFY OK - every property holds in this repo" : `\nVERIFY FAILED - ${failures} propert(y/ies) did not hold`);
process.exit(failures === 0 ? 0 : 1);
