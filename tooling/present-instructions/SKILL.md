---
name: present-instructions
description: >-
  Render a step-by-step procedure — a runbook, setup guide, cutover plan, or any
  "here's what to do" list the user will EXECUTE over time — as a self-contained,
  interactive HTML checklist page (tickable steps, a per-step explanation of what
  AND why, exact commands, ownership badges, a progress counter) instead of a wall
  of chat text. Use when the user asks for instructions / steps / a runbook / a
  guide / "a checklist I can tick off" / "visa som checklista/instruktioner", or
  whenever you're about to hand over a multi-step manual procedure (esp. ops /
  setup / deploy / migration steps split between the user and the assistant).
  Distinct from `summary-page` (which reports what was DONE); this presents what
  is TO BE DONE. Global skill — applies in every project.
---

# Present Instructions

Turns a multi-step procedure into a self-contained interactive HTML page the user
can work through and tick off — each step explained (what + why), with the exact
command and who owns it — instead of a hard-to-follow wall of chat text. The file
is overwritten in place each run and opened in the default browser. Nothing is
added to the project, so there's nothing to clean up or gitignore.

## When to use

- The user asks for **instructions / steps / a runbook / a setup or cutover guide
  / "a checklist I can tick"** — or you're about to hand over a manual procedure
  with more than ~3 steps, especially ops/setup/deploy/migration work that the
  user (or a mix of user + assistant) will carry out over time.
- Prefer it whenever steps are **owned by different actors** (some by the user in
  a dashboard, some by the assistant), or when steps carry **warnings / ordering
  that matters** — the page makes ownership, order, and "why" legible.

Do **not** use it for a one-off command or a two-line answer, or to report work
already finished (that's `summary-page`).

Always also give the **short chat version** (one line on the goal, then the phase
names and who does what). The page is a companion, not a replacement.

## Where the file goes

Always the same fixed path, overwritten every time — never a new filename per run:

- Windows: `%TEMP%\claude-instructions.html`  (i.e. `C:\Users\<user>\AppData\Local\Temp\claude-instructions.html`)
- macOS/Linux: `/tmp/claude-instructions.html`

Fixed path outside any project dir = never ends up in git. (Distinct from
`summary-page`'s `claude-summary.html`, so the two don't clobber each other.)

## Steps

1. Write the HTML (template below) to the fixed path with the Write tool.
2. Open it: `Start-Process "$env:TEMP\claude-instructions.html"` (PowerShell) or
   `open`/`xdg-open` on macOS/Linux.
3. Still give the short chat summary in the same reply.

## Content rules (what makes this useful, not just pretty)

- **Group steps into phases** (logical stages, e.g. "Finish setup", "Validate",
  "Cut over", "Steady state"). A phase carries a one-line "who / when".
- **Every step = checkbox + short imperative title + a "why" + the exact action.**
  The *why* is non-negotiable — a step the user doesn't understand is a step they
  do wrong. Put commands in `<pre><code>` blocks, one action per block, no `$`
  prompt. Never invent a command or a URL you're unsure of — say "your prod URL"
  and show the shape, or point to the canonical doc.
- **Ownership badges** so it's obvious who acts: e.g. `you (ops)`, `assistant`,
  `done`, `löpande`. Steps the assistant will do are listed too (so the user sees
  the whole flow) but flagged as not-their-action.
- **Warnings / gotchas as callouts** (danger = must-not-skip, info = handy check).
  Put ordering hazards up front ("do X FIRST, or Y breaks").
- **Progress counter** ("N / M steg klara") updates as boxes are ticked; ticking a
  step strikes its title and dims its body.
- **Match the user's language** (write the steps in the language the conversation
  is in).
