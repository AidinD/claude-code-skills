// Put the two mechanisms into a repository that does not have them.
//
//   node <skill>/install.mjs [target-repo] [--into <dir>] [--dry-run] [--no-verify]
//
// It copies files, prints the wiring it cannot write itself, and then PROVES the copies work in
// the target by running verify.mjs. A green install that has not been watched failing is
// exactly what this skill exists to refuse, so the proof is the last step rather than an option.
//
// It never overwrites known-open.mjs. That file holds the repository's own entries, and an
// upgrade that silently discards a list of open bugs would do more harm than the skill does
// good.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? null : args[i + 1];
};
const positional = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--into");

const repo = path.resolve(positional[0] || process.cwd());
const dryRun = flag("--dry-run");

if (!fs.existsSync(repo)) {
  console.error(`No such directory: ${repo}`);
  process.exit(2);
}

// --- what kind of suite is this? ------------------------------------------------------------
// The mutation harness works anywhere. The known-open convention needs a seam in whatever runs
// the checks, and there are exactly two shapes of that seam, so the install has to know which.
let pkg = {};
try {
  pkg = JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8"));
} catch {
  /* not a node package, or no manifest - the mutation half still applies */
}
const testScript = pkg?.scripts?.test || "";
const usesNodeTest = /\bnode\b[^&|]*--test/.test(testScript);

const defaultInto = fs.existsSync(path.join(repo, "test"))
  ? "test/lib"
  : fs.existsSync(path.join(repo, "scripts"))
    ? "scripts/checks-lib"
    : "test/lib";
const into = value("--into") || defaultInto;
const destDir = path.join(repo, into);

const files = ["lib/mutate.mjs", "lib/known-open.mjs"];
if (usesNodeTest) {
  files.push("lib/known-open-node-test.mjs");
}

console.log(`repo:    ${repo}`);
console.log(`runner:  ${testScript ? JSON.stringify(testScript) : "(no test script in package.json)"}`);
console.log(`shape:   ${usesNodeTest ? "node's built-in test runner - the known-open adapter fits directly" : "your own runner - the known-open wiring is printed below and has to be pasted in"}`);
console.log(`into:    ${into}/`);
console.log("");

const copied = [];
const kept = [];
for (const rel of files) {
  const name = path.basename(rel);
  const dest = path.join(destDir, name);
  // known-open.mjs carries the entries. Replacing it would delete a record of open bugs.
  if (fs.existsSync(dest)) {
    kept.push(`${into}/${name} already exists - left alone`);
    continue;
  }
  if (!dryRun) {
    fs.mkdirSync(destDir, { recursive: true });
    fs.copyFileSync(path.join(here, rel), dest);
  }
  copied.push(`${into}/${name}`);
}

// A runnable starter beats a snippet in a document: the thing people edit is the thing that is
// already in the repo and already runs.
const starterPath = path.join(destDir, "mutate-example.mjs");
if (!fs.existsSync(starterPath)) {
  const starter = `// A mutation run. Copy this per investigation, or keep one per area of the code.
//
//   node ${into}/mutate-example.mjs
//
// Each mutation is a defect you believe the checks below would catch. Running it is how you
// find out. SURVIVED is the finding: it names a defect that would ship green.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runMutations, reportMutations } from "./mutate.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "${"../".repeat(into.split("/").filter(Boolean).length).replace(/\/$/, "")}");

// The paths below are placeholders. Left unedited they would produce a refusal about an anchor
// that is not in a file that does not exist, which is a true report of the wrong thing.
if (!fs.existsSync(path.join(repo, "src/receipt.mjs"))) {
  console.log("Edit this file first: point \`file\` at a real module, \`checks\`/\`command\` at the check that should catch the defect, and write mutations you believe that check would kill.");
  process.exit(2);
}

const result = runMutations({
  repo,
  // EITHER the checks that should catch these defects (each run with node)...
  ${usesNodeTest ? '// checks: ["test/receipt.test.mjs"],' : 'checks: ["test/receipt.test.mjs"],'}
  // ...OR the command your suite runs. Naming the one check that should catch it is better:
  // a mutation killed by the whole suite says something failed, a mutation killed by one named
  // check says WHICH guard holds.
  ${usesNodeTest ? 'command: ["node", "--test", "test/receipt.test.mjs"],' : '// command: ["npm", "test"],'}
  mutations: [
    {
      label: "the total is added up in the wrong direction",
      file: "src/receipt.mjs",
      from: "sum + i.cents",
      to: "sum - i.cents",
    },
  ],
});

process.exit(reportMutations(result));
`;
  if (!dryRun) {
    fs.mkdirSync(destDir, { recursive: true });
    fs.writeFileSync(starterPath, starter);
  }
  copied.push(`${into}/mutate-example.mjs`);
} else {
  kept.push(`${into}/mutate-example.mjs already exists - left alone`);
}

