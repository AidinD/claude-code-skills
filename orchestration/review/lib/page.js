import { BAND_LABELS, BAND_ORDER, DISPOSITIONS } from "./queue.js";
import { CRITICALITY_TIERS } from "./records.js";

// The page.
//
// TWO RULES DECIDE ITS SHAPE, and everything else follows from them.
//
// 1. THE PAGE DECIDES, A SESSION ACTUATES. Checks run on a machine with the repository
//    on it, so nothing here runs a command, opens a diff or moves a branch. What it
//    does is hold a verdict durably enough to be read back and acted on. A button that
//    looked like it ran something, or a verdict that looked like it had been carried
//    out, would be the exact failure this whole store exists to prevent, one level up.
//
// 2. IT MUST READ WITH NO JAVASCRIPT AT ALL. Every record is rendered as HTML here, and
//    the expanders are native <details>. Script adds filtering and the decision panel;
//    it is never what puts the evidence on screen. A queue that renders blank when a
//    script fails is a queue that silently says "nothing to review".
//
// The state a reader must see at a glance is not "is this done" - it is HOW MUCH OF
// THIS RESTS ON THE AUTHOR'S WORD. So the loudest thing on a row is its check strip,
// and an unusable or unverified check is drawn as its own state, never as a near-pass.

const FONTS = "https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;1,6..72,400&family=Public+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;600&display=swap";

const CHECK_STATE_COPY = {
  passed: { label: "passed", hint: "A signed run of this exact command, on this commit, exited 0." },
  failed: { label: "failed", hint: "A signed run of this command exited non-zero." },
  stale: { label: "stale", hint: "It ran, but not against what is here now." },
  unrun: { label: "not run", hint: "Declared and never executed." },
  unverified: { label: "unverified", hint: "Nothing signed this run, so it is not a result at all - neither a pass nor a fail." },
  unusable: { label: "unusable", hint: "This command cannot fail, so a green result from it means nothing." },
};

