#!/usr/bin/env node
// Every test here pins a rule to the FAILURE IT PREVENTS, not to its implementation.
// A test that asserts the shape of a message is a test that has to be rewritten every
// time the message improves; a test that asserts "a command which cannot fail is never
// scored as a pass" survives any rewording and fails for the only reason that matters.
//
//   node test/run-tests.mjs

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "review-test-"));
process.env.REVIEW_HOME = home;
const { recordsDir } = await import("../lib/paths.js");
const RECORDS = recordsDir(home);
fs.mkdirSync(RECORDS, { recursive: true });

const { writeRecord, readRecord, admissibilityProblems, readabilityProblems, intentProblems, caveats, listRecords } =
  await import("../lib/records.js");
const { gauntlet, signCheckRun, blastRadiusChanged, STALE_REASONS } = await import("../lib/checks.js");
const { buildQueue, bandOf } = await import("../lib/queue.js");
const { renderPage } = await import("../lib/page.js");
const { passForcingReason, runsWholeSuite } = await import("../lib/commands.js");

let passed = 0;
const failures = [];
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`OK   ${name}`);
  } catch (err) {
    failures.push(`${name}: ${err.message}`);
    console.log(`FAIL ${name}\n       ${err.message}`);
  }
}
function assert(cond, msg) {
  if (!cond) {
    throw new Error(msg);
  }
}

const ID = "11111111-2222-4333-8444-555555555555";
const ID2 = "99999999-8888-4777-8666-555555555555";

/** A record that passes every gate, as the baseline the tests deviate from. */
function good(over = {}) {
  return {
    taskId: ID,
    title: "A baseline record",
    intent: { text: "Do the thing that was asked for.", source: "captain" },
    summary: "The thing was done.",
    verdict: "stamp",
    criticality: "core",
    projectPath: home,
    testSteps: [{ step: "Run the suite.", expect: "It passes." }],
    checks: [{ label: "suite", cmd: "npm test" }],
    evidence: ["The suite passes."],
    notVerified: ["Nobody opened the app."],
    ...over,
  };
}

// --- RULE 1: an incomplete record is REFUSED, never stored hollow ----------

check("a record missing its summary is refused, and nothing is written", () => {
  const rec = good({ summary: "" });
  const res = writeRecord(rec);
  assert(res.ok === false, "it was accepted");
  assert(res.problems.some((p) => /summary/.test(p)), "the reason does not name the summary");
  assert(readRecord(ID) === null, "a refused record still reached disk");
});

check("a record with no test steps is refused - a claim with no way to check it", () => {
  assert(writeRecord(good({ testSteps: [] })).ok === false, "it was accepted");
});

check("a judgment with no ask is refused - it must say what decision is needed", () => {
  assert(writeRecord(good({ verdict: "judgment" })).ok === false, "it was accepted");
  assert(writeRecord(good({ verdict: "judgment", ask: "Merge or discard?" })).ok === true, "a stated ask was refused");
  fs.rmSync(path.join(RECORDS, `${ID}.json`), { force: true });
});

check("a missing criticality is refused - silence must not resolve to the lenient tier", () => {
  const problems = admissibilityProblems(good({ criticality: undefined }));
  assert(problems.some((p) => /criticality/.test(p)), "no tier was demanded");
});

check("a cosmetic record must argue for its tier, and a placeholder does not count", () => {
  const base = { criticality: "cosmetic", checks: [] };
  assert(admissibilityProblems(good({ ...base })).some((p) => /whyNotCritical/.test(p)), "no argument was demanded");
  assert(admissibilityProblems(good({ ...base, whyNotCritical: "..............." })).some((p) => /whyNotCritical/.test(p)), "dots passed");
  assert(admissibilityProblems(good({ ...base, whyNotCritical: "n/a n/a n/a n/a" })).some((p) => /whyNotCritical/.test(p)), "repetition passed");
  assert(
    admissibilityProblems(good({ ...base, whyNotCritical: "Only a test fixture changed, so a mistake costs a rerun." })).length === 0,
    "a real sentence was refused"
  );
});

