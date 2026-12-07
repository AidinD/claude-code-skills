import fs from "node:fs";
import path from "node:path";
import { recordsDir } from "./paths.js";
import { passForcingReason, runsWholeSuite } from "./commands.js";

// A review record is the evidence behind one piece of work being handed over for
// judgment. It carries the two things prose cannot be parsed for:
//
//   verdict   - "stamp" (verified end to end; read the evidence and move on) vs
//               "judgment" (a real decision only the reviewer can make)
//   testSteps - numbered, checkable steps with an expected result
//
// And the field that keeps it honest: `notVerified`. A record that only lists what
// passed is a sales pitch. The worst near-miss behind this whole design was a feature
// whose tests all passed while the feature was broken, because the tests exercised the
// layer that had already been reasoned about - so what was NOT checked is the useful
// half.
//
// THE RULE THE WHOLE FILE SERVES: an incomplete record is REFUSED, never stored
// hollow. A review item that looks reviewed and is not is the failure this exists to
// prevent, and a half-written record is exactly that.

export const VERDICTS = ["stamp", "judgment"];

/** Where an intent's words came from. Ordered most to least trustworthy. */
export const INTENT_SOURCES = Object.freeze(["captain", "goal", "assistant"]);

// Criticality drives what evidence is REQUIRED, not just how carefully to work.
// Uniform rigour is what makes "I don't read diffs anymore" unsafe: it spends the same
// shallow pass on an auth path as on a misaligned pixel. The gradient is what lets a
// reviewer stop reading diffs while keeping the veto where being wrong is expensive.
export const CRITICALITY_TIERS = {
  critical: {
    label: "Critical",
    what: "security, auth, data loss or corruption, money, irreversible or outward-facing actions (release, publish, delete, spend)",
    // The author's own passing tests are not evidence at this tier. Something from
    // OUTSIDE the author has to have looked.
    requiresIndependentReview: true,
    requiresChecks: true,
  },
  core: {
    label: "Core",
    what: "state, persistence, or behaviour other work depends on",
    requiresIndependentReview: false,
    requiresChecks: true,
  },
  cosmetic: {
    label: "Cosmetic",
    what: "visual or front-end only; a bug here is recoverable and finding it later is acceptable",
    requiresIndependentReview: false,
    requiresChecks: false,
  },
};
export const CRITICALITY_LEVELS = Object.keys(CRITICALITY_TIERS);

/**
 * Limits that keep a record readable, measured from a real corpus rather than picked
 * by feel: the median summary ran 393 characters - a paragraph, not a sentence - with
 * a longest of 2104. The habit was consistently two to four times too long, and the
 * cost is on record: ten records approved in a row without any being read, the text
 * given as the reason.
 *
 * A `detail` is deliberately UNCAPPED. The point is not less information - it is that
 * the long half belongs behind the expander instead of in the line. Every limit here
 * is on what the reader sees before clicking anything.
 */
export const READABILITY_LIMITS = Object.freeze({
  summary: 240,
  intent: 240,
  visibleLine: 120,
  step: 120,
  expect: 120,
  evidenceItems: 5,
  gapItems: 5,
  stepItems: 6,
});

const ID_SHAPE = /^[a-f0-9-]{8,64}$/;
const WHOLE_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function safeId(id) {
  const s = String(id || "").trim().toLowerCase();
  return ID_SHAPE.test(s) ? s : null;
}

/**
 * Is this a whole id, or a prefix of one?
 *
 * The distinction is load-bearing and cost six invisible records before it was drawn.
 * A record filed under the eight-character prefix everybody quotes in conversation
 * lands in a filename nothing ever asks for, and the queue then reads "no record",
 * which is indistinguishable from nobody having written one. Three such records are
 * still in the store.
 *
 * It refuses rather than resolves: a prefix can match more than one id, and a writer
 * that guesses which one it meant is worse than one that stops.
 */
export function isWholeId(id) {
  return WHOLE_ID.test(String(id || "").trim().toLowerCase());
}

export function recordPath(id, home) {
  const safe = safeId(id);
  return safe ? path.join(recordsDir(home), `${safe}.json`) : null;
}

/**
 * The intent as a record carries it: the words, and WHOSE words they are.
 *
 * An unattributed intent is read as `assistant` - the least trustworthy of the three,
 * deliberately. Guessing "captain" would turn a paraphrase into the reviewer's own
 * stated ask on the strength of a missing field, which is precisely the confusion the
 * `source` field exists to prevent.
 */
export function normalizeIntent(value) {
  if (!value) {
    return null;
  }
  const text = String(typeof value === "string" ? value : value.text || "").trim();
  if (!text) {
    return null;
  }
  const raw = typeof value === "string" ? "" : String(value.source || "").trim().toLowerCase();
  return { text, source: INTENT_SOURCES.includes(raw) ? raw : "assistant" };
}

