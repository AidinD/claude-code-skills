#!/usr/bin/env node
// File mechanics for the `wrap` skill's handoff branch.
//
// The judgment - whether a handoff is warranted at all, which topic it belongs
// to, what goes in it - lives in SKILL.md and stays with the model. This file
// owns only the part that must not be improvised:
//
//   1. resolving the one handoff store, so a session running in a worktree or a
//      second checkout cannot write a second copy that nobody reads;
//   2. copying the version being replaced into superseded/ BEFORE overwriting it.
//
// Step 2 is the reason this is a script rather than two shell commands. Writing a
// handoff overwrites the topic, so a topic chosen wrongly destroys what was there.
// A copy-then-write done by hand is two steps and the first one is the skippable
// one; here it is not reachable separately.
//
// Ported from a retired orchestrator app's handoff store, which is where the
// format, the topic keying and the superseded/ folder were worked out. Two
// deliberate divergences from it are marked DIVERGENCE below.
//
// Nothing machine-specific is written here. The store's folder name comes from
// local.json beside this script when one exists (the public copy of this skill
// ships without it), and the notes home is derived from ~/.claude/CLAUDE.md. An
// earlier version hardcoded a synced-folder layout and resolved the sync client's
// root; that tied the script to one person's disk and was removed.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/**
 * Optional machine-specific settings: local.json beside this script, with
 * `handoffSubdir` (the store's path relative to the notes home). A missing file
 * means the defaults. A file that does not parse is an error, not a default,
 * because a typo there would quietly send handoffs to a second store nobody reads.
 */
function loadLocalConfig() {
  const file = path.join(HERE, "local.json");
  if (!fs.existsSync(file)) {
    return {};
  }
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    fail(`${file} is not valid JSON (${err.message}); expected an object such as {"handoffSubdir": ".handoffs"}.`);
  }
}

const HANDOFF_SUBDIR = loadLocalConfig().handoffSubdir || ".handoffs";

/**
 * The notes home is the folder holding the user's real rules file.
 * `~/.claude/CLAUDE.md` is often a stub that @imports that file from wherever it
 * is synced to, so take the import's directory; with no stub, the home directory
 * is the honest answer. The review skill resolves its store home the same way.
 */
function resolveNotesHome() {
  if (process.env.WRAP_NOTES_HOME) {
    return process.env.WRAP_NOTES_HOME;
  }
  try {
    const stub = fs.readFileSync(path.join(os.homedir(), ".claude", "CLAUDE.md"), "utf8");
    const importMatch = stub.match(/^@(.+?CLAUDE\.md)\s*$/m);
    if (importMatch) {
      const home = path.dirname(importMatch[1].trim());
      if (fs.existsSync(home)) {
        return home;
      }
    }
  } catch {
    // No stub, or unreadable: fall through to the home directory.
  }
  return os.homedir();
}

/**
 * Walk up from the working directory looking for a checkout that already carries
 * the store.
 *
 * The store is tracked content of the notes repo, so a session running in a git
 * WORKTREE of it must write the worktree's copy: that copy is on a branch and
 * reaches the shared store when the branch merges. Writing straight to the main
 * checkout from a worktree would land outside the branch and edit the user's
 * primary working copy behind their back.
 */
function findStoreInWorkingTree() {
  let dir = process.cwd();
  for (let i = 0; i < 12; i += 1) {
    const candidate = path.join(dir, HANDOFF_SUBDIR);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  return null;
}

function resolveStoreDir() {
  if (process.env.WRAP_HANDOFF_DIR) {
    return process.env.WRAP_HANDOFF_DIR;
  }
  const inTree = findStoreInWorkingTree();
  if (inTree) {
    return inTree;
  }
  // Not inside the notes repo at all - a session rooted in some other codebase.
  return path.join(resolveNotesHome(), HANDOFF_SUBDIR);
}

/**
 * Lowercase kebab-case, ASCII only, no path separators. Accented letters degrade
 * to their base letter rather than being dropped, so "träning" becomes "traning"
 * and not "trning".
 */
export function slugifyTopic(name) {
  if (typeof name !== "string") {
    return null;
  }
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return slug.length > 0 ? slug : null;
}

function fail(message) {
  console.error(`wrap: ${message}`);
  process.exit(1);
}

const TRANSIENT = new Set(["EPERM", "EACCES", "EBUSY", "ENOTEMPTY"]);

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Write via temp + rename, retrying while the target is locked. The store sits in
 * a synced folder, so the sync client holding a file for a moment mid-rename is
 * the normal operating condition and not an edge case; an unretried rename loses
 * the write silently, which is how a board update disappeared under the app this
 * was ported from.
 */
function writeFileAtomic(filePath, contents) {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, contents, "utf8");
  let lastError = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      fs.renameSync(tmp, filePath);
      return;
    } catch (err) {
      lastError = err;
      if (!TRANSIENT.has(err?.code)) {
        break;
      }
      sleepSync(40 * (attempt + 1));
    }
  }
  // The temp cleanup needs retrying for the same reason the rename does: a single
  // silent unlink loses the race against the sync client and leaves the file behind.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      fs.unlinkSync(tmp);
      break;
    } catch (err) {
      if (!TRANSIENT.has(err?.code)) {
        break;
      }
      sleepSync(40 * (attempt + 1));
    }
  }
  fail(`could not write ${filePath}: ${lastError?.message || lastError}`);
}