check("a critical item cannot be a stamp", () => {
  const problems = admissibilityProblems(good({ criticality: "critical", verdict: "stamp" }));
  assert(problems.some((p) => /cannot be a stamp/.test(p)), "a critical stamp was allowed");
});

check("a critical item needs an independent pass AND mutation evidence", () => {
  const crit = good({ criticality: "critical", verdict: "judgment", ask: "Look at the token path." });
  let problems = admissibilityProblems(crit);
  assert(problems.some((p) => /independentReview/.test(p)), "no independent pass demanded");
  assert(problems.some((p) => /mutation evidence/.test(p)), "no mutation evidence demanded");

  // A denial that borrows every right word must NOT satisfy the gate.
  problems = admissibilityProblems({
    ...crit,
    independentReview: { by: "a fresh-context reviewer", summary: "Found two issues.", findings: 2 },
    evidence: ["I broke the guard on purpose in scripts/test-auth.mjs and the whole suite stayed green, so nothing noticed the mutation."],
  });
  assert(problems.some((p) => /mutation evidence/.test(p)), "a denial satisfied the mutation gate");

  problems = admissibilityProblems({
    ...crit,
    independentReview: { by: "a fresh-context reviewer", summary: "Found two issues.", findings: 2 },
    evidence: [
      {
        claim: "Mutation evidence",
        detail: "I inverted the expiry comparison on purpose and scripts/test-auth.mjs went red on the two assertions that cover a lapsed token.",
      },
    ],
  });
  assert(problems.length === 0, `a real mutation sentence was refused: ${problems.join("; ")}`);
});

check("a taskId that is only the eight-character prefix is refused", () => {
  const problems = admissibilityProblems(good({ taskId: "11111111" }));
  assert(problems.some((p) => /PREFIX/.test(p)), "a prefix id was accepted");
});

check("a check with nowhere to run is refused at WRITE, not left to fail at run time", () => {
  const problems = admissibilityProblems(good({ projectPath: undefined }));
  assert(problems.some((p) => /nowhere to run/.test(p)), "a homeless check was accepted");
});

check("a Windows path whose backslashes were eaten is refused", () => {
  const problems = admissibilityProblems(good({ projectPath: "D:Codeacmeweb" }));
  assert(problems.some((p) => /drive letter with no separator/.test(p)), "a collapsed path was accepted");
});

check("a Unix env-var prefix is refused - the shell would read it as a program name", () => {
  const problems = admissibilityProblems(good({ checks: [{ label: "suite", cmd: "VERBOSE=1 node test.mjs", cwd: home }] }));
  assert(problems.some((p) => /env-var prefix/.test(p)), "it was accepted");
});

check("an acceptance criterion with no step linked to it is refused", () => {
  const problems = admissibilityProblems(good({ acceptanceCriteria: ["I land in the session"] }));
  assert(problems.some((p) => /no test step covering it/.test(p)), "an uncovered criterion passed");
  assert(
    admissibilityProblems(good({ acceptanceCriteria: ["I land in the session"], testSteps: [{ step: "Click it.", expect: "The session opens.", ac: 1 }] })).length === 0,
    "a linked criterion was refused"
  );
});

check("duplicated criterion indexes cannot let one step cover several", () => {
  const problems = admissibilityProblems(
    good({
      acceptanceCriteria: [{ index: 1, text: "First thing happens" }, { index: 1, text: "Second thing happens" }],
      testSteps: [{ step: "Do it.", expect: "Both happen.", ac: 1 }],
    })
  );
  assert(problems.some((p) => /criterion 2/.test(p)), "re-indexing by position did not happen");
});

check("a citation with no stated scope is refused - it would read as 'CI passed'", () => {
  const withRun = (over) =>
    good({ externalRuns: [{ provider: "github-actions", runId: "123", url: "https://github.com/a/b/actions/runs/123", conclusion: "success", covers: "the pure lane only", ...over }] });
  assert(admissibilityProblems(withRun({})).length === 0, "a good citation was refused");
  assert(admissibilityProblems(withRun({ covers: "" })).some((p) => /covers is empty/.test(p)), "a scopeless citation passed");
  assert(admissibilityProblems(withRun({ runId: "456" })).some((p) => /not the run the url points at/.test(p)), "url and id could disagree");
});