- **Self-contained**: opened via `file://`, so NO external CSS/JS/fonts/images —
  inline everything. Reset state each open is fine (it's a working session).
- Keep the same dark aesthetic as `summary-page` for family resemblance.

## HTML template

Copy this structure; replace the placeholder phase/steps with the real procedure.
Delete phases that don't apply. Keep the `<style>` and `<script>` as-is.

```html
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Runbook — {{TITLE}}</title>
<style>
  :root {
    --bg:#12141a; --panel:#1b1e27; --panel2:#151821; --text:#e6e8ef; --muted:#9aa0b0;
    --green:#3ddc84; --yellow:#f4c95d; --red:#ff6b6b; --accent:#7aa2ff; --line:#2a2e3a;
  }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font:15px/1.6 -apple-system,Segoe UI,Roboto,sans-serif; padding:32px; }
  .wrap { max-width:860px; margin:0 auto; }
  h1 { font-size:23px; margin-bottom:4px; }
  .meta { color:var(--muted); font-size:13px; margin-bottom:24px; }
  .phase { background:var(--panel); border-radius:12px; padding:20px 22px 8px; margin-bottom:20px; border:1px solid var(--line); }
  .phase > h2 { font-size:13px; text-transform:uppercase; letter-spacing:.06em; color:var(--accent); margin:0 0 4px; }
  .phase > .who { font-size:12px; color:var(--muted); margin:0 0 14px; }
  .step { border-top:1px solid var(--line); padding:14px 0; }
  .step:first-of-type { border-top:none; }
  .step-head { display:flex; align-items:flex-start; gap:10px; cursor:pointer; font-weight:600; }
  .step-head input { accent-color:var(--green); width:18px; height:18px; margin-top:2px; cursor:pointer; flex:none; }
  .step.done .step-title { color:var(--muted); text-decoration:line-through; }
  .step.done .step-body { opacity:.5; }
  .step-title { font-size:15px; }
  .step-body { margin:8px 0 2px 28px; color:#d3d6e0; }
  .step-body p { margin:6px 0; }
  .why { color:var(--muted); font-size:13.5px; }
  .why b { color:#c3c8d6; font-weight:600; }
  code { background:#0d0f14; border-radius:5px; padding:1.5px 6px; font-family:Consolas,monospace; font-size:12.5px; }
  pre { background:#0d0f14; border-radius:8px; padding:11px 13px; overflow-x:auto; margin:8px 0; border:1px solid var(--line); }
  pre code { background:none; padding:0; }
  .badge { display:inline-block; font-size:11px; padding:2px 8px; border-radius:20px; font-weight:600; }
  .b-done { background:rgba(61,220,132,.15); color:var(--green); }
  .b-you { background:rgba(244,201,93,.15); color:var(--yellow); }
  .b-me { background:rgba(122,162,255,.15); color:var(--accent); }
  .callout { background:var(--panel2); border-left:3px solid var(--yellow); border-radius:6px; padding:10px 14px; margin:10px 0 4px 28px; font-size:13.5px; color:#e8e2cf; }
  .callout.danger { border-left-color:var(--red); color:#f3d3d3; }
  .callout.info { border-left-color:var(--accent); color:#d3ddf3; }
  a { color:var(--accent); }
  .prog { font-size:12px; color:var(--muted); margin-left:8px; }
</style>
</head>
<body>
<div class="wrap">
  <h1>{{TITLE}}</h1>
  <div class="meta">{{ONE_LINE_GOAL}} <span id="prog" class="prog"></span></div>

  <!-- Repeat a .phase per stage. Ownership badge in the <h2>. -->
  <div class="phase">
    <h2>{{PHASE NAME}} <span class="badge b-you">you (ops)</span></h2>
    <p class="who">{{one line: who / when}}</p>

    <!-- Repeat a .step per action. -->
    <div class="step">
      <label class="step-head"><input type="checkbox"><span class="step-title">{{N. Imperative title}}</span></label>
      <div class="step-body">
        <p class="why">{{WHY this step matters, plainly}}</p>
        <p>{{what to do}}</p>
        <pre><code>{{exact command}}</code></pre>
        <!-- optional: <div class="callout danger">must-not-skip warning</div> -->
      </div>
    </div>
  </div>
</div>
<script>
  const steps=[...document.querySelectorAll('.step input[type=checkbox]')];
  const prog=document.getElementById('prog');
  function refresh(){ const d=steps.filter(b=>b.checked).length; prog.textContent=d+' / '+steps.length+' steps done'; }
  steps.forEach(b=>b.addEventListener('change',()=>{ b.closest('.step').classList.toggle('done',b.checked); refresh(); }));
  refresh();
</script>
</body>
</html>
```
