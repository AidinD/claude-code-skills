import fs from "node:fs";
import crypto from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { runKeyPath } from "./paths.js";
import { passForcingReason } from "./commands.js";

// `evidence` is what the author CLAIMS. `checks` are commands, and `checkRuns` are
// what actually happened when they ran - exit code, when, and the tail of the output.
// Kept as separate fields on purpose: the whole reason a review can be cheap and still
// worth something is that some of the evidence is not the author's word.
//
// RUN PROVENANCE: "this ran" vs "somebody typed this".
//
// As first built that distinction was a fiction. Records are authored by writing JSON,
// and the scorer trusted an `ok: true` field without ever looking at the exit code. So
// a hand-written record with
//     checks:    [{ label: "auth e2e (34 assertions)", cmd: "exit 0" }]
//     checkRuns: [{ label: "auth e2e (34 assertions)", ok: true }]
// read as "Checks passing (1/1), ready to stamp" with no command ever executed.
//
// So a run carries an HMAC - a short signature computed with a secret key - written
// ONLY by the process that actually spawned the command. An unsigned or mis-signed run
// is not evidence, and renders as unverified rather than as a pass.
//
// THE HONEST LIMIT, stated because this is the file that is supposed to be honest: the
// key sits on disk, so anything that can read the folder can forge a signature. This is
// tamper-EVIDENT, not tamper-proof. What it actually buys is the line between "a runner
// executed this and stamped the result" and "the author wrote down an outcome they
// believed" - and the second one is the failure that keeps happening. A real guarantee
// needs the runner outside the author's reach, which is what `externalRuns` cites and
// deliberately cannot score.

/**
 * The signing key, created on first use.
 *
 * `create` exists because VERIFYING must never mint one. A key generated while checking
 * a signature guarantees that signature cannot match, and if two processes both find
 * the file missing at once the loser's key wins on disk - every previously signed run
 * then fails to verify, i.e. verified work is silently reported as unverified. No key
 * means "cannot confirm", which renders as unverified, which is the honest answer.
 */
function runKey({ create = true, home } = {}) {
  const file = runKeyPath(home);
  try {
    if (fs.existsSync(file)) {
      const key = fs.readFileSync(file, "utf8").trim();
      return key.length >= 32 ? key : null;
    }
    if (!create) {
      return null;
    }
    const key = crypto.randomBytes(32).toString("hex");
    fs.mkdirSync(runKeyPath(home).replace(/[\\/][^\\/]+$/, ""), { recursive: true });
    fs.writeFileSync(file, `${key}\n`, { encoding: "utf8", mode: 0o600 });
    return key;
  } catch {
    return null;
  }
}

/**
 * The signature a genuine run carries.
 *
 * `declaredCmd` is the command as it stands in `rec.checks`, NOT what the run says it
 * ran. Runs were once matched to checks by LABEL alone, with nothing comparing the two
 * commands - so a run stamped for `exit 0` could score a check whose displayed command
 * was a real end-to-end script. The field the code called "the fact" was not the thing
 * that produced the exit code. Binding the signature to the declared command means a
 * pass can only ever be claimed for the command the reader is looking at.
 */
export function signCheckRun(taskId, run, declaredCmd = undefined, { create = true, home } = {}) {
  const key = runKey({ create, home });
  if (!key) {
    return null;
  }
  const payload = JSON.stringify([
    String(taskId || ""),
    String(run?.label || ""),
    String(declaredCmd !== undefined ? declaredCmd || "" : run?.cmd || ""),
    typeof run?.exitCode === "number" ? run.exitCode : null,
    typeof run?.ranAt === "number" ? run.ranAt : null,
    // The commit it ran against, so an old pass cannot be re-pinned to new code.
    run?.head || null,
  ]);
  return crypto.createHmac("sha256", key).update(payload).digest("hex");
}