/** How to describe an intent's provenance on screen, in plain words. */
export function intentSourceNote(source) {
  switch (source) {
    case "captain":
      return "The reviewer's own words.";
    case "goal":
      return "The goal an autonomous run was given, written before the run.";
    default:
      // Not hedging for its own sake: a reader needs to know that agreeing with this
      // sentence is not the same as agreeing with what was actually asked for.
      return "The author's reading of the ask, not confirmed - correct it if it is wrong.";
  }
}

/**
 * Which criteria a set of test steps actually covers.
 *
 * Coverage is by EXPLICIT LINK (`step.ac` naming the criterion), never by counting.
 * Counting is gameable - five vague steps would "cover" five criteria while checking
 * none of them - and the whole point is that the check is not the author's word for it.
 */
export function acceptanceCoverage(criteria, testSteps) {
  const list = Array.isArray(criteria) ? criteria : [];
  const steps = Array.isArray(testSteps) ? testSteps : [];
  const claimed = new Set();
  for (const s of steps) {
    const ac = s?.ac;
    const arr = ac === undefined || ac === null ? [] : Array.isArray(ac) ? ac : [ac];
    for (const ref of arr.map((v) => String(v ?? "").trim().toLowerCase()).filter(Boolean)) {
      claimed.add(ref);
    }
  }
  const covered = [];
  const uncovered = [];
  for (const c of list) {
    (claimed.has(String(c.index)) || claimed.has(c.text.toLowerCase()) ? covered : uncovered).push(c);
  }
  // A step pointing at a criterion that does not exist is a real error, not noise: it
  // means the record thinks it is covering something the work was never asked for.
  const known = new Set(list.flatMap((c) => [String(c.index), c.text.toLowerCase()]));
  return { covered, uncovered, dangling: [...claimed].filter((r) => !known.has(r)) };
}

/**
 * ADMISSIBILITY. What is wrong with a record, as human-readable problems. Empty means
 * complete.
 *
 * These rules are RETROACTIVE: a critical item with nothing independent behind it was
 * always inadmissible and renders as incomplete however old it is. That is why they
 * are separate from readability below, which is not.
 */
export function admissibilityProblems(rec) {
  const problems = [];
  if (!rec || typeof rec !== "object") {
    return ["not an object"];
  }
  if (!safeId(rec.taskId)) {
    problems.push("taskId is missing or not an id");
  } else if (!isWholeId(rec.taskId)) {
    problems.push(
      `taskId "${rec.taskId}" is a PREFIX, not a whole id - the queue looks a record up by the full uuid, so this one would be written to a filename nothing ever reads and the row would say no record exists`
    );
  }
  if (!rec.summary || !String(rec.summary).trim()) {
    problems.push("summary is empty - the reader needs to know what changed");
  }
  if (!VERDICTS.includes(rec.verdict)) {
    problems.push(`verdict must be one of ${VERDICTS.join(" | ")}`);
  }
  if (!Array.isArray(rec.testSteps) || rec.testSteps.length === 0) {
    // The whole point is that the reader can check it, so this is not optional even
    // for a stamp - a stamp with no way to confirm it is just an assertion.
    problems.push("testSteps is empty - a claim with no way to check it is an assertion");
  } else if (rec.testSteps.some((s) => !s || !String(s.step || "").trim() || !String(s.expect || "").trim())) {
    problems.push("every test step needs both a step and an expected result");
  }
  if (rec.verdict === "judgment" && (!rec.ask || !String(rec.ask).trim())) {
    problems.push("a judgment item must state the ask - what decision is needed");
  }
  if (!Array.isArray(rec.evidence)) {
    problems.push("evidence must be an array (use [] if genuinely none)");
  }
  if (!Array.isArray(rec.notVerified)) {
    problems.push("notVerified must be an array - state the gaps, use [] only if there truly are none");
  }
  problems.push(...checkProblems(rec));
  problems.push(...criticalityProblems(rec));
  problems.push(...acceptanceProblems(rec));
  // Only when the field is present. Every record written before external citations
  // existed has no `externalRuns`, and none of them may become invalid for that.
  problems.push(...externalRunProblems(rec));
  return problems;
}