// --- RULE 2: an unsigned run renders as unverified, never as a pass --------

check("a hand-written checkRun with ok:true is unverified, not a pass", () => {
  const rec = good({
    checks: [{ label: "auth e2e (34 assertions)", cmd: "node scripts/test-auth.mjs" }],
    checkRuns: [{ label: "auth e2e (34 assertions)", ok: true, exitCode: 0, ranAt: Date.now() + 1000 }],
  });
  const g = gauntlet(rec, { home });
  assert(g.perCheck[0].state === "unverified", `state was ${g.perCheck[0].state}`);
  assert(g.passed === 0 && g.state !== "passing", "a forged run scored");
});

check("a run signed for a DIFFERENT command cannot score the check on screen", () => {
  const ranAt = Date.now() + 1000;
  const stamped = { label: "auth e2e", cmd: "exit 0", exitCode: 0, ranAt, head: null };
  const rec = good({
    checks: [{ label: "auth e2e", cmd: "node scripts/test-auth.mjs" }],
    checkRuns: [{ ...stamped, sig: signCheckRun(ID, stamped, "exit 0", { home }) }],
  });
  const g = gauntlet(rec, { home });
  assert(g.perCheck[0].state === "unverified", `state was ${g.perCheck[0].state}`);
});

check("a genuinely signed, fresh, zero-exit run of a real command IS a pass", () => {
  const ranAt = Date.now() + 1000;
  const cmd = "node scripts/test-auth.mjs";
  const stamped = { label: "auth e2e", cmd, exitCode: 0, ranAt, head: null };
  const rec = good({
    contentUpdatedAt: ranAt - 1,
    checks: [{ label: "auth e2e", cmd }],
    checkRuns: [{ ...stamped, sig: signCheckRun(ID, stamped, cmd, { home }) }],
  });
  const g = gauntlet(rec, { home });
  assert(g.state === "passing", `state was ${g.state} (${g.perCheck[0].state})`);
});

check("pass or fail is read from the exit code, never from the author's ok flag", () => {
  const ranAt = Date.now() + 1000;
  const cmd = "node scripts/test-auth.mjs";
  const stamped = { label: "auth e2e", cmd, exitCode: 1, ranAt, head: null };
  const rec = good({
    contentUpdatedAt: ranAt - 1,
    checks: [{ label: "auth e2e", cmd }],
    checkRuns: [{ ...stamped, ok: true, sig: signCheckRun(ID, stamped, cmd, { home }) }],
  });
  assert(gauntlet(rec, { home }).perCheck[0].state === "failed", "ok:true beat a non-zero exit");
});

// --- RULE 3: a command that cannot fail is unusable, not green -------------

check("every pass-forcing shape is detected", () => {
  for (const cmd of ["node t.mjs || exit 0", "node t.mjs; exit 0", "node t.mjs | true", "jest --passWithNoTests", "node t.mjs && exit 0"]) {
    assert(passForcingReason(cmd) !== null, `not detected: ${cmd}`);
  }
  assert(passForcingReason("node scripts/run-tests.mjs") === null, "a real command was flagged");
});

check("a genuinely signed green run of `|| exit 0` is UNUSABLE, and never counts as a pass", () => {
  const ranAt = Date.now() + 1000;
  const cmd = "node scripts/test-auth.mjs || exit 0";
  const stamped = { label: "auth e2e (34 assertions)", cmd, exitCode: 0, ranAt, head: null };
  const rec = good({
    contentUpdatedAt: ranAt - 1,
    checks: [{ label: "auth e2e (34 assertions)", cmd }],
    checkRuns: [{ ...stamped, sig: signCheckRun(ID, stamped, cmd, { home }) }],
  });
  const g = gauntlet(rec, { home });
  assert(g.perCheck[0].state === "unusable", `state was ${g.perCheck[0].state}`);
  assert(g.passed === 0, "it counted towards passing");
  assert(g.state === "incomplete", `gauntlet read ${g.state}`);
  assert(bandOf({ verdict: "stamp", gauntlet: g, problems: [] }) === "unconfirmed", "the row landed under ready-to-stamp");
});

