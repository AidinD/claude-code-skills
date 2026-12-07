#!/usr/bin/env node
// Find documentation that makes a claim the repository no longer supports.
//
// The only claim this script checks is the one a machine can settle without
// understanding the prose: a document naming a file or a directory that this
// history held and no longer holds. Everything else it leaves alone on purpose.
// See SKILL.md for what that buys and what it cannot see.
//
// Read-only. Spawns git, writes nothing. Exit 1 when something is confirmed.
//
// Usage:
//   node scan.mjs [repoPath] [--code] [--json] [--all] [--limit N] [--at <rev>]

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith("--")));
const positional = argv.filter((a) => !a.startsWith("--"));
const limitArg = argv.findIndex((a) => a === "--limit");
const LIMIT = limitArg >= 0 && argv[limitArg + 1] ? parseInt(argv[limitArg + 1], 10) : 0;
const atArg = argv.findIndex((a) => a === "--at");
const AT_REV = atArg >= 0 && argv[atArg + 1] ? argv[atArg + 1] : null;
const AS_JSON = flags.has("--json");
const SHOW_ALL = flags.has("--all");

const repoArg = positional.find((p) => !p.startsWith("-")) || process.cwd();

// ---------------------------------------------------------------------------
// git plumbing
// ---------------------------------------------------------------------------

let ROOT;

function git(args, { allowFail = false } = {}) {
  try {
    return execFileSync("git", ["-C", ROOT || repoArg, ...args], {
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 64 * 1024 * 1024,
      // git complains on stderr about paths outside the repository, which is an
      // ordinary outcome here rather than a problem, and a report that prints
      // git's own noise above its findings does not get read.
      stdio: ["ignore", "pipe", "ignore"],
    }).replace(/\s+$/, "");
  } catch (err) {
    if (allowFail) {
      return "";
    }
    throw err;
  }
}

try {
  ROOT = execFileSync("git", ["-C", repoArg, "rev-parse", "--show-toplevel"], {
    encoding: "utf8",
    windowsHide: true,
  }).trim();
} catch {
  fail(`not a git repository: ${repoArg}`);
}

function fail(msg) {
  if (AS_JSON) {
    process.stdout.write(JSON.stringify({ error: msg }, null, 2) + "\n");
  } else {
    process.stderr.write(`docs-drift: ${msg}\n`);
  }
  process.exit(2);
}

// The revision whose documents and whose tree we judge. Defaults to the working
// tree, so uncommitted repairs count as repaired. `--at <rev>` makes the whole
// run historical, which is how the check's own accuracy gets measured: point it
// at the parent of a repair commit and see whether it names what that commit
// fixed.
const REV = AT_REV;
const HEAD = REV || "HEAD";

// ---------------------------------------------------------------------------
// The tree: every path that exists at REV
// ---------------------------------------------------------------------------

const treePaths = new Set();
const dirPaths = new Set();
const byBasename = new Map();

{
  const listing = REV
    ? git(["ls-tree", "-r", "--name-only", REV])
    : git(["ls-files"]);
  for (const raw of listing.split(/\r?\n/)) {
    const p = raw.trim().replace(/^"|"$/g, "");
    if (!p) {
      continue;
    }
    treePaths.add(p);
    const base = p.split("/").pop();
    if (!byBasename.has(base)) {
      byBasename.set(base, []);
    }
    byBasename.get(base).push(p);
    const segs = p.split("/");
    for (let i = 1; i < segs.length; i += 1) {
      dirPaths.add(segs.slice(0, i).join("/"));
    }
  }
}

if (treePaths.size === 0) {
  fail("no tracked files found");
}

// ---------------------------------------------------------------------------
// Which documents to read, and how load-bearing each one is
// ---------------------------------------------------------------------------

// Weight 3: loaded into a session automatically or as a named instruction file.
// A wrong sentence here is an instruction, and sessions build to it.
// Weight 2: read on purpose by a session that was told to read it.
// Weight 1: everything else that is still documentation.
function weightOf(p) {
  const base = p.split("/").pop();
  const atRoot = !p.includes("/");
  if (atRoot && (base === "CLAUDE.md" || base === "AGENTS.md")) {
    return 3;
  }
  if (/(^|\/)\.claude\/(skills|commands|agents)\//.test(p) || /(^|\/)skills\/[^/]+\/SKILL\.md$/.test(p)) {
    return 3;
  }
  if (base === "CLAUDE.md" || base === "AGENTS.md" || base === "SKILL.md") {
    return 3;
  }
  if (base === "DECISIONS.md" || base === "PLAN.md" || base === "README.md") {
    return 2;
  }
  return 1;
}