const BAND_BLURB = {
  judgment: "The author is not claiming this is settled. Each one states what decision it needs.",
  incomplete: "A record exists, so something claims this was reviewed - but the claim breaks a rule it is not allowed to break. Fixing it is the author's job, not yours.",
  unconfirmed: "The record says done. Its own declared checks do not agree yet.",
  stamp: "Verified end to end, evidence holds up. Read it and move on.",
  unreadable: "The file is in the store and could not be parsed. Shown rather than skipped, because a record that vanishes quietly is worse than one that is broken loudly.",
};

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function when(ms) {
  if (!ms) {
    return "";
  }
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** An evidence or gap entry: a short claim on the line, the honest long half behind it. */
function claimItem(item) {
  if (typeof item === "string") {
    return `<li>${esc(item)}</li>`;
  }
  const claim = esc(item?.claim || "");
  const detail = item?.detail ? String(item.detail) : "";
  if (!detail) {
    return `<li>${claim}</li>`;
  }
  return `<li><details class="inline-detail"><summary>${claim}</summary><p>${esc(detail)}</p></details></li>`;
}

function checkStrip(row) {
  const g = row.gauntlet;
  if (!g || g.declared === 0) {
    return `<p class="no-checks">No check is declared at all. Everything on this row is the author's word.</p>`;
  }
  const chips = g.perCheck
    .map((c) => {
      const copy = CHECK_STATE_COPY[c.state] || { label: c.state, hint: "" };
      const why = c.state === "stale" ? `${c.staleReason}${c.staleDetail ? ` - ${c.staleDetail}` : ""}` : copy.hint;
      return `<li class="chip chip--${esc(c.state)}">
        <span class="chip__state">${esc(copy.label)}</span>
        <span class="chip__label">${esc(c.label)}</span>
        <details class="chip__more"><summary aria-label="Why this check reads as ${esc(copy.label)}">why</summary>
          <p class="chip__why">${esc(why)}</p>
          <p class="chip__cmd"><code>${esc(c.cmd || "(no command declared)")}</code></p>
          ${c.exitCode !== null ? `<p class="chip__meta">exit ${esc(c.exitCode)} &middot; ran ${esc(when(c.ranAt))}${c.head ? ` &middot; ${esc(String(c.head).slice(0, 7))}` : ""}</p>` : ""}
          ${c.tail ? `<pre class="chip__tail">${esc(c.tail)}</pre>` : ""}
        </details>
      </li>`;
    })
    .join("");
  return `<ul class="strip">${chips}</ul>`;
}

function recordSection(row) {
  if (row.unreadable) {
    return `<article class="rec rec--unreadable" id="r-${esc(row.id)}" data-band="unreadable" data-crit="" data-project="">
      <header class="rec__head">
        <h3 class="rec__title">${esc(row.file)}</h3>
        <p class="rec__summary">This file is in the store and could not be parsed: ${esc(row.error)}</p>
      </header>
      ${decisionPanel(row)}
    </article>`;
  }

  const tier = CRITICALITY_TIERS[row.criticality];
  const head = `<header class="rec__head">
    <div class="rec__meta">
      <span class="tier tier--${esc(row.criticality || "none")}" title="${esc(tier ? tier.what : "No tier declared")}">${esc(tier ? tier.label : "No tier")}</span>
      ${row.project ? `<span class="rec__project">${esc(row.project)}</span>` : ""}
      <span class="rec__id"><code>${esc(row.id.slice(0, 8))}</code></span>
      ${row.updatedAt ? `<span class="rec__date">${esc(when(row.updatedAt))}</span>` : ""}
    </div>
    <h3 class="rec__title">${esc(row.title || row.summary.slice(0, 90))}</h3>
  </header>`;

  const askedDone = `<dl class="pair">
    <dt>Asked</dt>
    <dd>${row.intent ? `${esc(row.intent.text)} <span class="src" title="${esc(row.intent.note)}">${esc(row.intent.source)}</span>` : `<em class="absent">Nothing here says what was asked for.</em>`}</dd>
    <dt>Done</dt>
    <dd>${esc(row.summary)}</dd>
  </dl>`;

  const ask = row.ask ? `<div class="ask"><h4>What this needs from you</h4><p>${esc(row.ask)}</p></div>` : "";

  const problems = row.problems.length
    ? `<div class="block block--refused"><h4>Why this claim is inadmissible</h4><ul>${row.problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul></div>`
    : "";

  const caveats = row.caveats.length
    ? `<div class="block block--caveat"><h4>What is resting on the author's word</h4><ul>${row.caveats.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></div>`
    : "";

  const whyNot = row.whyNotCritical
    ? `<div class="block block--quiet"><h4>Why being wrong here is cheap</h4><p>${esc(row.whyNotCritical)}</p></div>`
    : "";

  const gaps = row.notVerified.length
    ? `<div class="block block--gaps"><h4>Not verified</h4><ul>${row.notVerified.map(claimItem).join("")}</ul></div>`
    : `<div class="block block--gaps"><h4>Not verified</h4><p><em class="absent">The record lists no gaps at all. That is a claim in itself.</em></p></div>`;

  const evidence = row.evidence.length
    ? `<div class="block"><h4>Evidence (the author's claims)</h4><ul>${row.evidence.map(claimItem).join("")}</ul></div>`
    : "";

  const steps = row.testSteps.length
    ? `<div class="block"><h4>How to check it yourself</h4><ol class="steps">${row.testSteps
        .map(
          (s, i) => `<li>
            <label class="step"><input type="checkbox" class="step__box" id="s-${esc(row.id)}-${i}" data-rec="${esc(row.id)}" data-step="${i}">
            <span><span class="step__do">${esc(s.step)}</span><span class="step__expect">${esc(s.expect)}</span>${s.ac !== undefined ? `<span class="step__ac">covers criterion ${esc(Array.isArray(s.ac) ? s.ac.join(", ") : s.ac)}</span>` : ""}</span></label>
          </li>`
        )
        .join("")}</ol></div>`
    : "";

  const criteria =
    row.acceptanceCriteria && row.acceptanceCriteria.length
      ? `<div class="block"><h4>Agreed before the work</h4><ol class="criteria">${row.acceptanceCriteria
          .map((c) => `<li>${esc(typeof c === "string" ? c : c?.text || "")}</li>`)
          .join("")}</ol></div>`
      : "";

  const independent = row.independentReview
    ? `<div class="block block--independent"><h4>Someone other than the author looked</h4>
        <p class="who">${esc(row.independentReview.by)}</p>
        <p>${esc(row.independentReview.summary)}</p>
        <p class="findings">${esc(row.independentReview.findings)} finding${row.independentReview.findings === 1 ? "" : "s"} raised</p>
      </div>`
    : "";

  const external = row.externalRuns.length
    ? `<div class="block block--external"><h4>Cited from somewhere else</h4>
        <p class="citation-note">A pointer, not a signature. It cannot score a check - open it and look.</p>
        <ul>${row.externalRuns
          .map(
            (r) => `<li>
              <a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.workflow || r.provider)} run ${esc(r.runId)}</a>
              <span class="conc conc--${r.passed ? "ok" : "no"}">${esc(r.conclusion)}</span>
              ${r.stale ? `<span class="conc conc--old">different commit</span>` : ""}
              <span class="covers">Covers: ${esc(r.covers)}</span>
            </li>`
          )
          .join("")}</ul></div>`
    : "";

  const commits = row.commits.length
    ? `<p class="commits">Pinned to ${row.commits
        .map((c) => `<code>${esc(String(typeof c === "string" ? c : c?.sha || "").slice(0, 7))}</code>`)
        .join(" ")}${row.scope ? ` &middot; scope: <code>${esc([].concat(row.scope).join(", "))}</code>` : ""}</p>`
    : `<p class="commits commits--none">No commit is pinned, and no scope is declared, so every later commit in this repository ages its checks.</p>`;

  return `<article class="rec" id="r-${esc(row.id)}" data-band="${esc(row.band)}" data-crit="${esc(row.criticality || "")}" data-project="${esc(row.project || "")}">
    ${head}
    ${askedDone}
    ${ask}
    ${checkStrip(row)}
    ${problems}
    ${caveats}
    <details class="rec__more">
      <summary>Read the record</summary>
      <div class="rec__body">
        ${whyNot}
        ${criteria}
        ${gaps}
        ${evidence}
        ${independent}
        ${external}
        ${steps}
        ${commits}
      </div>
    </details>
    ${decisionPanel(row)}
  </article>`;
}

