---
name: proposal-page
description: Build a proposal as one standalone HTML file that the user sends to someone else (a colleague, a stakeholder, a client) - a short slide deck that gives the proposal fast, then compact details with a comment box under every section, any questions that need an answer, and one button that copies everything back in a single paste. Use whenever a plan, mock, design or idea is going to another person for their reaction or is brought to a meeting as a proposal - "skicka förslaget till X", "gör ett förslag", "ta med som förslag på mötet", "en mock jag kan skicka", "så att X kan svara", "proposal for", "send this to". NOT for pages only the user reviews (use lavish), reports of finished work (summary-page) or step-by-step instructions (present-instructions).
---

# Proposal page

A proposal that leaves the session is read by someone who was not in it, who
does not run Lavish, and who answers in Slack. Two things decide whether it
works: **the proposal itself has to land in a minute**, and **what the reader
thinks has to come back in one paste**. Otherwise it comes back as "looks good"
plus a meeting, or not at all.

**Local setup first.** If a `LOCAL.md` sits beside this file, read it before
building: it carries this machine's conventions (who the user is, the readers'
default language, where exports go), and where it differs from this file it
wins. It is not part of the shared skill.

## Two readers in one person

Every reader is first a **skimmer**: they want to know what is proposed and
what it looks like, fast. Only some then become a **commenter** who reads the
details and writes back. The page serves both in that order.

- **The deck is the proposal.** Five to eight slides that can be shown on a
  screen in a meeting. One idea per slide, *shown rather than argued*: bars,
  before and after, side by side, a mock, one big number, the same invented
  example carried through. A slide that needs a paragraph is a details section.
- **The details are the appendix.** Short sections, bullets and tables, each
  with its comment box. This is where the alternatives, the open issues and
  the next steps live, for the reader who wants them.

Why this shape: the first version led with context, reasoning and radio
questions. A reader of an early proposal said the only interesting part was the
proposal itself; they did not care why, skipped the questions, and wanted it as
slides with comparisons and examples. Combining the two - slides first, the
shorter details after, comment boxes kept - read clearly better and became the
standard.

## What the page always has

Start from `template.html` in this folder. Keep its three scripts unchanged.

1. **The deck**, opening with the proposal in one sentence and ending with what
   it takes. In between: today as a picture, the comparison, the mock, the
   alternatives as one card each with the verdict in the title.
2. **Mocks in the product's own look and UI language.** Show the screen, not a
   description of it. Use invented example data. Never use real customers,
   contacts or colleagues from the source material, because the file travels.
3. **Short details**: how it works, the alternatives as a table with a verdict
   and a one-line why, what is out of scope, next steps. Settled decisions are
   stated as decided ("Decided:"), never asked - asking invites a reopen.
4. **A comment box under every section** (the deck gets one too), added by the
   script, and a bar fixed to the bottom of the screen with a live count and
   one button that copies answers and comments together, each comment
   labelled with its section. An inline button gets scrolled past.

## Questions: only when an answer is needed

The pushback on dropping them: if the sender needs answers, the questions
belong on the page. So the questions section is **optional, not gone**.

- **Include it** when the sender cannot proceed without the reader's call -
  which option, who decides, what is in scope. Name it for what it is
  ("Needs your answer").
- **Leave it out** when the page is for reaction, not decision. The comment
  boxes already collect that; questions nobody needs answered read as homework
  and get skipped, and so does the page around them.
- When included: few and real (if the answer would not change what gets built
  or decided, it is not a question), the recommended option first, pre-checked
  and marked "(recommended)", so a reader who agrees answers by doing nothing.

## Judgement

- **Language follows the reader.** Write the page in the reader's language and the
  mock's UI text in the product's own language.
- **Numbers on slides must add up.** Every bar width, percentage and remainder
  is derived from the same example; check the arithmetic before handing over.
- **Review it with the user first in Lavish** (`npx -y lavish-axi <file>`), so
  their comments come back to the session. Then export a standalone copy with
  `npx -y lavish-axi export <file> --out "<Downloads>/<name>.html"` and hand
  them the file. They send it, never the session.
- **When a change is made after their review**, mark it with Lavish revision
  markers and re-export, so they and the reader see what moved.
- **Test before handing over**, on the exported file: arrow keys and buttons
  move the deck, typing in a comment box does not, the present button covers
  the screen and Esc leaves it, the copy button returns the
  answers and a filled comment, nothing overflows at phone width. The built-in
  browser refuses `file://` pages, so serve the exported copy from a scratch
  folder (`python -m http.server`) and stop the server afterwards.

## Not for

- A page whose point is the user's own reaction: use `lavish`.
- Reporting work already done: use `summary-page`.
- A checklist someone executes: use `present-instructions`.