function listTopics(dir) {
  if (!fs.existsSync(dir)) {
    return [];
  }
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".md"))
      .map((f) => f.slice(0, -3))
      .sort();
  } catch {
    return [];
  }
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) {
      continue;
    }
    out[token.slice(2)] = argv[i + 1];
    i += 1;
  }
  return out;
}

function cmdTopics() {
  const dir = resolveStoreDir();
  const topics = listTopics(dir);
  console.log(`store: ${dir}`);
  if (topics.length === 0) {
    console.log("(no topics on file yet)");
    return;
  }
  for (const topic of topics) {
    console.log(topic);
  }
}

function cmdSave(args) {
  const dir = resolveStoreDir();
  const slug = slugifyTopic(args.topic);
  if (!slug) {
    fail("--topic is required and must contain at least one letter or digit.");
  }
  if (!args.body) {
    fail("--body <file> is required. Write the handoff body to a file first.");
  }
  let body;
  try {
    body = fs.readFileSync(args.body, "utf8");
  } catch (err) {
    fail(`could not read the body file ${args.body}: ${err.message}`);
  }
  if (!body.trim()) {
    fail("the body file is empty. Nothing to save.");
  }

  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${slug}.md`);
  const existed = fs.existsSync(file);
  let superseded = null;
  if (existed) {
    // DIVERGENCE 1: the app this was ported from logged a failure here and saved
    // anyway, reasoning that losing the new handoff was worse than losing the old
    // copy. That tradeoff does not hold here: the new handoff is already on disk
    // in --body, so nothing is lost by refusing, while overwriting without a copy
    // is unrecoverable. So a failed copy aborts.
    const prevDir = path.join(dir, "superseded");
    try {
      fs.mkdirSync(prevDir, { recursive: true });
      superseded = path.join(prevDir, `${slug}.md`);
      fs.copyFileSync(file, superseded);
    } catch (err) {
      fail(
        `refusing to overwrite ${file}: could not keep a copy of the version it replaces ` +
          `(${err.message}). The body is still at ${args.body}.`
      );
    }
  }

  // DIVERGENCE 3: local time, not UTC. The original stamped
  // `new Date().toISOString()`, so every handoff in the store is dated two hours
  // behind the session that wrote it. It is a small false claim on a document
  // whose whole job is telling a later reader when the state was true.
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp =
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ` +
    `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const title = args.title ? ` from "${args.title}"` : "";
  const contents =
    `# ${slug} - latest session state\n\n` +
    `_Overwritten on each handoff (latest-only). Topic-keyed: this session has no project folder._\n` +
    `_Saved ${stamp}${title}._\n\n` +
    body.trim() +
    "\n";
  writeFileAtomic(file, contents);

  console.log(`wrote: ${file}`);
  console.log(`topic: ${slug} (${existed ? "existing topic, overwritten" : "new topic"})`);
  if (superseded) {
    console.log(`previous version kept: ${superseded}`);
  }
}

const [, , command, ...rest] = process.argv;
// DIVERGENCE 2: there is no topic-matching command. The app this was ported from
// resolved the topic in code and had to grow a "near miss, ask the user" branch
// when a lexical guess filed a handoff under the wrong subject. The matching rule
// is judgment, so it lives in SKILL.md and the model asks; this file only reports
// what topics exist and writes the one it is given.
if (command === "topics") {
  cmdTopics();
} else if (command === "save") {
  cmdSave(parseArgs(rest));
} else {
  console.error("usage: node handoff-file.mjs topics");
  console.error('       node handoff-file.mjs save --topic <name> --body <file> [--title "<session title>"]');
  process.exit(1);
}