/**
 * The one place the page is allowed to change anything.
 *
 * It records a verdict. It never claims the verdict has been carried out - the wording
 * is deliberate everywhere here, because "sent back" on a page that cannot send
 * anything back is precisely the kind of sentence this whole store was built to stop.
 */
function decisionPanel(row) {
  const id = esc(row.id);
  const existing = row.disposition;
  return `<div class="decide" data-rec="${id}">
    <div class="decide__state" id="d-state-${id}" role="status">${
      existing
        ? `Recorded here as <strong>${esc(existing.state)}</strong> on ${esc(when(existing.at))}${existing.note ? `: &ldquo;${esc(existing.note)}&rdquo;` : ""}`
        : `No verdict recorded.`
    }</div>
    <div class="decide__controls" hidden>
      <div class="decide__buttons">
        ${DISPOSITIONS.map(
          (d) =>
            `<button type="button" class="btn btn--${esc(d)}" data-rec="${id}" data-verdict="${esc(d)}">${esc(
              { accepted: "Accept", "sent-back": "Send back", parked: "Park" }[d]
            )}</button>`
        ).join("")}
      </div>
      <label class="decide__note" for="n-${id}">Why (a send-back without a reason wastes the next session)
        <textarea id="n-${id}" rows="2" data-rec="${id}" placeholder="What has to change, or what you decided."></textarea>
      </label>
    </div>
  </div>`;
}

