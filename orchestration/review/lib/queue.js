import { listRecords, admissibilityProblems, caveats, normalizeIntent, intentSourceNote, externalRuns } from "./records.js";
import { gauntlet, currentHead, resolveSha, blastRadiusChanged } from "./checks.js";

/**
 * THE STORE IS THE QUEUE.
 *
 * The app this came from joined a task board's "review" column with the records, and
 * the board decided what was in review. That is the wrong join now, for two reasons
 * measured on the real data. 128 of the 161 records have no card left at all - the card
 * was deleted, the record was not - and those orphans are the more valuable half, since
 * older work has had time to be written up and they are the only surviving account of
 * it. And the board's review column holds 97 items of which only 21 are code work; the
 * rest is personal, and pulling it in would be both noise and a privacy problem.
 *
 * So: every record in the store is a row. A record stops being a row when the reviewer
 * dispositions it, not when something else deletes a card.
 */

/**
 * Which band a row belongs in - the ONE definition, used both to sort the queue and to
 * group the page. It was previously three-way on one side and five-way in the renderer,
 * and the mismatch fragmented the headings while throwing away the ordering.
 *
 * Ordered by how much attention the row needs, not by how it was produced:
 *
 *   judgment    - needs a decision only the reviewer can make.
 *   incomplete  - a record EXISTS, so something claims to be reviewed, but the claim is
 *                 inadmissible. Above stamps deliberately: it is the more alarming case
 *                 even though fixing it is the author's job, not the reviewer's.
 *   unconfirmed - the record says done, but its own declared checks have not passed.
 *   stamp       - the evidence holds up; read it and move on.
 *   unreadable  - the file is there and cannot be parsed. Shown, never skipped.
 */
export const BAND_ORDER = { judgment: 0, incomplete: 1, unconfirmed: 2, stamp: 3, unreadable: 4 };

export const BAND_LABELS = {
  judgment: "Needs a decision",
  incomplete: "Claims a review it is not allowed to claim",
  unconfirmed: "Claimed, not confirmed",
  stamp: "Ready to stamp",
  unreadable: "Unreadable file",
};

export function bandOf(row) {
  if (row.unreadable) {
    return "unreadable";
  }
  if (row.problems.length > 0) {
    return "incomplete";
  }
  // Only DECLARED checks count: a cosmetic item legitimately declares none, and
  // demanding a green gauntlet from it would make the gradient meaningless the other
  // way round.
  if (row.verdict === "stamp" && (row.gauntlet?.declared || 0) > 0 && row.gauntlet.state !== "passing") {
    return "unconfirmed";
  }
  return row.verdict;
}

/** What a reviewer has already decided about a record. */
export const DISPOSITIONS = ["accepted", "sent-back", "parked"];

/**
 * Build the queue from the store.
 *
 * Git is consulted once per distinct project, not once per row: on a real store that is
 * nine repositories rather than a hundred and sixty-one lookups.
 */