check("a check whose declared command is deleted is unusable, not re-verified", () => {
  const rec = good({ checks: [{ label: "suite", cmd: "" }], checkRuns: [] });
  // An empty cmd is refused at write; at RENDER time an old record carrying one must
  // still score as unusable rather than falling back to the run's own cmd field.
  assert(gauntlet(rec, { home }).perCheck[0].state === "unusable", "an empty command was scored");
});

check("the caveat names a pass-forcing command even before anything runs", () => {
  const rec = good({ checks: [{ label: "suite", cmd: "npm test || exit 0" }] });
  assert(caveats(rec).some((c) => /cannot fail/.test(c)), "no caveat was raised");
});

// --- RULE 4: two checks sharing a label collapse, and are refused ----------

check("duplicate check labels are refused at write", () => {
  const problems = admissibilityProblems(good({ checks: [{ label: "suite", cmd: "a" }, { label: "suite", cmd: "b" }] }));
  assert(problems.some((p) => /labels must be unique/.test(p)), "duplicates were accepted");
});

check("a duplicate label already on disk is scored as unverified, never as a second pass", () => {
  const ranAt = Date.now() + 1000;
  const cmd = "npm test";
  const stamped = { label: "suite", cmd, exitCode: 0, ranAt, head: null };
  const rec = good({
    contentUpdatedAt: ranAt - 1,
    checks: [{ label: "suite", cmd }, { label: "suite", cmd }],
    checkRuns: [{ ...stamped, sig: signCheckRun(ID, stamped, cmd, { home }) }],
  });
  const g = gauntlet(rec, { home });
  assert(g.passed === 1 && g.unverified === 1, `scored ${g.passed} passed / ${g.unverified} unverified`);
  assert(g.state !== "passing", "a collapsed pair read as fully passing");
});

// --- RULE 5: staleness separates four reasons ------------------------------

function staleCase(over) {
  const ranAt = Date.now() + 1000;
  const cmd = "npm test";
  const stamped = { label: "suite", cmd, exitCode: 0, ranAt, head: "a".repeat(40), ...over.stamp };
  return gauntlet(
    good({
      contentUpdatedAt: over.contentUpdatedAt ?? ranAt - 1,
      checks: [{ label: "suite", cmd }],
      checkRuns: [{ ...stamped, sig: signCheckRun(ID, stamped, cmd, { home }) }],
    }),
    { home, head: over.head, changed: over.changed }
  ).perCheck[0];
}

check("stale reason 1: the run predates the last change to the record", () => {
  const c = staleCase({ contentUpdatedAt: Date.now() + 5000 });
  assert(c.state === "stale" && c.staleReason === STALE_REASONS.recordChanged, `${c.state} / ${c.staleReason}`);
});

check("stale reason 2: the run happened on an uncommitted tree", () => {
  const c = staleCase({ stamp: { headDirty: true } });
  assert(c.state === "stale" && c.staleReason === STALE_REASONS.dirtyTree, `${c.state} / ${c.staleReason}`);
});

check("stale reason 3: the code moved after it ran", () => {
  const c = staleCase({ stamp: { headDirty: false }, head: "b".repeat(40), changed: () => ({ changed: true, reason: "a later commit touched files this work itself changed" }) });
  assert(c.state === "stale" && c.staleReason === STALE_REASONS.codeMoved, `${c.state} / ${c.staleReason}`);
  assert(/touched files this work itself changed/.test(c.staleDetail), "the detail does not say how it was decided");
});

check("stale reason 4: the run recorded no commit, so nothing can be compared", () => {
  const c = staleCase({ stamp: { head: null, headDirty: false }, head: "b".repeat(40) });
  assert(c.state === "stale" && c.staleReason === STALE_REASONS.noCommit, `${c.state} / ${c.staleReason}`);
});

check("the four reasons are four DIFFERENT sentences", () => {
  const all = Object.values(STALE_REASONS);
  assert(new Set(all).size === all.length, "two reasons share wording");
});