function checkProblems(rec) {
  const problems = [];
  if (rec.checks === undefined) {
    return problems;
  }
  if (!Array.isArray(rec.checks)) {
    return ["checks must be an array"];
  }
  if (rec.checks.some((c) => !c || !String(c.label || "").trim() || !String(c.cmd || "").trim())) {
    problems.push("every check needs a label and a cmd");
  } else {
    const dupes = duplicateCheckLabels(rec);
    if (dupes.length > 0) {
      // Runs are keyed by label, so duplicates cannot be scored separately - the second
      // stamp overwrites the first and a failing check disappears. A pair with one
      // failing and one passing check under the same name read as 2/2 passing.
      problems.push(`check labels must be unique - "${dupes[0]}" appears more than once, so their runs would overwrite each other`);
    }
  }
  // A check runs through a shell. `VAR=1 node foo.mjs` is Unix syntax; cmd.exe reads
  // the whole `VAR=1` as the name of a program and fails before the test starts. The
  // check then shows red for a reason that has nothing to do with the work it vouches
  // for, and the only way to find out why is to read the tail of a shell error.
  const unixEnv = rec.checks.filter((c) => /^\s*[A-Za-z_][A-Za-z0-9_]*=[^\s]*\s+\S/.test(String(c?.cmd || "")));
  if (unixEnv.length > 0) {
    const first = String(unixEnv[0].cmd).trim().split(/\s+/)[0];
    problems.push(
      `check "${unixEnv[0].label}" starts with the Unix env-var prefix \`${first}\` - on Windows the shell reads that as a program name and fails before your test starts. Use a flag the script accepts, or set the variable inside the command.`
    );
  }
  // A declared check needs somewhere to RUN. The runner refuses to guess when both cwd
  // and projectPath are missing, which is right - a check run in the wrong place fails
  // for the wrong reason - but nothing stopped a record being WRITTEN without either,
  // so the refusal only ever surfaced later, as a row whose checks failed for a reason
  // that looked like the code rather than like the record.
  if (rec.checks.length > 0) {
    const homeless = rec.checks.filter((c) => !String(c?.cwd || "").trim());
    if (homeless.length > 0 && !String(rec.projectPath || "").trim()) {
      problems.push(
        `${homeless.length} check(s) have nowhere to run - set projectPath on the record, or cwd on each check. Without it the check fails for a missing directory, not for a real result.`
      );
    }
  }
  // A Windows path whose separators were eaten: "D:\Codecme\web" written into JSON
  // collapses to "D:Codeacmeweb", because \C,  and \w are not valid escapes and the
  // backslashes are simply dropped. Silent and total - every surface that needs the
  // repo roots there, so all of them fail on a directory that cannot exist, and the row
  // reports a missing repo rather than a corrupt field. Checked by SHAPE, not by
  // existsSync: a repo that is merely moved or on an unplugged drive is a different
  // problem, and refusing the record for it would put the evidence out of reach exactly
  // when someone is trying to read it.
  for (const [field, value] of [["projectPath", rec.projectPath], ...rec.checks.map((c, i) => [`checks[${i}].cwd`, c?.cwd])]) {
    const p = String(value || "").trim();
    if (p && /^[A-Za-z]:[^\\/]/.test(p)) {
      problems.push(`${field} is "${p}" - a drive letter with no separator after it, so its backslashes were lost when the record was written. Nothing can be rooted there.`);
    }
  }
  return problems;
}

/**
 * The criticality gradient, enforced.
 *
 * Required, with no default. A missing tier is the author declining to say how much it
 * costs to be wrong here - precisely the judgement the gradient exists to force - so
 * silence must not resolve to the lenient option.
 */