/** Did this run actually come from the runner, for the command as declared? */
export function verifyCheckRun(taskId, run, declaredCmd = undefined, { home } = {}) {
  if (!run || typeof run.sig !== "string") {
    return false;
  }
  // create:false - verifying a signature must never generate the key it checks against.
  const expected = signCheckRun(taskId, run, declaredCmd, { create: false, home });
  if (!expected || expected.length !== run.sig.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(run.sig));
}

/**
 * The commit a check ran against, so a pass stops applying when the code moves.
 *
 * The hole this closes: with staleness measured only against the record's own
 * timestamps, nothing bound a record to a commit, so the ordinary second lap broke it.
 * A reviewer sends work back, the next session fixes the code and re-offers it WITHOUT
 * rewriting the record, and the pre-fix green run still vouches for it. Worse, it
 * created a perverse incentive: any record edit correctly ages out its runs, so an
 * author wanting green after a late fix was better off NOT updating the record.
 *
 * Returns null when the project is not a git repo or git is unavailable. Unknown must
 * not masquerade as verified.
 */
export function currentHead(projectPath) {
  if (!projectPath) {
    return null;
  }
  try {
    // stderr is swallowed on every git call here: a projectPath that is not a
    // repository - a moved folder, an unplugged drive, a temp directory - is an
    // ordinary answer of "cannot tell", and printing git's fatal error for each of a
    // hundred rows buries whatever the caller was actually trying to read.
    const quiet = { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] };
    const sha = execFileSync("git", ["-C", projectPath, "rev-parse", "HEAD"], quiet).trim();
    if (!/^[0-9a-f]{40}$/.test(sha)) {
      return null;
    }
    // Uncommitted work means the sha does not describe what actually ran, so it is
    // recorded as dirty rather than silently treated as a clean pin.
    const dirty = execFileSync("git", ["-C", projectPath, "status", "--porcelain"], quiet).trim().length > 0;
    return { sha, dirty };
  } catch {
    return null;
  }
}