const SKIP_DOC = /(^|\/)(node_modules|vendor|dist|build|out|coverage|\.git|third_party|\.venv)\//i;
// Superseded and archived material is supposed to describe a world that is gone.
// Flagging it is the definition of crying wolf. So is a frozen test fixture: it
// is an input to a check, not a description of anything, and repairing one
// breaks the check it feeds.
const ARCHIVED = /(^|\/)(superseded|archive[ds]?|deprecated|old|legacy|history|fixtures?|__fixtures__|testdata|test-data|snapshots?|__snapshots__)(\/|$)/i;
// Regenerated from tooling, never hand-repaired, so a finding in one is not a task.
const GENERATED = /(^|\/)(CHANGELOG\.md|LICENSE\.md)$/i;

const docs = [...treePaths]
  .filter((p) => /\.(md|markdown|mdx)$/i.test(p))
  .filter((p) => !SKIP_DOC.test(p))
  .filter((p) => !ARCHIVED.test(p))
  .filter((p) => !GENERATED.test(p));

// A run line in a header comment is documentation with a different file
// extension, and it is the copied one. Off by default because a source tree is
// large and the claims in it are denser, so this is the flag you reach for when
// a rename has just landed, not the everyday run.
const SOURCE_EXT = /\.(m?[jt]sx?|cjs|cts|mts|py|rb|go|rs|lua|luau|sh|bash|ps1|psm1|java|kt|swift|cs|c|h|cpp|hpp)$/i;
const codeFiles = flags.has("--code")
  ? [...treePaths].filter((p) => SOURCE_EXT.test(p) && !SKIP_DOC.test(p) && !ARCHIVED.test(p))
  : [];