function criticalityProblems(rec) {
  const problems = [];
  const tier = CRITICALITY_TIERS[rec.criticality];
  if (!tier) {
    return [`criticality must be one of ${CRITICALITY_LEVELS.join(" | ")} - say how much it costs to be wrong here`];
  }
  // A tier you have to ARGUE for is much harder to under-declare than one you tick.
  // `cosmetic` is the escape hatch in the whole design - no check, no independent pass,
  // no gauntlet - so it is the one tier that has to cost the author a sentence, and the
  // sentence is also the thing a reviewer can disagree with. "Cosmetic" on its own
  // gives them nothing to push back on.
  if (rec.criticality === "cosmetic") {
    const why = String(rec.whyNotCritical || "").trim();
    // Length, word count AND distinct words. A pure length gate accepted
    // "..............."; adding a word count still accepted "n/a n/a n/a n/a". None of
    // this checks whether the sentence is TRUE - nothing here can - it only makes a
    // placeholder cost about as much to write as the real thing, which is the whole
    // mechanism this tier relies on.
    const words = why.toLowerCase().split(/\s+/).filter((w) => /[a-z0-9]/i.test(w));
    if (why.length < 15 || words.length < 4 || new Set(words).size < 3) {
      problems.push(
        "a cosmetic item must state whyNotCritical - one line on why being wrong here is cheap. This tier requires no evidence at all, so it is the one that has to be argued for"
      );
    }
  }
  // Security and integrity are always the reviewer's call, however green the checks
  // are. A `stamp` means "verified end to end, read it and move on", and this tier is
  // defined as the one where being wrong is expensive or irreversible - so a stamp here
  // is the author deciding that a second pair of eyes was not needed on exactly the
  // class of change where it is. `judgment` also forces `ask`, which turns "someone
  // should look" into a required statement of WHICH parts rather than a hope.
  if (rec.criticality === "critical" && rec.verdict === "stamp") {
    problems.push(
      "a critical item cannot be a stamp - security, auth, data loss, money and irreversible actions always need a human, so set verdict to judgment and state in `ask` which specific parts want a second pair of eyes"
    );
  }
  const checks = Array.isArray(rec.checks) ? rec.checks : [];
  if (tier.requiresChecks && checks.length === 0) {
    problems.push(`a ${rec.criticality} item needs at least one runnable check - "${tier.what}" cannot rest on prose alone`);
  }
  if (tier.requiresIndependentReview) {
    const ind = rec.independentReview;
    if (!ind || !String(ind.by || "").trim() || !String(ind.summary || "").trim()) {
      problems.push(
        "a critical item needs independentReview {by, summary} - at this tier the author's own passing tests are not evidence (three features once shipped broken under green self-written tests)"
      );
    } else if (typeof ind.findings !== "number") {
      problems.push("independentReview.findings must be a number - how many issues the independent pass raised (0 is a real answer)");
    }
    // MUTATION EVIDENCE. A green suite proves the tests pass; it does not prove they
    // would fail if the thing they guard broke. The worst misses on record were guards
    // whose removal left the suite green: two checks asserted the NAMES of the
    // functions being called and never the arguments, so swapping a safety option for a
    // forceful one, and flipping a branch delete from safe to forced, were both
    // invisible. At this tier a test nobody has tried to break is an untested test.
    if (!hasMutationEvidence(rec)) {
      problems.push(
        "a critical item needs mutation evidence - break one guard on purpose, name it, and say which check went red. A guard whose removal leaves the suite green is not a guard"
      );
    }
  }
  return problems;
}

/**
 * True when some evidence entry describes having BROKEN something and watched a check
 * notice.
 *
 * Matched on the claim's own words rather than a checkbox, because a boolean field
 * would be ticked by the same optimism that writes a guard nobody tried to break; a
 * sentence has to describe a thing that actually happened.
 *
 * Deliberately strict, and narrowed three times: "fail" and "red" matched anywhere
 * INCLUDING inside a denial, so a record stating that breaking the guard left the suite
 * green satisfied the gate written to catch exactly that. The sentence must say a check
 * went red, must name what noticed, must identify it well enough for a reader to go and
 * repeat it, must have substance, and must not be a denial. This gates only the
 * critical tier, where a false rejection costs a rewritten sentence and a false
 * acceptance costs the whole point of the gate.
 */