export function renderPage(queue, { title = "Review Queue", generatedAt = Date.now() } = {}) {
  const { rows, tally } = queue;
  const bands = Object.keys(BAND_ORDER).filter((b) => rows.some((r) => r.band === b));
  const projects = [...new Set(rows.map((r) => r.project).filter(Boolean))].sort();

  const sections = bands
    .map((band) => {
      const inBand = rows.filter((r) => r.band === band);
      return `<section class="band band--${esc(band)}" id="band-${esc(band)}" data-band="${esc(band)}">
        <header class="band__head">
          <h2>${esc(BAND_LABELS[band])} <span class="band__count">${inBand.length}</span></h2>
          <p>${esc(BAND_BLURB[band])}</p>
        </header>
        ${inBand.map(recordSection).join("\n")}
      </section>`;
    })
    .join("\n");

  const counters = [
    ["Needs a decision", tally.judgment, "judgment"],
    ["Inadmissible", tally.incomplete, "incomplete"],
    ["Claimed, not confirmed", tally.unconfirmed, "unconfirmed"],
    ["Ready to stamp", tally.stamp, "stamp"],
  ]
    .map(
      ([label, n, band]) =>
        `<a class="count count--${band}" href="#band-${band}"><span class="count__n">${n}</span><span class="count__l">${esc(label)}</span></a>`
    )
    .join("");

  return `<title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}">
<style>
:root {
  --ground: #e9ecef;
  --surface: #ffffff;
  --surface-sunk: #f2f4f7;
  --ink: #15191e;
  --ink-soft: #4d5760;
  --ink-faint: #74808c;
  --rule: #d2d8e0;
  --rule-strong: #b4bec9;
  --accent: #1f4b5f;
  --accent-soft: #dce8ee;
  --verified: #24603f;
  --verified-soft: #dceadf;
  --caution: #8a5a00;
  --caution-soft: #f6e9cd;
  --refused: #8f2a24;
  --refused-soft: #f4dedc;
  --inert: #6f7985;
  --inert-soft: #e6e9ed;
  --shadow: 0 1px 2px rgba(21, 25, 30, .07), 0 6px 18px rgba(21, 25, 30, .05);
  --sans: "Public Sans", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  --serif: "Newsreader", Georgia, "Times New Roman", serif;
  --mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Consolas, monospace;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --ground: #11141a;
    --surface: #191d24;
    --surface-sunk: #14181e;
    --ink: #e4e8ee;
    --ink-soft: #a6b0bd;
    --ink-faint: #7e8896;
    --rule: #2a313a;
    --rule-strong: #3c4550;
    --accent: #79b4cd;
    --accent-soft: #1b2c36;
    --verified: #6cbb8c;
    --verified-soft: #152a20;
    --caution: #d5a445;
    --caution-soft: #2d2415;
    --refused: #e28a80;
    --refused-soft: #30191a;
    --inert: #8b95a2;
    --inert-soft: #20252c;
    --shadow: 0 1px 2px rgba(0, 0, 0, .4), 0 6px 18px rgba(0, 0, 0, .3);
  }
}
:root[data-theme="dark"] {
  --ground: #11141a;
  --surface: #191d24;
  --surface-sunk: #14181e;
  --ink: #e4e8ee;
  --ink-soft: #a6b0bd;
  --ink-faint: #7e8896;
  --rule: #2a313a;
  --rule-strong: #3c4550;
  --accent: #79b4cd;
  --accent-soft: #1b2c36;
  --verified: #6cbb8c;
  --verified-soft: #152a20;
  --caution: #d5a445;
  --caution-soft: #2d2415;
  --refused: #e28a80;
  --refused-soft: #30191a;
  --inert: #8b95a2;
  --inert-soft: #20252c;
  --shadow: 0 1px 2px rgba(0, 0, 0, .4), 0 6px 18px rgba(0, 0, 0, .3);
}

* { box-sizing: border-box; }
/* A display rule on a class beats the user agent's own [hidden] rule, so without
   this the decision buttons render for a viewer who cannot save anything - a control
   that contradicts the sentence next to it. The artifact host supplies this reset;
   the page must not depend on being inside it. */
[hidden] { display: none !important; }
body {
  margin: 0;
  background: var(--ground);
  color: var(--ink);
  font-family: var(--sans);
  font-size: 15px;
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}
.wrap { max-width: 980px; margin: 0 auto; padding-inline: 20px; padding-block: 36px 96px; }
code { font-family: var(--mono); font-size: .88em; }
a { color: var(--accent); }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 3px; }

/* --- masthead ------------------------------------------------------------ */
.mast { border-bottom: 2px solid var(--ink); padding-bottom: 18px; margin-bottom: 4px; }
.mast h1 {
  font-family: var(--serif); font-weight: 600; font-size: clamp(30px, 6vw, 46px);
  margin: 0 0 6px; letter-spacing: -.01em; text-wrap: balance;
}
.mast__sub { margin: 0; color: var(--ink-soft); max-width: 62ch; }
.mast__meta { margin: 10px 0 0; font-size: 13px; color: var(--ink-faint); font-family: var(--mono); }

.counts { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1px; background: var(--rule); border: 1px solid var(--rule); margin: 24px 0 8px; }
.count { display: flex; flex-direction: column; gap: 2px; padding: 14px 14px 12px; background: var(--surface); text-decoration: none; color: inherit; }
.count:hover { background: var(--surface-sunk); }
.count__n { font-family: var(--serif); font-size: 30px; line-height: 1; font-variant-numeric: tabular-nums; }
.count__l { font-size: 11px; text-transform: uppercase; letter-spacing: .07em; color: var(--ink-faint); }
.count--judgment .count__n { color: var(--accent); }
.count--incomplete .count__n { color: var(--refused); }
.count--unconfirmed .count__n { color: var(--caution); }
.count--stamp .count__n { color: var(--verified); }

.honesty { margin: 0 0 28px; padding: 12px 14px; background: var(--surface-sunk); border-left: 3px solid var(--rule-strong); font-size: 13.5px; color: var(--ink-soft); }
.honesty strong { color: var(--ink); font-weight: 600; }

/* --- filters ------------------------------------------------------------- */
.filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 28px; }
.filters label { font-size: 12px; text-transform: uppercase; letter-spacing: .07em; color: var(--ink-faint); }
.filters select, .filters input[type="search"] {
  font: inherit; font-size: 14px; padding: 6px 9px; border: 1px solid var(--rule-strong);
  background: var(--surface); color: var(--ink); border-radius: 2px;
}
.filters input[type="search"] { flex: 1 1 200px; min-width: 0; }

/* --- bands --------------------------------------------------------------- */
.band { margin-bottom: 44px; scroll-margin-top: 16px; }
.band__head { margin-bottom: 14px; }
.band__head h2 {
  font-family: var(--serif); font-size: 23px; font-weight: 600; margin: 0 0 2px;
  display: flex; align-items: baseline; gap: 10px;
}
.band__count { font-family: var(--mono); font-size: 13px; color: var(--ink-faint); font-variant-numeric: tabular-nums; }
.band__head p { margin: 0; color: var(--ink-soft); font-size: 13.5px; max-width: 64ch; }

/* --- a record ------------------------------------------------------------ */
.rec {
  background: var(--surface); border: 1px solid var(--rule); border-left-width: 4px;
  border-left-color: var(--inert); padding: 16px 18px; margin-bottom: 12px; box-shadow: var(--shadow);
}
.rec[data-crit="critical"] { border-left-color: var(--refused); }
.rec[data-crit="core"] { border-left-color: var(--accent); }
.rec[data-crit="cosmetic"] { border-left-color: var(--inert); }
.rec--unreadable { border-left-color: var(--refused); background: var(--refused-soft); }
.rec[hidden] { display: none; }
.rec__meta { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; font-size: 11.5px; color: var(--ink-faint); margin-bottom: 6px; }
.tier { text-transform: uppercase; letter-spacing: .08em; font-weight: 700; }
.tier--critical { color: var(--refused); }
.tier--core { color: var(--accent); }
.tier--cosmetic { color: var(--inert); }
.rec__project { font-family: var(--mono); color: var(--ink-soft); }
.rec__title { font-family: var(--serif); font-size: 19px; font-weight: 600; margin: 0 0 10px; line-height: 1.3; text-wrap: balance; }

.pair { display: grid; grid-template-columns: 62px 1fr; gap: 4px 12px; margin: 0 0 12px; font-size: 14px; }
.pair dt { font-size: 11px; text-transform: uppercase; letter-spacing: .07em; color: var(--ink-faint); padding-top: 3px; }
.pair dd { margin: 0; }
.src { font-family: var(--mono); font-size: 10.5px; text-transform: uppercase; letter-spacing: .05em; color: var(--ink-faint); border: 1px solid var(--rule); padding: 0 4px; white-space: nowrap; }
.absent { color: var(--caution); font-style: italic; }

.ask { background: var(--accent-soft); padding: 10px 12px; margin-bottom: 12px; border-left: 2px solid var(--accent); }
.ask h4 { margin: 0 0 3px; font-size: 11px; text-transform: uppercase; letter-spacing: .07em; color: var(--accent); }
.ask p { margin: 0; font-size: 14px; }

/* --- the check strip ----------------------------------------------------- */
.strip { list-style: none; margin: 0 0 12px; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.chip {
  display: flex; align-items: baseline; gap: 7px; padding: 4px 9px;
  border: 1px solid var(--rule-strong); background: var(--surface-sunk); font-size: 12.5px; max-width: 100%;
}
.chip__state { font-family: var(--mono); font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: .05em; white-space: nowrap; }
.chip__label { color: var(--ink-soft); overflow-wrap: anywhere; }
.chip--passed { background: var(--verified-soft); border-color: var(--verified); }
.chip--passed .chip__state { color: var(--verified); }
.chip--failed { background: var(--refused-soft); border-color: var(--refused); }
.chip--failed .chip__state { color: var(--refused); }
.chip--unusable, .chip--unverified { background: var(--refused-soft); border-color: var(--refused); border-style: dashed; }
.chip--unusable .chip__state, .chip--unverified .chip__state { color: var(--refused); }
.chip--stale { background: var(--caution-soft); border-color: var(--caution); }
.chip--stale .chip__state { color: var(--caution); }
.chip--unrun { background: var(--inert-soft); }
.chip--unrun .chip__state { color: var(--inert); }
.chip__more { margin-left: 2px; }
.chip__more summary { cursor: pointer; font-size: 11px; color: var(--ink-faint); text-decoration: underline; list-style: none; }
.chip__more summary::-webkit-details-marker { display: none; }
.chip__more[open] { flex-basis: 100%; }
.chip__why { margin: 8px 0 4px; font-size: 13px; }
.chip__cmd { margin: 0 0 4px; overflow-x: auto; }
.chip__meta { margin: 0; font-size: 11.5px; color: var(--ink-faint); font-family: var(--mono); }
.chip__tail { margin: 6px 0 0; padding: 8px; background: var(--ground); font-family: var(--mono); font-size: 11px; overflow-x: auto; white-space: pre-wrap; max-height: 220px; }
.no-checks { margin: 0 0 12px; font-size: 13px; color: var(--caution); }

/* --- blocks -------------------------------------------------------------- */
.block { margin: 0 0 14px; }
.block h4 { margin: 0 0 5px; font-size: 11px; text-transform: uppercase; letter-spacing: .07em; color: var(--ink-faint); }
.block ul, .block ol { margin: 0; padding-left: 20px; }
.block li { margin-bottom: 5px; font-size: 14px; }
.block p { margin: 0; font-size: 14px; }
.block--refused { background: var(--refused-soft); padding: 10px 12px 10px 14px; border-left: 2px solid var(--refused); }
.block--refused h4 { color: var(--refused); }
.block--caveat { background: var(--caution-soft); padding: 10px 12px 10px 14px; border-left: 2px solid var(--caution); }
.block--caveat h4 { color: var(--caution); }
.block--gaps { background: var(--surface-sunk); padding: 10px 12px; }
.block--independent .who { font-size: 13px; color: var(--ink-soft); margin-bottom: 4px; }
.block--independent .findings { font-family: var(--mono); font-size: 12px; color: var(--ink-faint); margin-top: 4px; }
.block--external .citation-note { font-size: 12.5px; color: var(--ink-faint); margin-bottom: 6px; }
.block--external ul { list-style: none; padding: 0; }
.conc { font-family: var(--mono); font-size: 10.5px; text-transform: uppercase; letter-spacing: .05em; padding: 1px 5px; margin-left: 6px; }
.conc--ok { color: var(--verified); border: 1px solid var(--verified); }
.conc--no { color: var(--refused); border: 1px solid var(--refused); }
.conc--old { color: var(--caution); border: 1px solid var(--caution); }
.covers { display: block; font-size: 12.5px; color: var(--ink-soft); margin-top: 2px; }
.inline-detail summary { cursor: pointer; }
.inline-detail p { margin: 6px 0 8px; padding-left: 10px; border-left: 2px solid var(--rule); color: var(--ink-soft); font-size: 13.5px; }

.steps { list-style: decimal; }
.step { display: flex; gap: 8px; align-items: flex-start; cursor: pointer; }
.step__box { margin-top: 5px; flex: none; }
.step__do { display: block; }
.step__expect { display: block; color: var(--ink-soft); font-size: 13px; }
.step__expect::before { content: "Expect: "; color: var(--ink-faint); }
.step__ac { display: block; font-size: 11.5px; font-family: var(--mono); color: var(--ink-faint); }
.criteria li { font-size: 14px; }
.commits { margin: 0; font-size: 12.5px; color: var(--ink-faint); }
.commits--none { color: var(--caution); }

.rec__more { margin-bottom: 12px; }
.rec__more > summary { cursor: pointer; font-size: 12px; text-transform: uppercase; letter-spacing: .07em; color: var(--accent); font-weight: 600; }
.rec__body { padding-top: 12px; }

/* --- the decision -------------------------------------------------------- */
.decide { border-top: 1px solid var(--rule); padding-top: 10px; margin-top: 4px; }
.decide__state { font-size: 13px; color: var(--ink-soft); }
.decide__state strong { color: var(--ink); }
.decide__controls { margin-top: 8px; display: flex; flex-direction: column; gap: 8px; }
.decide__buttons { display: flex; flex-wrap: wrap; gap: 6px; }
.btn {
  font: inherit; font-size: 13px; font-weight: 600; padding: 5px 12px; cursor: pointer;
  border: 1px solid var(--rule-strong); background: var(--surface); color: var(--ink); border-radius: 2px;
}
.btn:hover { background: var(--surface-sunk); }
.btn[aria-pressed="true"] { border-color: var(--accent); background: var(--accent-soft); color: var(--accent); }
.btn--accepted:hover { border-color: var(--verified); color: var(--verified); }
.btn--sent-back:hover { border-color: var(--refused); color: var(--refused); }
.decide__note { display: flex; flex-direction: column; gap: 3px; font-size: 11px; text-transform: uppercase; letter-spacing: .07em; color: var(--ink-faint); }
.decide__note textarea {
  font: inherit; font-size: 14px; text-transform: none; letter-spacing: 0; color: var(--ink);
  padding: 7px 9px; border: 1px solid var(--rule-strong); background: var(--surface); border-radius: 2px; resize: vertical;
}
.decide--saving .decide__state { color: var(--ink-faint); }

.foot { margin-top: 48px; padding-top: 16px; border-top: 1px solid var(--rule); font-size: 13px; color: var(--ink-faint); }
.foot p { margin: 0 0 6px; max-width: 66ch; }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

@media (max-width: 640px) {
  .counts { grid-template-columns: repeat(2, 1fr); }
  .pair { grid-template-columns: 1fr; gap: 0 0; }
  .pair dt { padding-top: 6px; }
}
@media (prefers-reduced-motion: reduce) {
  * { animation: none !important; transition: none !important; }
}
</style>

<div class="wrap">
  <header class="mast">
    <h1>${esc(title)}</h1>
    <p class="mast__sub">Every claim that has been handed over for judgment, with what backs it and what does not. A row is here until you record a verdict on it.</p>
    <p class="mast__meta">${rows.length} records &middot; built ${esc(when(generatedAt))}</p>
  </header>

  <nav class="counts" aria-label="Queue shape">${counters}</nav>

  <p class="honesty">
    <strong>${tally.withPassingChecks}</strong> of ${tally.total} rows have every declared check passing against what is here now.
    <strong>${tally.withNoCheckAtAll}</strong> declare no check at all.
    A check only counts when something signed the run, the command could actually have failed, and the code has not moved since.
  </p>

  <div class="filters">
    <label for="f-project">Project</label>
    <select id="f-project"><option value="">all</option>${projects.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join("")}</select>
    <label for="f-crit">Tier</label>
    <select id="f-crit"><option value="">all</option>${Object.keys(CRITICALITY_TIERS)
      .map((c) => `<option value="${esc(c)}">${esc(CRITICALITY_TIERS[c].label)}</option>`)
      .join("")}</select>
    <label for="f-q" class="visually-hidden">Search</label>
    <input type="search" id="f-q" placeholder="Search titles, summaries and asks">
  </div>

  ${sections}

  <footer class="foot">
    <p><strong>This page decides; it does not act.</strong> Checks run where the repository is, so nothing here runs a command, opens a diff or moves a branch. A verdict recorded here is a verdict recorded here - a session reads it back and does the work.</p>
    <p>Records live on disk. This page is a rendering of them at ${esc(when(generatedAt))}; rebuild it to see anything written since.</p>
  </footer>
</div>

<script>
(function () {
  "use strict";

  // --- filtering: pure DOM, no data needed ---------------------------------
  var q = document.getElementById("f-q");
  var proj = document.getElementById("f-project");
  var crit = document.getElementById("f-crit");
  var recs = Array.prototype.slice.call(document.querySelectorAll(".rec"));

  function applyFilters() {
    var term = (q.value || "").trim().toLowerCase();
    recs.forEach(function (el) {
      var okProject = !proj.value || el.dataset.project === proj.value;
      var okCrit = !crit.value || el.dataset.crit === crit.value;
      var okTerm = !term || el.textContent.toLowerCase().indexOf(term) !== -1;
      el.hidden = !(okProject && okCrit && okTerm);
    });
    document.querySelectorAll(".band").forEach(function (band) {
      var shown = band.querySelectorAll(".rec:not([hidden])").length;
      band.hidden = shown === 0;
      var c = band.querySelector(".band__count");
      if (c) { c.textContent = shown; }
    });
  }
  [q, proj, crit].forEach(function (el) { el.addEventListener("input", applyFilters); });

  // --- decisions: durable, or honestly absent ------------------------------
  // The page renders complete without this. If the store cannot be reached the
  // controls stay hidden and the row says so, rather than offering a button that
  // quietly drops what you tell it.
  var COLLECTION = "decisions";

  function setState(id, text) {
    var el = document.getElementById("d-state-" + id);
    if (el) { el.innerHTML = text; }
  }

  function describe(d) {
    if (!d || !d.state) { return "No verdict recorded."; }
    var on = d.at ? new Date(d.at).toISOString().slice(0, 10) : "";
    return "Recorded as <strong>" + d.state + "</strong>" + (on ? " on " + on : "") +
      (d.note ? ": &ldquo;" + d.note.replace(/[<&]/g, function (c) { return c === "<" ? "&lt;" : "&amp;"; }) + "&rdquo;" : "");
  }

  var use = (window.claude && typeof window.claude.use === "function")
    ? window.claude.use("db")
    : Promise.resolve(null);

  use.then(function (db) {
    if (!db) {
      document.querySelectorAll(".decide__state").forEach(function (el) {
        if (el.textContent.trim() === "No verdict recorded.") {
          el.textContent = "Verdicts cannot be saved in this view, so none are offered here.";
        }
      });
      return;
    }

    document.querySelectorAll(".decide__controls").forEach(function (el) { el.hidden = false; });

    // One subscription for the whole collection, not one per row.
    db.collection(COLLECTION).onSnapshot(function (snap) {
      snap.docs.forEach(function (doc) {
        var d = doc.data() || {};
        setState(doc.id, describe(d));
        document.querySelectorAll('.btn[data-rec="' + doc.id + '"]').forEach(function (b) {
          b.setAttribute("aria-pressed", String(b.dataset.verdict === d.state));
        });
        (d.checkedSteps || []).forEach(function (i) {
          var box = document.getElementById("s-" + doc.id + "-" + i);
          if (box) { box.checked = true; }
        });
      });
    }, function (err) {
      document.querySelectorAll(".decide__state").forEach(function (el) {
        el.textContent = "The verdict store stopped responding (" + err.code + "). Nothing typed here is being saved.";
      });
    });

    var inFlight = Object.create(null);

    function save(id, patch) {
      if (inFlight[id]) { return; }
      inFlight[id] = true;
      var panel = document.querySelector('.decide[data-rec="' + id + '"]');
      if (panel) { panel.classList.add("decide--saving"); }
      var ref = db.doc(COLLECTION + "/" + id);
      ref.get().then(function (snap) {
        var body = snap.exists ? Object.assign({}, snap.data()) : { recordId: id };
        Object.keys(patch).forEach(function (k) { body[k] = patch[k]; });
        body.at = Date.now();
        return ref.set(body);
      }).catch(function (err) {
        setState(id, "Could not save that verdict (" + (err && err.code ? err.code : "unknown") + "). It is not recorded.");
      }).then(function () {
        inFlight[id] = false;
        if (panel) { panel.classList.remove("decide--saving"); }
      });
    }

    document.querySelectorAll(".btn[data-verdict]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.dataset.rec;
        var note = document.getElementById("n-" + id);
        save(id, { state: btn.dataset.verdict, note: note ? note.value.trim() : "" });
      });
    });

    document.querySelectorAll(".step__box").forEach(function (box) {
      box.addEventListener("change", function () {
        var id = box.dataset.rec;
        var checked = [];
        document.querySelectorAll('.step__box[data-rec="' + id + '"]').forEach(function (b) {
          if (b.checked) { checked.push(Number(b.dataset.step)); }
        });
        save(id, { checkedSteps: checked });
      });
    });
  });
})();
</script>`;
}