export function buildQueue({ home, includeDisposed = false, now = Date.now() } = {}) {
  const headCache = new Map();
  const headFor = (projectPath) => {
    if (!projectPath) {
      return null;
    }
    if (!headCache.has(projectPath)) {
      const h = currentHead(projectPath);
      headCache.set(projectPath, h ? h.sha : null);
    }
    return headCache.get(projectPath);
  };
  const shaCache = new Map();
  const resolveFor = (projectPath, shaish) => {
    const key = `${projectPath}|${shaish}`;
    if (!shaCache.has(key)) {
      shaCache.set(key, resolveSha(projectPath, shaish));
    }
    return shaCache.get(key);
  };
  const changedCache = new Map();

  const rows = [];
  for (const entry of listRecords(home)) {
    if (entry.unreadable) {
      rows.push({
        id: entry.file.replace(/\.json$/, ""),
        file: entry.file,
        unreadable: true,
        error: entry.error || "could not be parsed",
        band: "unreadable",
        problems: [],
        caveats: [],
        gauntlet: { declared: 0, state: "none", perCheck: [] },
      });
      continue;
    }
    const rec = entry.record;
    if (rec.disposition && !includeDisposed) {
      continue;
    }
    const problems = admissibilityProblems(rec);
    const project = (rec.checks || [])[0]?.cwd || rec.projectPath || null;
    // The staleness baseline is the record's OWN pinned commit - what the checks ran
    // against - not the live project HEAD. Measuring against live HEAD marked every
    // freshly-run check stale the moment any later, unrelated commit landed, which is
    // exactly what happens during an active session.
    const pinned = (rec.commits || []).map((c) => (typeof c === "string" ? c : c?.sha)).filter(Boolean).at(-1);
    const baseline = (pinned && resolveFor(project, pinned)) || headFor(project);
    const changed = (from, to) => {
      const key = `${project}|${from}|${to}`;
      if (!changedCache.has(key)) {
        changedCache.set(key, blastRadiusChanged(project, from, to, { scope: rec.scope, pinnedCommits: rec.commits }));
      }
      return changedCache.get(key);
    };
    const g = gauntlet(rec, { head: baseline, home, changed });
    const intent = normalizeIntent(rec.intent);
    const row = {
      id: String(rec.taskId || entry.file.replace(/\.json$/, "")),
      file: entry.file,
      unreadable: false,
      title: rec.title || null,
      summary: rec.summary || "",
      verdict: rec.verdict || null,
      ask: rec.ask || null,
      criticality: rec.criticality || null,
      whyNotCritical: rec.whyNotCritical || null,
      projectPath: rec.projectPath || null,
      project: shortProject(rec.projectPath),
      intent: intent ? { ...intent, note: intentSourceNote(intent.source) } : null,
      acceptanceCriteria: Array.isArray(rec.acceptanceCriteria) ? rec.acceptanceCriteria : null,
      testSteps: Array.isArray(rec.testSteps) ? rec.testSteps : [],
      evidence: Array.isArray(rec.evidence) ? rec.evidence : [],
      notVerified: Array.isArray(rec.notVerified) ? rec.notVerified : [],
      independentReview: rec.independentReview || null,
      externalRuns: externalRuns(rec, { head: baseline }),
      commits: Array.isArray(rec.commits) ? rec.commits : [],
      scope: rec.scope || null,
      release: rec.release || null,
      createdAt: typeof rec.createdAt === "number" ? rec.createdAt : null,
      updatedAt: typeof rec.updatedAt === "number" ? rec.updatedAt : null,
      disposition: rec.disposition || null,
      // True statements about the record whose signature is an ABSENCE, so the page can
      // show them instead of rendering nothing at all.
      caveats: caveats(rec),
      problems,
      gauntlet: g,
      baseline,
    };
    row.band = bandOf(row);
    rows.push(row);
  }

  // Within a band: criticality, then most recent first.
  const critRank = { critical: 0, core: 1, cosmetic: 2 };
  rows.sort((a, b) => {
    const d = BAND_ORDER[a.band] - BAND_ORDER[b.band];
    if (d !== 0) {
      return d;
    }
    const c = (critRank[a.criticality] ?? 3) - (critRank[b.criticality] ?? 3);
    return c !== 0 ? c : (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
  });
  return { rows, tally: tally(rows), builtAt: now };
}

function shortProject(p) {
  if (!p) {
    return null;
  }
  const parts = String(p).replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || null;
}

/**
 * Counts for the page header, so the shape of the queue reads at a glance.
 *
 * Derived from `band`, so the header cannot disagree with the sections below it. It
 * used to be derived separately, and the header then said "N ready to stamp" while the
 * section below it said "Claimed, not confirmed" about the same item - and the header is
 * the line that gets skimmed.
 */
export function tally(rows) {
  const inBand = (name) => rows.filter((r) => r.band === name).length;
  return {
    total: rows.length,
    judgment: inBand("judgment"),
    incomplete: inBand("incomplete"),
    unconfirmed: inBand("unconfirmed"),
    stamp: inBand("stamp"),
    unreadable: inBand("unreadable"),
    critical: rows.filter((r) => r.criticality === "critical").length,
    // How much of the queue rests on something other than the author's word.
    withPassingChecks: rows.filter((r) => r.gauntlet?.state === "passing").length,
    withNoCheckAtAll: rows.filter((r) => (r.gauntlet?.declared || 0) === 0 && !r.unreadable).length,
  };
}
