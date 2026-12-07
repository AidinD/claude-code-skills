#!/usr/bin/env node
// The one entry point. Everything the skill can do, as subcommands, so there is a
// single place to look and nothing to remember about which script does what.
//
//   node bin/review.mjs check <record.json>        does this record pass the gates?
//   node bin/review.mjs write <record.json>        validate, then store it (or refuse)
//   node bin/review.mjs run <id> [label]           run declared checks, stamp signed results
//   node bin/review.mjs list [--all]               the queue, as text
//   node bin/review.mjs show <id>                  one record's state in full
//   node bin/review.mjs page [--out <file>]        render the queue as a page
//   node bin/review.mjs apply <decisions.json>     write verdicts read back from the page
//
// Exit codes matter here: a refusal exits 1. A refusal that exits 0 is a gate that an
// automated caller walks straight through, which is the same failure one level up.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { writeProblems, readRecord, writeRecord, VERDICTS, CRITICALITY_LEVELS } from "../lib/records.js";
import { runCheck } from "../lib/checks.js";
import { buildQueue, BAND_LABELS, DISPOSITIONS } from "../lib/queue.js";
import { renderPage } from "../lib/page.js";
import { recordsDir, resolveStoreHome } from "../lib/paths.js";

const argv = process.argv.slice(2);
const cmd = argv[0];

function flag(name, fallback = null) {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1] ?? true;
}
const has = (name) => argv.includes(`--${name}`);

function die(msg) {
  console.error(msg);
  process.exit(1);
}

function readJson(file) {
  if (!file) {
    die("Give me a JSON file to read.");
  }
  try {
    // Strip a byte-order mark: an editor that writes one makes the first character of
    // the file invisible and JSON.parse fail with a position nobody can see.
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
  } catch (err) {
    die(`Could not read ${file}: ${err.message}`);
  }
}

function reportGates(rec) {
  const gates = writeProblems(rec);
  if (gates.problems.length === 0) {
    return true;
  }
  const say = (name, list) => {
    if (list.length === 0) {
      return;
    }
    console.error(`\n${name}:`);
    for (const p of list) {
      console.error(`  - ${p}`);
    }
  };
  console.error("REFUSED. This record would be stored hollow, so it is not stored at all.");
  say("Inadmissible (these rules are retroactive - an old record breaking one renders as incomplete too)", gates.admissibility);
  say("Too long to be read (the reader sees this before clicking anything)", gates.readability);
  say("Does not say what was asked for", gates.intent);
  return false;
}

// ---------------------------------------------------------------------------

if (cmd === "check") {
  const rec = readJson(argv[1]);
  if (!reportGates(rec)) {
    process.exit(1);
  }
  console.log("This record passes every gate. `write` would store it.");
  process.exit(0);
}

if (cmd === "write") {
  const rec = readJson(argv[1]);
  if (!reportGates(rec)) {
    process.exit(1);
  }
  const res = writeRecord(rec);
  if (!res.ok) {
    die(`REFUSED. ${res.error}`);
  }
  console.log(`Stored: ${res.path}`);
  process.exit(0);
}

if (cmd === "run") {
  const id = argv[1];
  const rec = readRecord(id);
  if (!rec) {
    die(`No record for ${id}.`);
  }
  const only = argv[2] && !argv[2].startsWith("--") ? argv[2] : null;
  const labels = (rec.checks || []).map((c) => c.label).filter((l) => !only || l === only);
  if (labels.length === 0) {
    die(only ? `This record declares no check labelled "${only}".` : "This record declares no checks.");
  }
  let current = rec;
  for (const label of labels) {
    process.stdout.write(`running "${label}" ... `);
    const out = runCheck(current, label);
    if (!out.ok) {
      console.log("refused");
      console.error(`  ${out.error}`);
      continue;
    }
    console.log(`exit ${out.run.exitCode}${out.timedOut ? " (timed out)" : ""}`);
    const runs = (Array.isArray(current.checkRuns) ? current.checkRuns : []).filter((r) => r.label !== label);
    runs.push({ ...out.run, ok: out.run.exitCode === 0 });
    // isRunStamp: recording an outcome is not the author editing the claim, so it must
    // not move the staleness baseline and must not be refused for how the record reads.
    const saved = writeRecord({ ...current, checkRuns: runs }, { isRunStamp: true });
    if (!saved.ok) {
      die(`Could not store that result: ${saved.error}`);
    }
    current = saved.record;
  }
  process.exit(0);
}