function hasMutationEvidence(rec) {
  const claims = [
    ...(Array.isArray(rec.evidence) ? rec.evidence : []).map((e) => (typeof e === "string" ? e : `${e?.claim || ""} ${e?.detail || ""}`)),
    String(rec.summary || ""),
  ];
  return claims.some((text) => {
    const t = text.toLowerCase();
    const brokeIt = /\bmutat|mutation|broke (it|the guard|one)|disabl|commented out|removed the guard|reverted the guard/.test(t);
    const noticed = /went red|turned red|\bred\b|failed|caught it|caught the|did notice|was noticed/.test(t);
    const namesWhatNoticed = /\btest|\bcheck|\bsuite|\bspec|\bassert|scripts\//.test(t);
    const identifiesTheCheck = /[\w-]+\.(mjs|cjs|[jt]s|py)|scripts\/|\btest-[\w-]+|npm (run )?test|\bsuite\b|\bwhole suite\b/.test(t);
    const denies =
      /\bno (mutation|test|check)|not mutat|without mutat|stayed green|remained green|still green|nothing (failed|noticed|caught|went red)|did ?n[o']?t (fail|notice|catch)|no ?(test|check)s? (failed|noticed|caught)|none (failed|noticed)/.test(t);
    // An empty sentence describes nothing, whatever words it borrows.
    const hasSubstance = t.replace(/\s+/g, " ").trim().length >= 60;
    return brokeIt && noticed && namesWhatNoticed && identifiesTheCheck && hasSubstance && !denies;
  });
}

/**
 * Acceptance criteria, enforced at the hand-over boundary.
 *
 * Copied onto the record rather than read live from wherever they were agreed: a
 * record is a snapshot of a claim, and criteria edited afterwards must not retroactively
 * change what was claimed.
 *
 * Every criterion must be linked to a test step by name or number. This is the half
 * that catches a wrong-intent bug: a "Jump in" button once shipped doing nothing
 * visible, and the test that was supposed to cover it COUNTED the buttons. The
 * criterion was "I land in the session"; nothing connected the two.
 */
function acceptanceProblems(rec) {
  const raw = Array.isArray(rec.acceptanceCriteria) ? rec.acceptanceCriteria : null;
  if (!raw) {
    // Their ABSENCE is not a refusal - most records predate them. A present-and-empty
    // array is an explicit claim that the work had none, which is allowed and visible.
    return [];
  }
  // Re-index by POSITION. Duplicated index values let one linked step satisfy several
  // criteria at once; the author does not get to decide the numbering that the coverage
  // check keys on.
  const criteria = raw.map((c, i) => ({ index: i + 1, text: typeof c === "string" ? c : String(c?.text || "") }));
  const problems = [];
  const { uncovered, dangling } = acceptanceCoverage(criteria, rec.testSteps);
  for (const c of uncovered) {
    problems.push(`acceptance criterion ${c.index} has no test step covering it: "${c.text}" - link one with ac: ${c.index}`);
  }
  for (const ref of dangling) {
    problems.push(`a test step claims to cover "${ref}", which is not one of this work's acceptance criteria`);
  }
  return problems;
}

export const EXTERNAL_RUN_PROVIDERS = Object.freeze(["github-actions"]);
export const EXTERNAL_RUN_CONCLUSIONS = Object.freeze([
  "success",
  "failure",
  "cancelled",
  "timed_out",
  "skipped",
  "neutral",
  "action_required",
  "stale",
  "startup_failure",
]);
const GITHUB_RUN_URL = /^https:\/\/[A-Za-z0-9.-]+\/[^/\s]+\/[^/\s]+\/actions\/runs\/(\d+)(?:\/|$)/;

/**
 * External citations - a POINTER at a result produced somewhere the author cannot
 * influence, in practice a CI run.
 *
 * WHAT IT IS WORTH, exactly, because overstating it would defeat the point. It is a
 * CITATION, not a signature: the JSON is still written by the author, so the url and
 * the conclusion could be invented. What makes it worth anything is that a reader can
 * open the url and see the real run, and a fabricated one does not survive that. It
 * therefore CANNOT score a check, and `gauntlet()` never reads this field - if a
 * citation could turn a check green, an author would have a way to mint a pass out of
 * a string, which is strictly worse than the honour system it replaced.
 *
 * Strict on the two things that decide whether it is checkable at all: a url that
 * really points at a run, and a stated scope. A citation with no scope reads as "CI
 * passed" when the workflow behind it may run one lane out of two, and partial coverage
 * that looks complete is the failure this whole pipe exists to prevent.
 */
export function externalRunProblems(rec) {
  const problems = [];
  if (!rec || rec.externalRuns === undefined) {
    return problems;
  }
  if (!Array.isArray(rec.externalRuns)) {
    return ["externalRuns must be an array (omit it entirely if there is no external run to cite)"];
  }
  rec.externalRuns.forEach((run, i) => {
    const at = `externalRuns[${i}]`;
    if (!run || typeof run !== "object") {
      problems.push(`${at} is not an object`);
      return;
    }
    if (!EXTERNAL_RUN_PROVIDERS.includes(run.provider)) {
      problems.push(`${at}.provider must be one of ${EXTERNAL_RUN_PROVIDERS.join(" | ")} - an unknown provider cannot be checked`);
    }
    const m = GITHUB_RUN_URL.exec(String(run.url || ""));
    if (!m) {
      problems.push(`${at}.url must be a run url a reader can open (https://<host>/<owner>/<repo>/actions/runs/<id>)`);
    }
    const runId = String(run.runId || "");
    if (!/^\d+$/.test(runId)) {
      problems.push(`${at}.runId must be the run's numeric id`);
    } else if (m && m[1] !== runId) {
      // The url is what a reader opens and the id is what a tool would fetch. If they
      // disagree, at least one of them describes a different run.
      problems.push(`${at}.runId (${runId}) is not the run the url points at (${m[1]})`);
    }
    if (!EXTERNAL_RUN_CONCLUSIONS.includes(run.conclusion)) {
      problems.push(`${at}.conclusion must be one of ${EXTERNAL_RUN_CONCLUSIONS.join(" | ")}`);
    }
    if (!run.covers || !String(run.covers).trim()) {
      problems.push(`${at}.covers is empty - a citation must say what the run covered AND what it did not, or it reads as more than it is`);
    }
    if (run.commit !== undefined && run.commit !== null && !/^[0-9a-f]{7,40}$/i.test(String(run.commit))) {
      problems.push(`${at}.commit must be a commit sha if present`);
    }
  });
  return problems;
}

/** A record's citations, normalized for display. Never used to score anything. */
export function externalRuns(rec, { head = null } = {}) {
  if (!rec || !Array.isArray(rec.externalRuns)) {
    return [];
  }
  return rec.externalRuns
    .filter((run) => run && typeof run === "object")
    .map((run) => ({
      provider: String(run.provider || ""),
      runId: run.runId ? String(run.runId) : null,
      url: run.url ? String(run.url) : null,
      workflow: run.workflow ? String(run.workflow) : null,
      conclusion: String(run.conclusion || ""),
      passed: run.conclusion === "success",
      commit: run.commit ? String(run.commit) : null,
      covers: String(run.covers || ""),
      // A citation for a commit other than the one the record is pinned to is still
      // worth showing, and worth showing as old.
      stale: Boolean(head && run.commit && !String(head).startsWith(String(run.commit)) && !String(run.commit).startsWith(String(head))),
    }));
}

/**
 * READABILITY. Separate from admissibility on purpose.
 *
 * Admissibility is retroactive; this is not. Applying these backwards would mark about
 * ninety existing records incomplete in one go, which is noise, and noise is the thing
 * being fixed. So this gate runs on WRITE only, and no rendering path calls it.
 *
 * Every message says what to DO, not just what is wrong. A limit that only says "too
 * long" invites deleting the honest half; naming the {claim, detail} split says where
 * the honest half goes instead.
 */
export function readabilityProblems(rec) {
  const problems = [];
  if (!rec || typeof rec !== "object") {
    return [];
  }
  const L = READABILITY_LIMITS;
  const summary = String(rec.summary || "");
  if (summary.length > L.summary) {
    problems.push(
      `summary is ${summary.length} characters (limit ${L.summary}) - say what changed in one or two short sentences and move the rest into an evidence entry's detail`
    );
  }
  // The intent shares the summary's limit because a reader takes them as a pair -
  // "asked" over "done". Whichever one runs long is what turns a row into homework.
  const intentText = normalizeIntent(rec.intent)?.text || "";
  if (intentText.length > L.intent) {
    problems.push(
      `intent is ${intentText.length} characters (limit ${L.intent}) - state the ask in one or two sentences; the reasoning behind it belongs with the task, not on the row`
    );
  }
  for (const [field, items, cap] of [
    ["evidence", rec.evidence, L.evidenceItems],
    ["notVerified", rec.notVerified, L.gapItems],
  ]) {
    if (!Array.isArray(items)) {
      continue;
    }
    if (items.length > cap) {
      problems.push(`${field} has ${items.length} entries (limit ${cap}) - merge the ones that make the same point`);
    }
    items.forEach((item, i) => {
      const line = String((typeof item === "string" ? item : item?.claim) || "");
      if (line.length > L.visibleLine) {
        problems.push(
          `${field}[${i}] shows ${line.length} characters before anything is clicked (limit ${L.visibleLine}) - split it into { claim, detail }: the claim is the line, the detail goes behind "explain" and has no limit`
        );
      }
    });
  }
  if (Array.isArray(rec.testSteps)) {
    if (rec.testSteps.length > L.stepItems) {
      problems.push(`testSteps has ${rec.testSteps.length} steps (limit ${L.stepItems}) - a checklist longer than that does not get ticked`);
    }
    rec.testSteps.forEach((s, i) => {
      if (String(s?.step || "").length > L.step) {
        problems.push(`testSteps[${i}].step is ${String(s.step).length} characters (limit ${L.step}) - one action per step`);
      }
      if (String(s?.expect || "").length > L.expect) {
        problems.push(`testSteps[${i}].expect is ${String(s.expect).length} characters (limit ${L.expect}) - one thing to look for`);
      }
    });
  }
  return problems;
}

/**
 * INTENT. Ways a record fails to say WHAT WAS ASKED FOR.
 *
 * A piece of work can satisfy every criterion it was given and still answer the wrong
 * question, because the criteria were derived from the same misreading as the code. The
 * intent is the only artifact that can catch that, and it can only catch it if the
 * reviewer is shown it.
 *
 * Graded by what being wrong costs, like everything else here: core and critical are
 * refused; cosmetic is allowed and surfaced by `caveats` instead. Cosmetic buys speed;
 * it does not buy silence.
 *
 * An intent that is only the author's paraphrase (`source: "assistant"`) still passes.
 * Refusing it would be a gate nobody can clear - a reviewer does not hand-write a
 * sentence per task - and a gate that cannot be cleared gets worked around rather than
 * satisfied. What is required is that the ask was written down before the work and can
 * be read back and corrected; whose words they are is reported, not gated.
 */
export function intentProblems(rec) {
  if (!rec || typeof rec !== "object") {
    return [];
  }
  const criticality = String(rec.criticality || "").toLowerCase();
  if (criticality !== "core" && criticality !== "critical") {
    return [];
  }
  if (!normalizeIntent(rec.intent)) {
    return [`a ${criticality} record must carry the intent - the ask it was written against - as intent: { text, source }`];
  }
  return [];
}

/**
 * Ways a record can be admissible and still rest entirely on the author's word.
 *
 * Not validity errors - they are true statements ABOUT the record that the reader needs
 * on screen, because their signature is an ABSENCE and an absence renders as nothing at
 * all. The case that prompted this: a cosmetic record with no checks and no criteria is
 * fully valid, shows no gauntlet and nothing amber, and lands under "Ready to stamp".
 */
export function caveats(rec) {
  const out = [];
  if (!rec) {
    return out;
  }
  const checks = Array.isArray(rec.checks) ? rec.checks : [];
  if (checks.length === 0) {
    out.push("No executed check at all - everything here rests on the author's word.");
  }
  // What was ASKED FOR. Its absence is the one that hides best: a record with no intent
  // reads as complete, and the question it should have been measured against simply is
  // not on the page - so a reader agrees with work that answers something else.
  const intent = normalizeIntent(rec.intent);
  if (!intent) {
    out.push("Nothing here says what was asked for, so nothing was reviewed against it - only against what the author says they did.");
  } else if (intent.source === "assistant") {
    out.push(`What was asked is stated in the author's words, not the reviewer's - ${intentSourceNote(intent.source).toLowerCase()}`);
  }
  if (!Array.isArray(rec.acceptanceCriteria)) {
    // Distinct from an empty array, which is an explicit claim that the work had none.
    out.push("No acceptance criteria were agreed before the work, so nothing here is checked against a criterion written in advance.");
  } else if (rec.acceptanceCriteria.length === 0) {
    out.push("The work had no acceptance criteria (explicitly recorded as none).");
  }
  for (const c of checks) {
    const why = passForcingReason(c?.cmd);
    if (why) {
      out.push(`Check "${c?.label}" cannot fail (${why}) - a green result from it means nothing.`);
    }
  }
  // ONE FILE IS NOT THE SUITE. Running a single test file proves that file passes in
  // isolation; it cannot show interference between tests, and interference is where
  // some of the nastiest bugs hide. A new test once passed on its own and failed under
  // the runner, because standalone it had written to a real data file instead of its
  // temp one. The file said green; the suite said what was true.
  if (checks.length > 0 && !checks.some((c) => runsWholeSuite(c?.cmd))) {
    out.push("No check runs the whole suite - single test files pass in isolation, so nothing here would have shown one test interfering with another.");
  }
  return out;
}

function duplicateCheckLabels(rec) {
  const seen = new Set();
  const dupes = new Set();
  for (const c of Array.isArray(rec?.checks) ? rec.checks : []) {
    const label = String(c?.label || "").trim();
    if (seen.has(label)) {
      dupes.add(label);
    }
    seen.add(label);
  }
  return [...dupes];
}

/**
 * Everything a write would refuse this record for - the question an author actually
 * has.
 *
 * The three gates answer different questions and the writer applies them in tiers on
 * purpose. But a validator that answers a narrower question than its name implies is
 * the same family of defect as everything else here: green to a question it is not
 * asking. So this composes them, and the writer is implemented in terms of it, because
 * a limit in two places is two places to drift.
 *
 * @returns {{problems: string[], admissibility: string[], readability: string[], intent: string[]}}
 */
export function writeProblems(rec, { evidenceOnly = false } = {}) {
  const admissibility = admissibilityProblems(rec);
  // Presentation is skipped for a pure evidence stamp, and only for that - the same
  // condition the writer uses, expressed once.
  const readability = evidenceOnly ? [] : readabilityProblems(rec);
  const intent = evidenceOnly ? [] : intentProblems(rec);
  return { problems: [...admissibility, ...readability, ...intent], admissibility, readability, intent };
}

export function readRecord(id, home) {
  const file = recordPath(id, home);
  if (!file || !fs.existsSync(file)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Every record in the store, with the ones that could not be parsed kept as entries
 * rather than dropped. A torn record is a real thing to show: silently skipping it is
 * how a record becomes invisible without anyone noticing it went.
 */
export function listRecords(home) {
  const dir = recordsDir(home);
  if (!fs.existsSync(dir)) {
    return [];
  }
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      try {
        return { file: f, record: JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")), unreadable: false };
      } catch (err) {
        return { file: f, record: null, unreadable: true, error: err.message };
      }
    });
}

/** True when `next` differs from `existing` in NOTHING but the listed fields. */
function onlyChanged(existing, next, fields) {
  const strip = (r) => {
    const rest = { ...(r || {}) };
    for (const f of [...fields, "createdAt", "updatedAt", "contentUpdatedAt"]) {
      delete rest[f];
    }
    // Stable key order, so a record whose fields were rebuilt in a different order by
    // an object spread does not read as edited.
    return JSON.stringify(rest, Object.keys(rest).sort());
  };
  return strip(existing) === strip(next);
}

/**
 * Write (replace) a record. Refuses an incomplete one rather than storing something
 * that renders as a hollow row. Atomic temp+rename.
 *
 * TWO WRITES ARE NOT THE AUTHOR'S TEXT, and they are gated differently.
 *
 * `isRunStamp` - the runner recording that a command really ran and what it exited
 *   with. That is the one piece of a record which is NOT the author's word, and the
 *   whole reason the gauntlet is worth anything. Measured on a real corpus: 89 of 96
 *   records failed the readability limits while 93 declared a check, so running the
 *   presentation gate over a stamp silently dropped real results on 89 records - a
 *   check that genuinely passed reading as never run. So a stamp skips PRESENTATION.
 *   Admissibility still binds, and refusing the stamp there is the entire point:
 *   otherwise a record that is not allowed to claim anything quietly accumulates green
 *   ticks and its row reads "checks passing".
 *
 * `isDisposition` - the reviewer's own verdict on the record. This skips BOTH gates,
 *   and it is the only write that does. Refusing to record "I sent this back" because
 *   the record is inadmissible is backwards: an inadmissible record is exactly the one
 *   a reviewer sends back, and a decision that cannot be stored is a decision that gets
 *   made again next week.
 *
 * Neither permission rests on the caller's flag alone - a flag is a convention, and a
 * convention silently becomes a way to write any content past the gates. Both are
 * granted only when the content really is unchanged from what is already on disk, so
 * the bypass can carry evidence or a decision and nothing else.
 */
export function writeRecord(rec, { now = Date.now(), isRunStamp = false, isDisposition = false, home } = {}) {
  const file = recordPath(rec?.taskId, home);
  if (!file) {
    const problems = admissibilityProblems(rec);
    return { ok: false, error: `Incomplete review record: ${problems.join("; ")}`, problems };
  }
  const existing = readRecord(rec.taskId, home);
  const evidenceOnly = isRunStamp && existing !== null && onlyChanged(existing, rec, ["checkRuns"]);
  const dispositionOnly = isDisposition && existing !== null && onlyChanged(existing, rec, ["disposition"]);

  if (!dispositionOnly) {
    const gates = writeProblems(rec, { evidenceOnly });
    if (gates.admissibility.length > 0) {
      return { ok: false, error: `Incomplete review record: ${gates.admissibility.join("; ")}`, problems: gates.admissibility };
    }
    if (gates.readability.length > 0) {
      return { ok: false, error: `Review record is too long to be read: ${gates.readability.join("; ")}`, problems: gates.readability };
    }
    if (gates.intent.length > 0) {
      return { ok: false, error: `Review record does not say what was asked for: ${gates.intent.join("; ")}`, problems: gates.intent };
    }
  }

  const body = {
    ...rec,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    // Staleness is measured against when the CLAIM last changed, not against the last
    // write - because stamping a check run is itself a write. With one baseline for
    // both, running N checks made the first N-1 read as stale (each later stamp moved
    // the baseline past the earlier runs), so a multi-check gauntlet could never reach
    // "passing" however green the checks were. A disposition is not a claim either: a
    // reviewer agreeing must not age out the evidence they just agreed with.
    contentUpdatedAt:
      (evidenceOnly || dispositionOnly) && typeof existing?.contentUpdatedAt === "number" ? existing.contentUpdatedAt : now,
  };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // Atomic: write a temp file, then rename it into place, retrying the rename because
    // a file-sync client can hold the target open for a moment. A record IS the
    // evidence, and a stamp lost to a sync lock is a check that really ran and then
    // reads as "never run" - the mechanism whose whole purpose is to be trustworthy,
    // quietly losing its own proof.
    const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
    fs.writeFileSync(tmp, `${JSON.stringify(body, null, 2)}\n`, "utf8");
    let lastErr = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        fs.renameSync(tmp, file);
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        const until = Date.now() + 120;
        while (Date.now() < until) {
          // Deliberate busy wait: a record write is synchronous by design, so there is
          // no event loop here to yield to.
        }
      }
    }
    if (lastErr) {
      try {
        fs.unlinkSync(tmp);
      } catch {
        // Already gone, or held. Not worth failing the write over.
      }
      return { ok: false, error: lastErr.message };
    }
    return { ok: true, path: file, record: body };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