/** Resolve a short commit-ish to a full sha, or null when it cannot be reached. */
export function resolveSha(projectPath, shaish) {
  if (!projectPath || !shaish) {
    return null;
  }
  try {
    const out = execFileSync("git", ["-C", projectPath, "rev-parse", `${shaish}^{commit}`], {
      encoding: "utf8",
      windowsHide: true,
      // Swallow git's stderr: a pinned commit that was rebased away - the exact
      // fallback case - otherwise prints "fatal: ambiguous argument" on every build.
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return /^[0-9a-f]{40}$/.test(out) ? out : null;
  } catch {
    return null;
  }
}

/**
 * Did anything this work touches change between two commits?
 *
 * THE BUG THIS REPLACES, named because it is the one rule here that was NOT ported.
 * The original asked "did any non-DOCUMENTATION file change", deciding code-versus-doc
 * BY FILE EXTENSION. That has the arithmetic exactly backwards: during any active
 * session every `.js` commit in a repo re-staled every open review in it, whether or
 * not it went anywhere near the work. A board reading "0 ready to stamp, 10 claimed but
 * unconfirmed" was mostly that rule firing, and a warning that is always on stops being
 * a warning.
 *
 * The honest question is not what a file is NAMED, it is whether the commit touched the
 * work this record is about. That cannot be guessed - but it can be STATED, and it can
 * be DERIVED from a fact the record already carries:
 *
 *   `scope`   - path prefixes the author declares the work touched. A statement, which
 *               a reader can disagree with and git can check.
 *   derived   - failing that, the files the record's own pinned commits changed. Also a
 *               fact, not a guess: it is literally what this work edited.
 *   neither   - "cannot tell", which is reported as its own thing. Not silently
 *               resolved to fresh, and not dressed up as "the code changed".
 *
 * Returns { changed, reason } where `reason` is "unknown" when nothing could be
 * determined, so the caller can say which of those three happened.
 */
export function blastRadiusChanged(projectPath, fromSha, toSha, { scope = null, pinnedCommits = [] } = {}) {
  if (!projectPath || !fromSha || !toSha) {
    return { changed: true, reason: "unknown" };
  }
  if (fromSha === toSha) {
    return { changed: false, reason: "same commit" };
  }
  const files = diffFiles(projectPath, fromSha, toSha);
  if (files === null) {
    // Missing commits, no git, a rewritten history. Unknown counts as "the code may
    // have moved": a false stale is annoying, a false fresh is the failure this whole
    // mechanism exists to prevent.
    return { changed: true, reason: "unknown" };
  }
  if (files.length === 0) {
    // Different shas, no differing files: an empty or metadata-only commit. Nothing a
    // check could notice.
    return { changed: false, reason: "no files differ" };
  }
  const declared = normalizeScope(scope);
  if (declared.length > 0) {
    const hit = files.some((f) => declared.some((p) => f === p || f.startsWith(`${p}/`)));
    return {
      changed: hit,
      reason: hit ? "a later commit touched the paths this record declares as its scope" : "no later commit touched this record's declared scope",
    };
  }
  const derived = derivedScope(projectPath, pinnedCommits);
  if (derived.size > 0) {
    const hit = files.some((f) => derived.has(f));
    return {
      changed: hit,
      reason: hit ? "a later commit touched files this work itself changed" : "no later commit touched any file this work changed",
    };
  }
  // Nothing says what this work touched, so any change has to count - but the row must
  // say that it is counting rather than knowing. Claiming "the code this check covers
  // moved" when nothing here can tell is the same species of overclaim as calling an
  // unsigned run a pass.
  return {
    changed: true,
    reason: "this record does not say which files the work touched, so every later commit counts - pin `commits`, or declare `scope`",
  };
}

function normalizeScope(scope) {
  if (!scope) {
    return [];
  }
  return (Array.isArray(scope) ? scope : [scope])
    .map((p) => String(p || "").trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, ""))
    .filter(Boolean);
}

function diffFiles(projectPath, fromSha, toSha) {
  try {
    const out = execFileSync("git", ["-C", projectPath, "diff", "--name-only", fromSha, toSha], {
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out.split(/\r?\n/).map((f) => f.trim()).filter(Boolean);
  } catch {
    return null;
  }
}

/** The set of files the record's own commits touched - what this work actually edited. */
function derivedScope(projectPath, pinnedCommits) {
  const shas = (Array.isArray(pinnedCommits) ? pinnedCommits : [])
    .map((c) => (typeof c === "string" ? c : c?.sha))
    .filter(Boolean);
  const files = new Set();
  for (const sha of shas) {
    try {
      const out = execFileSync("git", ["-C", projectPath, "show", "--name-only", "--pretty=format:", sha], {
        encoding: "utf8",
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
      });
      for (const f of out.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) {
        files.add(f);
      }
    } catch {
      // A commit that is no longer reachable contributes nothing. It does not make the
      // whole answer unknown - the other commits still say what was touched.
    }
  }
  return files;
}

/** The four reasons a run can be stale, in plain words. Never collapsed into one flag. */
export const STALE_REASONS = Object.freeze({
  recordChanged: "ran before the record was last changed",
  dirtyTree: "ran on uncommitted changes",
  codeMoved: "the code moved after it ran",
  noCommit: "no commit was recorded for the run",
});

/**
 * How the gauntlet stands for a record: has every declared check been run since the
 * record was last written, and did they pass?
 *
 * `head` IS A SHA STRING. `currentHead()` returns {sha, dirty}, and handing that object
 * here is an easy mistake to make - it was made once, in a script written to check
 * whether records had gone stale, and the comparison then took a path that reported
 * every run as passing, which is the answer the script existed to doubt. Nothing threw.
 * A measurement script has no independent expectation to check itself against, so its
 * inputs are the only thing that can be verified, and a wrong SHAPE is an input like any
 * other. Refusing here turns a future silent wrong answer into an immediate loud one.
 */
export function gauntlet(rec, { head = undefined, home, changed = null } = {}) {
  if (head !== undefined && head !== null && typeof head !== "string") {
    throw new Error(`gauntlet takes a head SHA string, got ${typeof head} - currentHead() returns {sha, dirty}, so pass its .sha`);
  }
  const checks = Array.isArray(rec?.checks) ? rec.checks : [];
  if (checks.length === 0) {
    return { declared: 0, passed: 0, failed: 0, stale: 0, unrun: 0, unverified: 0, unusable: 0, state: "none", perCheck: [] };
  }
  const runs = Array.isArray(rec.checkRuns) ? rec.checkRuns : [];
  const updatedAt = typeof rec.contentUpdatedAt === "number" ? rec.contentUpdatedAt : typeof rec.updatedAt === "number" ? rec.updatedAt : 0;
  const tally = { passed: 0, failed: 0, stale: 0, unrun: 0, unverified: 0, unusable: 0 };
  // Two checks sharing a label collapse to one run (runs are keyed by label), so the
  // second stamp silently overwrote the first: a pair with one failing and one passing
  // check under the same name read as 2/2 passing. Refuse to score duplicates.
  const seenLabels = new Set();
  // Per-check state is RETURNED, not just tallied, so no other surface has to derive it
  // a second time. A renderer once did, with a different rule, which meant a forged run
  // drew a green dot reading "exit 0" while the header said incomplete - the detail
  // contradicting the summary, in the unsafe direction.
  const perCheck = [];

  for (const c of checks) {
    const label = String(c?.label || "");
    const run = runs.find((r) => r.label === label) || null;
    const forced = passForcingReason(c?.cmd);
    let state;
    // WHY it is stale, not just that it is. Four quite different situations used to
    // collapse into one "stale" with a single printed explanation, so a run that went
    // green on an UNCOMMITTED tree was reported as "ran before the last change", which
    // is simply not what happened. A reason the reader cannot act on is worse than no
    // reason, because it sends them looking in the wrong place.
    let staleReason = null;
    let staleDetail = null;

    if (seenLabels.has(label)) {
      state = "unverified";
    } else if (forced) {
      // A command that cannot fail is not a check, so it cannot be a pass - however
      // green it went and however genuinely it ran. This is the one that needed no
      // forgery at all: `node test.mjs || exit 0` read "Checks passing (1/1)".
      state = "unusable";
    } else if (!c?.cmd || !String(c.cmd).trim()) {
      // No declared command to verify against. Verification would otherwise fall back
      // to the run's own cmd - a field in the file the author writes - so deleting the
      // declared command turned a stale or forged run back into a pass.
      state = "unusable";
    } else if (!run) {
      state = "unrun";
    } else if (typeof run.ranAt !== "number" || typeof run.exitCode !== "number" || !verifyCheckRun(rec.taskId, run, c?.cmd, { home })) {
      // Provenance BEFORE outcome. A run nothing stamped is not a result at all - pass
      // or fail - so it can neither vouch for the work nor condemn it.
      state = "unverified";
    } else if (run.ranAt < updatedAt) {
      state = "stale";
      staleReason = STALE_REASONS.recordChanged;
    } else if (run.headDirty === true) {
      // The pass was earned on an uncommitted tree, so the recorded sha does not
      // describe what actually ran and nothing can tell whether the code has moved
      // since. This used to be recorded and then never read: "fix it, don't commit,
      // re-run nothing" kept an old green.
      state = "stale";
      staleReason = STALE_REASONS.dirtyTree;
    } else if (head !== undefined && head !== null && !run.head) {
      // The current commit is known but the run recorded none, so nothing can be
      // compared. Without this a record could DECLINE pinning and thereby never go
      // stale - the same hole the pin closes, reached from the other side.
      state = "stale";
      staleReason = STALE_REASONS.noCommit;
    } else if (head !== undefined && head !== null && run.head && run.head !== head) {
      const verdict = changed ? changed(run.head, head) : { changed: true, reason: "unknown" };
      if (verdict.changed) {
        state = "stale";
        staleReason = STALE_REASONS.codeMoved;
        staleDetail = verdict.reason;
      } else {
        state = run.exitCode === 0 ? "passed" : "failed";
      }
    } else if (run.exitCode === 0) {
      // Derived from the exit code, never from `run.ok` - a boolean in a file the
      // author writes is worth nothing, and it was trusted for exactly that reason.
      state = "passed";
    } else {
      state = "failed";
    }

    seenLabels.add(label);
    perCheck.push({
      label,
      cmd: c?.cmd || null,
      cwd: c?.cwd || null,
      // A command that cannot fail is not a check, however green it goes.
      passForced: forced,
      state,
      staleReason,
      staleDetail,
      exitCode: run && typeof run.exitCode === "number" ? run.exitCode : null,
      ranAt: run && typeof run.ranAt === "number" ? run.ranAt : null,
      head: run?.head || null,
      tail: run?.tail || null,
    });
    tally[state] += 1;
  }

  // "passing" requires every declared check to be a verified, fresh, zero-exit run of a
  // command that could actually have failed. Anything else is not a pass, and each
  // reason is counted separately so none can hide inside another.
  const state =
    tally.failed > 0 ? "failing" : tally.unrun + tally.stale + tally.unverified + tally.unusable > 0 ? "incomplete" : "passing";
  return { declared: checks.length, ...tally, state, perCheck };
}

/**
 * Run one declared check and stamp the signed outcome onto the record.
 *
 * The run is bound to the DECLARED check: the label must match one in `rec.checks`, and
 * the signature covers that check's command. A stamp for a label the record does not
 * declare is refused outright, so a run cannot be parked under a name the reader never
 * sees.
 */
export function runCheck(rec, label, { home, timeoutMs = 20 * 60 * 1000, now = Date.now } = {}) {
  const declared = (Array.isArray(rec?.checks) ? rec.checks : []).find((c) => String(c?.label || "") === String(label));
  if (!declared) {
    return { ok: false, error: `This record declares no check labelled "${label}" - a run must belong to a declared check.` };
  }
  const cwd = declared.cwd || rec.projectPath;
  if (!cwd) {
    return { ok: false, error: "This check has nowhere to run - set projectPath on the record, or cwd on the check." };
  }
  // The commit the check is about to run against is read BEFORE the command, so a
  // command that itself commits cannot pin its own pass to the commit it just made.
  const head = currentHead(cwd);
  const started = now();
  const res = spawnSync(declared.cmd, { cwd, shell: true, encoding: "utf8", timeout: timeoutMs, windowsHide: true });
  // A command that never started produces no output at all, so without this the row
  // reads "exit -1" with nothing behind it and the reader has no way to tell a failing
  // test from a directory that does not exist - which is the same confusion the
  // nowhere-to-run gate exists to prevent, arriving by another road.
  const spawnFailure = res.error ? `The command did not start: ${res.error.message}\n(cwd: ${cwd})\n` : "";
  const output = `${spawnFailure}${res.stdout || ""}${res.stderr || ""}`;
  const exitCode = typeof res.status === "number" ? res.status : res.error ? -1 : null;
  const stamped = {
    label: String(label),
    // What was DECLARED, not what the caller says it ran. Storing the caller's version
    // would put a second, unverified command on screen next to the real one.
    cmd: String(declared.cmd),
    exitCode,
    ranAt: started,
    // The commit this ran against. Covered by the signature, so it cannot be edited
    // afterwards to make an old pass look current.
    head: head ? head.sha : null,
    headDirty: head ? head.dirty : null,
  };
  return {
    ok: true,
    run: {
      ...stamped,
      sig: signCheckRun(rec.taskId, stamped, declared.cmd, { home }),
      tail: output ? output.slice(-1200) : null,
    },
    timedOut: Boolean(res.error && res.error.code === "ETIMEDOUT"),
  };
}