if (cmd === "list" || cmd === undefined) {
  const q = buildQueue({ includeDisposed: has("all") });
  const t = q.tally;
  console.log(`${t.total} records - ${t.judgment} need a decision, ${t.incomplete} inadmissible, ${t.unconfirmed} claimed but unconfirmed, ${t.stamp} ready to stamp${t.unreadable ? `, ${t.unreadable} unreadable` : ""}`);
  console.log(`${t.withPassingChecks} have every declared check passing; ${t.withNoCheckAtAll} declare no check at all.\n`);
  let band = null;
  for (const r of q.rows) {
    if (r.band !== band) {
      band = r.band;
      console.log(`--- ${BAND_LABELS[band]} ---`);
    }
    const g = r.gauntlet;
    const checks = g.declared === 0 ? "no checks" : `${g.passed}/${g.declared} passing`;
    console.log(`  ${r.id.slice(0, 8)}  ${(r.criticality || "?").padEnd(8)} ${(r.project || "-").padEnd(12)} ${checks.padEnd(14)} ${(r.title || r.summary).slice(0, 62)}`);
  }
  process.exit(0);
}

if (cmd === "show") {
  const q = buildQueue({ includeDisposed: true });
  const row = q.rows.find((r) => r.id.startsWith(String(argv[1] || "").toLowerCase()));
  if (!row) {
    die(`No record matching ${argv[1]}.`);
  }
  console.log(JSON.stringify(row, null, 2));
  process.exit(0);
}

if (cmd === "page") {
  const out = flag("out", path.join(process.cwd(), "review-queue.html"));
  const q = buildQueue({ includeDisposed: has("all") });
  const html = renderPage(q, { title: flag("title", "Review Queue") });
  fs.writeFileSync(out, html, "utf8");
  console.log(`${q.rows.length} records rendered to ${out} (${(Buffer.byteLength(html) / 1024).toFixed(0)} KB)`);
  process.exit(0);
}

if (cmd === "apply") {
  // Verdicts recorded on the page, read back out of the artifact's store by a session
  // and handed here as JSON. This is the actuating half, and it does exactly one thing:
  // it writes the verdict onto the record it belongs to. Anything the verdict asks for -
  // reopening the work, fixing what was sent back - is the session's job, and this
  // script deliberately does not pretend to have done it.
  const decisions = readJson(argv[1]);
  const list = Array.isArray(decisions) ? decisions : Array.isArray(decisions?.documents) ? decisions.documents : Object.values(decisions || {});
  let applied = 0;
  for (const raw of list) {
    const d = raw?.data || raw;
    const id = String(d?.recordId || raw?.id || raw?.doc_id || "").trim();
    if (!id || !DISPOSITIONS.includes(d?.state)) {
      console.error(`skipped: ${JSON.stringify(raw).slice(0, 80)} - needs a recordId and a state of ${DISPOSITIONS.join(" | ")}`);
      continue;
    }
    const rec = readRecord(id);
    if (!rec) {
      console.error(`skipped ${id.slice(0, 8)}: no record on disk`);
      continue;
    }
    const disposition = {
      state: d.state,
      note: String(d.note || ""),
      at: typeof d.at === "number" ? d.at : Date.now(),
      by: "page",
      ...(Array.isArray(d.checkedSteps) ? { checkedSteps: d.checkedSteps } : {}),
    };
    // isDisposition: the reviewer's verdict is not the author's claim, so it is not
    // gated by the rules that judge the claim. An inadmissible record is exactly the one
    // a reviewer sends back, and a decision that cannot be stored gets made again.
    const res = writeRecord({ ...rec, disposition }, { isDisposition: true });
    if (!res.ok) {
      console.error(`FAILED ${id.slice(0, 8)}: ${res.error}`);
      continue;
    }
    console.log(`${d.state.padEnd(10)} ${id.slice(0, 8)}  ${res.path}`);
    applied += 1;
  }
  console.log(`\n${applied} verdict${applied === 1 ? "" : "s"} written onto records. Acting on them is a separate job.`);
  process.exit(applied === list.length ? 0 : 1);
}

if (cmd === "id") {
  console.log(crypto.randomUUID());
  process.exit(0);
}

if (cmd === "where") {
  console.log(`store home : ${resolveStoreHome()}`);
  console.log(`records    : ${recordsDir()}`);
  console.log(`skill      : ${path.dirname(path.dirname(fileURLToPath(import.meta.url)))}`);
  process.exit(0);
}

console.error(`Unknown command: ${cmd}

  check <record.json>       does this record pass the gates? (no write)
  write <record.json>       validate, then store it - or refuse with reasons
  run <id> [label]          run the record's declared checks, stamp signed results
  list [--all]              the queue, as text
  show <id>                 one row's derived state, as JSON
  page [--out <file>]       render the queue as a page
  apply <decisions.json>    write verdicts read back from the page
  id                        mint a record id
  where                     which store this session is reading

  verdicts: ${VERDICTS.join(" | ")}      tiers: ${CRITICALITY_LEVELS.join(" | ")}`);
process.exit(1);