check("a later commit that misses the work's own files does NOT stale the run", () => {
  const c = staleCase({ stamp: { headDirty: false }, head: "b".repeat(40), changed: () => ({ changed: false, reason: "no later commit touched any file this work changed" }) });
  assert(c.state === "passed", `state was ${c.state} - an unrelated commit staled it`);
});

check("a same-commit comparison is never stale", () => {
  assert(blastRadiusChanged(home, "a".repeat(40), "a".repeat(40)).changed === false, "same sha read as moved");
});

// The blast-radius rule, against a REAL repository. This is the one rule deliberately
// NOT ported: the original decided code-versus-documentation by FILE EXTENSION, so any
// `.js` commit re-staled every open review in the repo whether or not it went near the
// work. These four cases are exactly what that rule got wrong and right.
check("blast radius, on a real repo: a commit that misses the work does not stale it", () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "review-repo-"));
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  git("init", "-q");
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  fs.mkdirSync(path.join(repo, "src"));
  fs.writeFileSync(path.join(repo, "src", "feature.js"), "1");
  fs.writeFileSync(path.join(repo, "src", "elsewhere.js"), "1");
  git("add", "-A");
  git("commit", "-qm", "base");
  const base = git("rev-parse", "HEAD").trim();

  // The work: one commit touching only src/feature.js.
  fs.writeFileSync(path.join(repo, "src", "feature.js"), "2");
  git("add", "-A");
  git("commit", "-qm", "the work");
  const workSha = git("rev-parse", "HEAD").trim();

  // Somebody else's commit, touching a different file. Under the extension rule this
  // was a `.js` file and therefore staled everything.
  fs.writeFileSync(path.join(repo, "src", "elsewhere.js"), "2");
  git("add", "-A");
  git("commit", "-qm", "unrelated");
  const after = git("rev-parse", "HEAD").trim();

  const derived = blastRadiusChanged(repo, workSha, after, { pinnedCommits: [workSha] });
  assert(derived.changed === false, `an unrelated commit staled the run: ${derived.reason}`);

  const declared = blastRadiusChanged(repo, workSha, after, { scope: ["src/feature.js"] });
  assert(declared.changed === false, `a declared scope did not exclude it: ${declared.reason}`);

  // And a commit that DOES touch the work must stale it.
  fs.writeFileSync(path.join(repo, "src", "feature.js"), "3");
  git("add", "-A");
  git("commit", "-qm", "touches the work");
  const moved = git("rev-parse", "HEAD").trim();
  assert(blastRadiusChanged(repo, workSha, moved, { pinnedCommits: [workSha] }).changed === true, "a real change was missed");

  // With nothing declared and nothing pinned, it must still err towards stale - but it
  // must say it is counting rather than claiming to know the work's code moved.
  const blind = blastRadiusChanged(repo, base, after, { scope: null, pinnedCommits: [] });
  assert(blind.changed === true, "unknown resolved to fresh");
  assert(/does not say which files/.test(blind.reason), `the reason overclaims: ${blind.reason}`);
  assert(!/\.md|\.js|extension/.test(blind.reason), "the reason still talks about file types");

  fs.rmSync(repo, { recursive: true, force: true });
});

// --- the write gates: which writes may bypass which gate ------------------

check("readability is refused on write but never on render", () => {
  const long = good({ summary: "x".repeat(400) });
  assert(readabilityProblems(long).length > 0, "a 400-character summary passed readability");
  assert(admissibilityProblems(long).length === 0, "readability leaked into admissibility");
  assert(writeRecord(long).ok === false, "a wall of text was stored");
});

check("a core record with no intent is refused; a cosmetic one is allowed and caveated", () => {
  assert(intentProblems(good({ intent: undefined })).length > 0, "a core record with no ask passed");
  const cos = good({ intent: undefined, criticality: "cosmetic", checks: [], whyNotCritical: "Test fixtures only, so a mistake costs a rerun." });
  assert(intentProblems(cos).length === 0, "cosmetic was gated on intent");
  assert(caveats(cos).some((c) => /says what was asked for/.test(c)), "the absence rendered as nothing at all");
});