for (const c of copied) {
  console.log(`${dryRun ? "would write" : "wrote"}  ${c}`);
}
for (const k of kept) {
  console.log(`kept       ${k}`);
}

// --- the part an installer cannot write for you ---------------------------------------------
console.log("");
if (usesNodeTest) {
  console.log("KNOWN-OPEN: nothing to wire. In the check that reproduces an unfixed bug, write");
  console.log("");
  console.log(`    import { knownOpenTest } from "./lib/known-open-node-test.mjs";`);
  console.log("");
  console.log('    knownOpenTest("<the same string you registered>", async () => { ...the reproduction... });');
  console.log("");
  console.log(`and add the entry in ${into}/known-open.mjs. An unregistered name fails rather than excusing itself.`);
} else {
  console.log("KNOWN-OPEN: your runner decides pass and fail, so it has to learn the third outcome.");
  console.log("Where it turns one check's exit code and output into a verdict, classify like this:");
  console.log("");
  console.log(`    import { isKnownOpen, knownOpenReason, reproducedKnownOpen } from "./${into}/known-open.mjs";`);
  console.log("");
  console.log("    const knownOpen = [];");
  console.log("    const fixedButStillListed = [];");
  console.log("");
  console.log("    const verdict = (file, exitCode, output) => {");
  console.log("      if (!isKnownOpen(file)) {");
  console.log('        return exitCode === 0 ? "ok" : "FAIL";');
  console.log("      }");
  console.log("      if (exitCode === 0) {");
  console.log("        // The good news, and it FAILS the run: the bug is gone and the entry must go with it.");
  console.log("        fixedButStillListed.push({ file, ...knownOpenReason(file) });");
  console.log('        return "FIXED";');
  console.log("      }");
  console.log("      if (reproducedKnownOpen(file, output)) {");
  console.log("        knownOpen.push({ file, ...knownOpenReason(file) });");
  console.log('        return "open";   // counted as neither a pass nor a failure');
  console.log("      }");
  console.log('      return "FAIL";     // it failed some other way, and that is not excused');
  console.log("    };");
  console.log("");
  console.log("Then: count `open` in neither total, name every open check at the end of the run with its");
  console.log("reason, and exit non-zero when `fixedButStillListed` is not empty.");
  console.log("");
  console.log("The reproduction itself must print its marker on the path where it actually reproduces:");
  console.log("");
  console.log('    console.log(`OPEN BUG REPRODUCED - ${ref}`);');
}

if (dryRun) {
  console.log("\n--dry-run: nothing was written, and nothing was proved either.");
  process.exit(0);
}

if (flag("--no-verify")) {
  console.log("\n--no-verify: the copies are in place but have not been watched working. Run:");
  console.log(`    node ${path.relative(repo, path.join(here, "verify.mjs")).replace(/\\/g, "/")} ${into}`);
  process.exit(0);
}

console.log("\n--- proving the installed copies actually behave ---\n");
const v = spawnSync(process.execPath, [path.join(here, "verify.mjs"), destDir], { encoding: "utf8", stdio: "inherit" });
process.exit(v.status ?? 1);
