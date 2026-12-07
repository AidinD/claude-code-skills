import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Where the record store lives.
 *
 * The rule: `~/.claude/CLAUDE.md` is a stub that imports the real rules file from
 * wherever it is synced to. Read the import line, take its directory. Fall back to
 * the home directory, which is what an install with no stub looks like.
 *
 * This is the one piece of environment knowledge the skill needs, and it is
 * deliberately derived from a file the user maintains for another reason entirely -
 * so there is no configuration to get wrong and nothing to keep in sync.
 */
export function resolveStoreHome({ override = process.env.REVIEW_HOME } = {}) {
  if (override) {
    return override;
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
    // No stub, or unreadable. The home dir is the honest fallback.
  }
  return os.homedir();
}

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The store's folder under the store home. Default `.review`; a machine can name
 * another one in `local.json` at the skill root (`{"storeSubdir": "..."}`), which
 * the shared copy of this skill does not ship. That exists so an existing store with
 * an older folder name keeps working without moving its records - moving them would
 * buy a tidier name and cost the one thing the store is for, a single place where
 * every claim ever handed over can be read back.
 *
 * A local.json that does not parse throws rather than falling back: a typo there
 * would otherwise open a second, empty store and every record would seem to vanish.
 */
export function storeSubdir(skillRoot = SKILL_ROOT) {
  const file = path.join(skillRoot, "local.json");
  if (!fs.existsSync(file)) {
    return ".review";
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    throw new Error(`${file} is not valid JSON (${err.message}); expected an object such as {"storeSubdir": ".review"}.`);
  }
  return typeof parsed.storeSubdir === "string" && parsed.storeSubdir.trim() ? parsed.storeSubdir.trim() : ".review";
}

export function recordsDir(home = resolveStoreHome()) {
  return path.join(home, storeSubdir(), "reviews");
}

/** The HMAC key that separates "this command really ran" from "somebody wrote an outcome down". */
export function runKeyPath(home = resolveStoreHome()) {
  return path.join(home, storeSubdir(), "run-key");
}