check("a check stamp gets past presentation gates, but never past admissibility", () => {
  const ranAt = Date.now();
  const cmd = "npm test";
  // Stored unreadable on disk is impossible through this writer, so simulate the real
  // corpus: a long record that already exists, being stamped.
  const base = good({ summary: "y".repeat(400) });
  fs.writeFileSync(path.join(RECORDS, `${ID}.json`), JSON.stringify({ ...base, createdAt: 1, updatedAt: 1, contentUpdatedAt: 1 }));
  const stamped = { label: "suite", cmd, exitCode: 0, ranAt, head: null };
  const withRun = { ...base, checkRuns: [{ ...stamped, sig: signCheckRun(ID, stamped, cmd, { home }) }] };
  assert(writeRecord(withRun, { isRunStamp: true }).ok === true, "a real result was dropped for how the record reads");
  assert(readRecord(ID).contentUpdatedAt === 1, "stamping moved the staleness baseline");

  // The same bypass must NOT carry an inadmissible record.
  const bad = { ...base, criticality: "critical", verdict: "stamp" };
  fs.writeFileSync(path.join(RECORDS, `${ID}.json`), JSON.stringify({ ...bad, createdAt: 1, updatedAt: 1, contentUpdatedAt: 1 }));
  assert(writeRecord({ ...bad, checkRuns: [] }, { isRunStamp: true }).ok === false, "an inadmissible record accumulated a green tick");
  fs.rmSync(path.join(RECORDS, `${ID}.json`), { force: true });
});

check("the stamp bypass cannot be used to smuggle edited content past the gates", () => {
  const base = good({ summary: "z".repeat(400) });
  fs.writeFileSync(path.join(RECORDS, `${ID}.json`), JSON.stringify({ ...base, createdAt: 1, updatedAt: 1, contentUpdatedAt: 1 }));
  // Same flag, but the summary ALSO changed. The permission is decided from the two
  // records, not from the caller's promise about which kind of write this is.
  const res = writeRecord({ ...base, summary: "w".repeat(400), checkRuns: [] }, { isRunStamp: true });
  assert(res.ok === false, "edited content rode in on a stamp flag");
  fs.rmSync(path.join(RECORDS, `${ID}.json`), { force: true });
});

check("a verdict can be recorded on a record that is itself inadmissible", () => {
  // The one write that bypasses both gates. Refusing to store "I sent this back"
  // because the record is bad is backwards: a bad record is exactly what gets sent back.
  const bad = { ...good({ taskId: ID2, criticality: "critical", verdict: "stamp" }), createdAt: 1, updatedAt: 1, contentUpdatedAt: 1 };
  fs.writeFileSync(path.join(RECORDS, `${ID2}.json`), JSON.stringify(bad));
  assert(admissibilityProblems(bad).length > 0, "the fixture is not actually inadmissible");
  const res = writeRecord({ ...bad, disposition: { state: "sent-back", note: "Critical cannot be a stamp.", at: Date.now() } }, { isDisposition: true });
  assert(res.ok === true, `the verdict was refused: ${res.error}`);
  assert(readRecord(ID2).disposition.state === "sent-back", "the verdict did not land");
  assert(readRecord(ID2).contentUpdatedAt === 1, "recording a verdict aged out the evidence");
});

check("the disposition bypass cannot smuggle content either", () => {
  const res = writeRecord({ ...readRecord(ID2), summary: "rewritten", disposition: { state: "accepted" } }, { isDisposition: true });
  assert(res.ok === false, "an edited summary rode in on a disposition flag");
});

// --- the queue and the page -----------------------------------------------

check("a torn record is shown as a row, never silently skipped", () => {
  fs.writeFileSync(path.join(RECORDS, "44444444-3333-4222-8111-000000000000.json"), "{ not json");
  const entries = listRecords(home);
  assert(entries.some((e) => e.unreadable), "an unparseable file disappeared");
  const q = buildQueue({ home, includeDisposed: true });
  assert(q.rows.some((r) => r.band === "unreadable"), "it is not in the queue");
});