// Only comment lines. A path in executable code is resolved by the runtime and
// fails loudly on its own; a path in a comment fails silently, forever.
const COMMENT_LINE = /^\s*(\/\/|\/\*|\*(?!\/)|#(?!!)|--|"""|'''|;)/;

function commentsOnly(text) {
  return text
    .split(/\r?\n/)
    .map((l) => (COMMENT_LINE.test(l) ? l : ""))
    .join("\n");
}

// ---------------------------------------------------------------------------
// Extracting the claims
// ---------------------------------------------------------------------------

// A last segment has to look like a file for the token to be worth checking.
// Without this, ordinary prose slashes (read/write, client/server, and/or) flood
// the output and the check is dead inside a week.
const CODE_EXT = new RegExp(
  "\\.(" +
    [
      "m?[jt]sx?", "cjs", "cts", "mts",
      "json", "jsonc", "json5", "ya?ml", "toml", "ini", "env", "cfg", "conf",
      "md", "markdown", "mdx", "txt", "csv", "tsv",
      "py", "rb", "go", "rs", "java", "kt", "swift", "cs", "cpp", "cc", "hpp", "hh", "c", "h",
      "lua", "luau", "sh", "bash", "zsh", "ps1", "psm1", "bat", "cmd", "mjs",
      "html", "htm", "css", "scss", "sass", "less", "vue", "svelte",
      "sql", "prisma", "graphql", "gql", "proto",
      "png", "jpe?g", "gif", "svg", "webp", "ico", "pdf",
      "rbxl", "rbxm", "rbxlx", "rbxmx", "unity", "asset", "prefab",
      "lock", "gitignore", "npmrc", "nvmrc", "editorconfig",
    ].join("|") +
    ")$",
  "i"
);

const PATH_TOKEN = /(?<![\w.@/\\-])((?:\.{1,2}\/)?[\w.@+-]+(?:[/\\][\w.@+-]+)*[/\\]?)/g;

const PROSE_SLASH = new Set([
  "and/or", "n/a", "w/", "w/o", "input/output", "read/write", "client/server",
  "on/off", "yes/no", "true/false", "before/after", "pass/fail", "km/h", "i/o",
  "he/she", "his/her", "either/or", "start/stop", "open/close", "in/out",
]);

const URLISH = /:\/\/|^(https?|ftp|mailto|file|git@)|\.(com|io|org|net|dev|ai|se|co|app|sh)([/#?]|$)/i;
const PLACEHOLDER = /[*?{}<>$|%!]|\.\.\.|^\.{3}/;

// A dated heading turns everything under it into a record of a moment, not a
// description of now. `## 2026-07-04 - Reusable E2E harness (scripts/e2e/)` is
// CORRECT prose about a folder that was deleted two months later, and flagging it
// is the fastest way to teach somebody to close this report. What is not correct
// is a dated entry naming something that was already gone when it was written.
const DATED_HEADING = /^#{1,6}\s.*?(\d{4}-\d{2}-\d{2})/;

function extractPathClaims(text) {
  const out = [];
  const lines = text.split(/\r?\n/);
  let sectionDate = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const dated = DATED_HEADING.exec(line);
    if (dated) {
      sectionDate = dated[1];
    } else if (/^#{1,6}\s/.test(line) && line.trim().replace(/^#+\s*/, "").length > 0 && !/\d{4}-\d{2}-\d{2}/.test(line)) {
      // A heading at or above the level that carried the date would end the
      // section, but heading levels are used too loosely to lean on. Keeping the
      // date until the next dated heading errs towards silence, which is the
      // direction this whole check errs in.
    }
    PATH_TOKEN.lastIndex = 0;
    let m;
    while ((m = PATH_TOKEN.exec(line)) !== null) {
      let tok = m[1];
      // Strip sentence punctuation that the token greedily swallowed.
      tok = tok.replace(/[),.;:!?'"`\]]+$/u, (tail) => {
        // A single trailing dot could be the sentence, never an extension, since
        // an extension needs characters after it.
        return "";
      });
      if (!tok || tok.length < 3 || tok.length > 200) {
        continue;
      }
      if (/^\.\w+$/.test(tok)) {
        // A bare extension, as in "the .mjs files". Names nothing.
        continue;
      }
      const norm = tok.replace(/\\/g, "/");
      if (PROSE_SLASH.has(norm.toLowerCase())) {
        continue;
      }
      if (URLISH.test(norm) || PLACEHOLDER.test(norm)) {
        continue;
      }
      if (/^[A-Za-z]:\//.test(norm) || norm.startsWith("/") || norm.startsWith("~")) {
        // Absolute, so it points outside the repository and cannot be settled here.
        continue;
      }
      const isDirRef = norm.endsWith("/");
      const last = norm.replace(/\/$/, "").split("/").pop();
      if (isDirRef && !norm.replace(/\/$/, "").includes("/")) {
        // A single word with a trailing slash. Every ASCII tree diagram in every
        // README is made of these, and most of them describe a directory outside
        // the repository. Too weak to be a claim; a one-level directory that gets
        // deleted is therefore invisible here, which is the price.
        continue;
      }
      const segs = norm.replace(/\/$/, "").split("/");
      if (segs.length > 1 && segs.slice(0, -1).some((s) => CODE_EXT.test(s))) {
        // `DECISIONS.md/PLAN.md` and `notes.md/phase.json/plan.md` are lists of
        // files written with a slash for "or", not paths. A directory segment
        // that is itself a filename gives them away.
        continue;
      }
      if (!isDirRef && !CODE_EXT.test(last)) {
        // No extension and no explicit trailing slash: indistinguishable from
        // prose. Deliberately invisible to this check.
        continue;
      }
      if (!norm.includes("/")) {
        // A bare filename. Only worth a claim if it reads like one of this
        // repository's own files rather than a generic name.
        if (!/\.(m?[jt]sx?|cjs|mjs|py|rb|go|rs|lua|luau|sh|ps1|mts|cts)$/i.test(last)) {
          continue;
        }
      }
      // Prose wraps, so the sentence that says "this is gone" is regularly on a
      // different physical line from the name it is talking about. Three lines
      // back and one forward is the paragraph, near enough. Measured: a retired
      // component's own NOTICE file, whose every line says so, produced three
      // findings while this window was one line wide.
      const around = lines.slice(Math.max(0, i - 3), i + 2).join(" ");
      out.push({
        line: i + 1,
        raw: tok,
        path: norm.replace(/\/$/, ""),
        isDir: isDirRef,
        text: line.trim(),
        around,
        sectionDate,
      });
    }
  }
  return out;
}

// A sentence that already says the thing is gone is not a stale claim, it is a
// correct one. This lexicon is why `(judge.js, removed 2026-08-30)` stays quiet
// while `the pattern the judge uses (judge.js:73-75)` does not. It will swallow a
// real finding whose sentence happens to use one of these words, and that is the
// direction to be wrong in.
const KNOWS_IT_IS_GONE =
  /\b(removed|deleted|replaced|renamed|retired|superseded|dropped|used to|formerly|former|no longer|until|before the|old\b|was\b|were\b|historic)/i;

// There is no npm-script check here, and the omission is measured rather than an
// oversight. `npm run <name>` against package.json's script list looks like the
// same kind of settleable claim as a path, and on this corpus it fired eight
// times and was wrong eight times: seven were comments about what a USER's
// project might run, and the eighth was a library's README describing a command
// in the app that depends on it. A command name carries no evidence of which
// repository it belongs to, which is precisely what a path does carry.

// ---------------------------------------------------------------------------
// Settling a path claim
// ---------------------------------------------------------------------------

function existsInTree(p) {
  return treePaths.has(p) || dirPaths.has(p);
}

/** Resolve a claim against the tree, trying the doc's own directory too. */
function resolveClaim(docPath, claim) {
  const docDir = docPath.includes("/") ? docPath.slice(0, docPath.lastIndexOf("/")) : "";
  const candidates = [];
  const bare = claim.path.replace(/^\.\//, "");
  candidates.push(bare);
  if (docDir) {
    candidates.push(normalizeJoin(docDir, claim.path));
  }
  if (claim.path.startsWith("../") && docDir) {
    candidates.push(normalizeJoin(docDir, claim.path));
  }
  for (const c of candidates) {
    if (c && existsInTree(c)) {
      return { live: true, resolved: c };
    }
  }
  // A document naming a file by its bare name, with no directory, is the normal
  // way prose refers to a file. If something in the tree carries that name, the
  // claim is satisfied. Measured on one repository, refusing this resolution
  // produced 257 findings of which essentially all were this shape.
  if (!claim.path.includes("/")) {
    const hits = byBasename.get(claim.path) || [];
    if (hits.length > 0) {
      return { live: true, resolved: hits.length === 1 ? hits[0] : null, byName: true };
    }
  } else {
    // A multi-segment reference whose tail matches a real path is a reference
    // written from a different working directory, not a dead one. Indexed by
    // basename rather than scanned: the scan was O(claims x tree) and a large
    // repository made the run take minutes.
    const bare = claim.path.replace(/^\.{1,2}\//, "");
    const tail = "/" + bare;
    for (const p of byBasename.get(bare.split("/").pop()) || []) {
      if (p.endsWith(tail)) {
        return { live: true, resolved: p, byTail: true };
      }
    }
  }
  // Second chance on disk: a gitignored but real path (dist/, .env.example
  // shadows) is not a dead reference, it is just untracked.
  if (!REV) {
    for (const c of candidates) {
      try {
        if (c && fs.existsSync(path.join(ROOT, c))) {
          return { live: true, resolved: c, untracked: true };
        }
      } catch {
        // unreadable, fall through
      }
    }
  }
  return { live: false, tried: candidates.filter(Boolean) };
}

function normalizeJoin(dir, rel) {
  const segs = (dir + "/" + rel).split("/");
  const out = [];
  for (const s of segs) {
    if (!s || s === ".") {
      continue;
    }
    if (s === "..") {
      out.pop();
      continue;
    }
    out.push(s);
  }
  return out.join("/");
}

// One pass over the whole history, rather than a git spawn per question.
//
// The obvious shape is `git log -- <path>` once per dead claim and `git rev-list
// --count` once per document-and-subject pair. That is correct, and on a
// repository with a couple of hundred documents it took a minute and three
// quarters, which is long enough that nobody runs it twice. Everything the
// report needs is in a single `git log --name-status`, so it is read once.
const lastTouchAt = new Map(); // path -> committer timestamp of its newest commit
const lastTouchOn = new Map(); // path -> that commit's date, for display
const touchTimes = new Map(); // path -> every committer timestamp, newest first
const deletedAt = new Map(); // path -> the newest commit that removed it

{
  const raw = git(["log", HEAD, "--no-renames", "--format=%x01%H%x1f%ct%x1f%cs%x1f%s", "--name-status"], {
    allowFail: true,
  });
  for (const rec of raw.split("")) {
    if (!rec.trim()) {
      continue;
    }
    const nl = rec.indexOf("\n");
    if (nl === -1) {
      continue;
    }
    const header = rec.slice(0, nl).split("");
    const sha = (header[0] || "").slice(0, 8);
    const ct = parseInt(header[1] || "0", 10);
    const date = header[2] || "";
    const subject = header[3] || "";
    for (const line of rec.slice(nl + 1).split("\n")) {
      const t = line.trim();
      const tab = t.indexOf("\t");
      if (!t || tab === -1) {
        continue;
      }
      const status = t.slice(0, tab);
      const file = t.slice(tab + 1).trim().replace(/^"|"$/g, "");
      if (!file) {
        continue;
      }
      // The log arrives newest first, so a path's first sighting is its newest.
      if (!lastTouchAt.has(file)) {
        lastTouchAt.set(file, ct);
        lastTouchOn.set(file, date);
      }
      if (!touchTimes.has(file)) {
        touchTimes.set(file, []);
      }
      touchTimes.get(file).push(ct);
      if (status.startsWith("D") && !deletedAt.has(file)) {
        deletedAt.set(file, { sha, date, subject });
      }
    }
  }
}

/** The commit that removed this path, if this history ever held it. */
function removedBy(p) {
  return deletedAt.get(p) || null;
}

/** A tracked file with the same name, which is almost always where it moved to. */
function likelyMove(p) {
  const base = p.split("/").pop();
  const hits = byBasename.get(base) || [];
  if (hits.length === 1) {
    return hits[0];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Drift on live references
// ---------------------------------------------------------------------------

const docDirty = new Set();

{
  const dirty = REV ? "" : git(["status", "--porcelain", "--"], { allowFail: true });
  for (const line of dirty.split(/\r?\n/)) {
    const p = line.slice(3).trim().replace(/^"|"$/g, "");
    if (p) {
      docDirty.add(p);
    }
  }
}

function lastCommitOf(p) {
  return lastTouchAt.get(p) || null;
}

/** How many commits touched `target` after the document was last written. */
function commitsTouching(target, sinceCt) {
  const times = touchTimes.get(target);
  if (!times) {
    return 0;
  }
  let n = 0;
  for (const t of times) {
    if (t > sinceCt) {
      n += 1;
    } else {
      break; // newest first, so everything past here is older
    }
  }
  return n;
}

// ---------------------------------------------------------------------------
// Scan
// ---------------------------------------------------------------------------

const findings = [];
const leads = [];
let claimsChecked = 0;
let docsRead = 0;
let unresolvable = 0;

/**
 * Could this name ever have been a path in THIS repository? A multi-segment
 * reference whose very first segment is not a directory here starts somewhere
 * else, and a bare filename with no history is a library, a placeholder or
 * another project's file. Neither is a claim this repository can settle, and
 * showing them is what turns the report into wallpaper.
 */
function plausiblyOurs(p) {
  if (!p.includes("/")) {
    return false;
  }
  const first = p.replace(/^\.{1,2}\//, "").split("/")[0];
  return treePaths.has(first) || dirPaths.has(first);
}

for (const doc of [...docs, ...codeFiles]) {
  const isCode = !/\.(md|markdown|mdx)$/i.test(doc);
  let text;
  try {
    text = REV ? git(["show", `${REV}:${doc}`], { allowFail: true }) : fs.readFileSync(path.join(ROOT, doc), "utf8");
  } catch {
    continue;
  }
  if (!text) {
    continue;
  }
  if (isCode) {
    text = commentsOnly(text);
    if (!text.trim()) {
      continue;
    }
  }
  docsRead += 1;
  const weight = weightOf(doc);
  // A whole document can be the record of a removal. `# Retired: vendored
  // uefn-mcp-server` is about files that are supposed to be gone, from its title
  // down, so nothing in it is a stale claim.
  const firstHeading = (text.match(/^#{1,3}\s+(.+)$/m) || [])[1] || "";
  const docKnowsItIsGone = KNOWS_IT_IS_GONE.test(firstHeading);
  const pathClaims = extractPathClaims(text);
  claimsChecked += pathClaims.length;

  const liveTargets = new Map();
  const seenDead = new Set();

  for (const claim of pathClaims) {
    // A document naming itself is not a claim about anything.
    if (claim.path === doc || claim.path === doc.split("/").pop()) {
      continue;
    }
    const r = resolveClaim(doc, claim);
    if (r.live) {
      if (!r.untracked && treePaths.has(r.resolved)) {
        if (!liveTargets.has(r.resolved)) {
          liveTargets.set(r.resolved, claim.line);
        }
      }
      continue;
    }
    const dedupe = `${claim.path}`;
    if (seenDead.has(dedupe)) {
      continue;
    }
    seenDead.add(dedupe);
    const gone = removedBy(r.tried[0]) || (r.tried[1] ? removedBy(r.tried[1]) : null);
    if (gone && claim.sectionDate && claim.sectionDate <= gone.date) {
      // The entry was written while the thing existed. It is a record, and it is
      // right.
      continue;
    }
    if (gone && (docKnowsItIsGone || KNOWS_IT_IS_GONE.test(claim.around || claim.text))) {
      continue;
    }
    if (!gone && !plausiblyOurs(claim.path)) {
      // Nothing in this history ever held it AND it does not even start inside
      // this tree. A library name, a placeholder, a path in somebody else's
      // repository, a file some process creates at runtime. Counted so the
      // report can say how much it chose not to show, never shown.
      unresolvable += 1;
      continue;
    }
    const moved = likelyMove(claim.path);
    findings.push({
      doc,
      weight,
      line: claim.line,
      historical: Boolean(claim.sectionDate),
      kind: gone ? "removed" : "never-existed",
      claim: claim.raw,
      context: claim.text.length > 140 ? claim.text.slice(0, 137) + "..." : claim.text,
      removedBy: gone,
      likelyMove: moved && moved !== claim.path ? moved : null,
    });
  }

  // Drift: only over what this document actually names. Never over the repository.
  if (liveTargets.size > 0 && !docDirty.has(doc) && !isCode) {
    const since = lastCommitOf(doc);
    if (since) {
      let moved = 0;
      const movedPaths = [];
      for (const [target, line] of liveTargets) {
        const n = commitsTouching(target, since);
        if (n > 0) {
          moved += n;
          movedPaths.push({ target, commits: n, line });
        }
      }
      if (movedPaths.length > 0) {
        movedPaths.sort((a, b) => b.commits - a.commits);
        leads.push({
          doc,
          weight,
          subjectsMoved: movedPaths.length,
          subjectsNamed: liveTargets.size,
          commits: moved,
          top: movedPaths.slice(0, 4),
          docDate: lastTouchOn.get(doc) || null,
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

const order = { removed: 0, "never-existed": 1 };
findings.sort((a, b) => {
  if (b.weight !== a.weight) {
    return b.weight - a.weight;
  }
  if (order[a.kind] !== order[b.kind]) {
    return order[a.kind] - order[b.kind];
  }
  if (a.doc !== b.doc) {
    return a.doc.localeCompare(b.doc);
  }
  return a.line - b.line;
});

leads.sort((a, b) => {
  if (b.weight !== a.weight) {
    return b.weight - a.weight;
  }
  return b.commits - a.commits;
});

const confirmed = findings.filter((f) => f.kind !== "never-existed");
// A never-existed path under a dated heading is almost always a name that was
// only ever written in prose, in a record of a day that is over. Kept, counted,
// and out of the way unless asked for.
const unverified = findings.filter((f) => f.kind === "never-existed" && !f.historical);
const historicalUnverified = findings.filter((f) => f.kind === "never-existed" && f.historical);

if (AS_JSON) {
  process.stdout.write(
    JSON.stringify(
      { root: ROOT, rev: HEAD, docsRead, claimsChecked, confirmed, unverified, leads },
      null,
      2
    ) + "\n"
  );
  process.exit(confirmed.length > 0 ? 1 : 0);
}

const L = [];
L.push(`docs-drift  ${ROOT}${REV ? `  @ ${REV}` : ""}`);
L.push(`${docsRead} documents, ${claimsChecked} checkable claims.`);
L.push("");

function renderFinding(f) {
  const tag = f.weight === 3 ? "INSTRUCTIONS" : f.weight === 2 ? "read-on-purpose" : "";
  L.push(`  ${f.doc}:${f.line}${tag ? `  [${tag}]` : ""}`);
  L.push(`    names  ${f.claim}`);
  if (f.removedBy) {
    L.push(`    gone   removed in ${f.removedBy.sha} (${f.removedBy.date}) "${f.removedBy.subject}"`);
  } else {
    L.push(`    gone   no such path, and this history never held one`);
  }
  if (f.likelyMove) {
    L.push(`    maybe  ${f.likelyMove}`);
  }
  L.push(`    line   ${f.context}`);
  L.push("");
}

if (confirmed.length === 0) {
  L.push("CONFIRMED (a named thing this repository had and no longer has): none.");
  L.push("");
} else {
  L.push(`CONFIRMED (${confirmed.length}) - a named thing this repository had and no longer has:`);
  L.push("");
  // One rename can leave three hundred lines behind, and three hundred findings
  // is a wall nobody reads. A rename is ONE repair, so it is reported as one.
  const groups = new Map();
  const singles = [];
  for (const f of confirmed) {
    const key = f.removedBy ? f.removedBy.sha : null;
    if (!key) {
      singles.push(f);
      continue;
    }
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key).push(f);
  }
  for (const [sha, list] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
    if (list.length <= 3) {
      singles.push(...list);
      continue;
    }
    const c = list[0].removedBy;
    L.push(`  ONE REMOVAL, ${list.length} places still naming it`);
    L.push(`    gone   removed in ${sha} (${c.date}) "${c.subject}"`);
    const docsHit = [...new Set(list.map((f) => f.doc))];
    L.push(`    in     ${docsHit.length} file${docsHit.length === 1 ? "" : "s"}`);
    for (const f of list.slice(0, 3)) {
      L.push(`      ${f.doc}:${f.line}  names ${f.claim}${f.likelyMove ? `  (maybe ${f.likelyMove})` : ""}`);
    }
    if (list.length > 3) {
      L.push(`      ... ${list.length - 3} more, --json for the list`);
    }
    L.push("");
  }
  singles.sort((a, b) => b.weight - a.weight || a.doc.localeCompare(b.doc) || a.line - b.line);
  for (const f of LIMIT > 0 ? singles.slice(0, LIMIT) : singles) {
    renderFinding(f);
  }
  if (LIMIT > 0 && singles.length > LIMIT) {
    L.push(`  ... ${singles.length - LIMIT} more`);
    L.push("");
  }
}

if (unverified.length > 0) {
  const shown = SHOW_ALL ? unverified : unverified.filter((f) => f.weight >= 2).slice(0, 10);
  L.push(
    `UNVERIFIED (${unverified.length}) - a named path this history never held. An example, another repository, or a rename this history cannot see. Judge these, do not act on them.`
  );
  L.push("");
  for (const f of shown) {
    renderFinding(f);
  }
  if (shown.length < unverified.length) {
    L.push(`  ... ${unverified.length - shown.length} more, --all to see them`);
    L.push("");
  }
}

if (historicalUnverified.length > 0 || unresolvable > 0) {
  const bits = [];
  if (historicalUnverified.length > 0) {
    bits.push(`${historicalUnverified.length} under dated headings, where prose about a finished day is meant to name things that are gone`);
  }
  if (unresolvable > 0) {
    bits.push(`${unresolvable} that never pointed inside this repository at all`);
  }
  L.push(`Not shown: ${bits.join("; ")}.`);
  L.push("");
}

if (leads.length > 0) {
  const shown = SHOW_ALL ? leads : leads.filter((l) => l.weight >= 2 || l.commits >= 10).slice(0, 12);
  L.push(
    `LEADS (${leads.length}) - the document still resolves, but the files it names have moved under it. Not a finding. Read the document against those files.`
  );
  L.push("");
  for (const l of shown) {
    const tag = l.weight === 3 ? "INSTRUCTIONS" : l.weight === 2 ? "read-on-purpose" : "";
    L.push(`  ${l.doc}${tag ? `  [${tag}]` : ""}   last touched ${l.docDate || "?"}`);
    L.push(
      `    ${l.subjectsMoved} of ${l.subjectsNamed} named files changed since, ${l.commits} commits:`
    );
    for (const t of l.top) {
      L.push(`      ${t.commits.toString().padStart(3)}  ${t.target}  (named at line ${t.line})`);
    }
    L.push("");
  }
  if (shown.length < leads.length) {
    L.push(`  ... ${leads.length - shown.length} more, --all to see them`);
    L.push("");
  }
}

L.push("What this cannot see: a sentence that is wrong about behaviour while every");
L.push("path in it still resolves. That needs a reader. Start with the LEADS.");

process.stdout.write(L.join("\n") + "\n");
process.exit(confirmed.length > 0 ? 1 : 0);