check("a disposed record leaves the queue, and comes back with --all", () => {
  const q = buildQueue({ home });
  assert(!q.rows.some((r) => r.id === ID2), "a decided record is still in the queue");
    assert(buildQueue({ home, includeDisposed: true }).rows.some((r) => r.id === ID2), "--all does not bring it back");
});

check("the header counts are derived from the same bands as the sections", () => {
  const q = buildQueue({ home, includeDisposed: true });
  for (const band of ["judgment", "incomplete", "unconfirmed", "stamp", "unreadable"]) {
    assert(q.tally[band] === q.rows.filter((r) => r.band === band).length, `${band} disagrees`);
  }
});

check("the page renders every band that has rows, and reads with no script", () => {
  const q = buildQueue({ home, includeDisposed: true });
  const html = renderPage(q);
  for (const row of q.rows) {
    assert(html.includes(`id="r-${row.id}"`), `${row.id.slice(0, 8)} is missing from the page`);
  }
  // The evidence must be in the markup, not assembled by script from a JSON blob.
  const beforeScript = html.slice(0, html.indexOf("<script"));
  assert(beforeScript.includes("Not verified"), "the gaps are not in the static markup");
  assert(q.rows.every((r) => r.unreadable || beforeScript.includes(esc(r.summary.slice(0, 40)))), "a summary is missing from the static markup");
  // Every colour token must exist in the bare :root, or one theme renders unreadable.
  const rootBlock = html.slice(html.indexOf(":root {"), html.indexOf("@media (prefers-color-scheme: dark)"));
  for (const token of [...html.matchAll(/var\((--[a-z-]+)\)/g)].map((m) => m[1])) {
    assert(rootBlock.includes(`${token}:`), `${token} is never defined in the light palette`);
  }
});

check("the page states an unusable check as unusable, in words, on the page", () => {
  const ranAt = Date.now() + 1000;
  const cmd = "npm test || exit 0";
  const stamped = { label: "the whole suite", cmd, exitCode: 0, ranAt, head: null };
  const rec = { ...good({ taskId: ID, contentUpdatedAt: ranAt - 1, checks: [{ label: "the whole suite", cmd }], checkRuns: [{ ...stamped, sig: signCheckRun(ID, stamped, cmd, { home }) }] }), createdAt: 1, updatedAt: ranAt };
  fs.writeFileSync(path.join(RECORDS, `${ID}.json`), JSON.stringify(rec));
  const html = renderPage(buildQueue({ home, includeDisposed: true }));
  // Scoped to THIS record's own markup: other rows in the store legitimately carry
  // passing checks, and an assertion over the whole document would pass or fail on them.
  const start = html.indexOf(`id="r-${ID}"`);
  const article = html.slice(start, html.indexOf("</article>", start));
  assert(article.includes("chip--unusable"), "the page does not mark it unusable");
  assert(!article.includes("chip--passed"), "the page drew it as a pass");
  assert(article.includes("cannot fail"), "the page does not say in words why it is unusable");
});

function esc(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

check("runsWholeSuite tells a runner from a filtered subset", () => {
  assert(runsWholeSuite("node scripts/run-tests.mjs"), "the canonical runner was rejected");
  assert(runsWholeSuite("npm test"), "npm test was rejected");
  assert(!runsWholeSuite("npm run test:fast -- worktree"), "a 2-of-49 filter read as the whole suite");
  assert(!runsWholeSuite("node scripts/test-one-thing.mjs"), "a single file read as the suite");
  // A path segment called "test" must not be mistaken for the runner and leave the
  // runner's own filename behind looking like a filter.
  assert(runsWholeSuite("node skills/review/test/run-tests.mjs"), "a path-prefixed runner read as a filtered subset");
  assert(runsWholeSuite("node scripts/run-tests.mjs --fast"), "a flag read as a filter");
});

// ---------------------------------------------------------------------------

fs.rmSync(home, { recursive: true, force: true });
console.log(`\n${passed}/${passed + failures.length} passed`);
if (failures.length > 0) {
  console.error(`\n${failures.length} FAILED:`);
  for (const f of failures) {
    console.error(`  - ${f}`);
  }
  process.exit(1);
}
