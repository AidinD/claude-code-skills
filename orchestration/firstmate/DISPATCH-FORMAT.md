# Dispatch formats

The four artifacts the first mate produces. Keep the judgment in `SKILL.md`;
this file is only the shapes.

## 1. The dispatch table

Posted once, before any `Agent` call. One confirmation for the whole batch.

```
Dispatching 3 crewmates:

| # | Task                          | Kind  | Model  | Worktree | Verified by       | Review      |
|---|-------------------------------|-------|--------|----------|-------------------|-------------|
| 1 | Fix flaky login test          | ship  | sonnet | yes      | npm test -- login | code-review |
| 2 | Rename theme tokens, 14 files | ship  | haiku  | yes      | npm run build     | none        |
| 3 | Where does auth token expire? | scout | haiku  | no       | report only       | none        |
| 4 | Rework the token refresh path | ship  | opus   | yes      | npm test + E2E    | ship-review |

Cap is 4 concurrent; all 3 go now. Nothing commits to main, nothing pushes.
Go?
```

Keep it to one line per crewmate. If a row needs a paragraph to explain, the
split is wrong - go back and re-split by blast radius.

The Model column is not decoration: it is the visible record of the
right-sizing call, so an all-sonnet table is immediately obvious as a skipped
decision rather than a considered one.

## 2. The crewmate brief

The load-bearing artifact. Passed as the `Agent` tool's `prompt`. Every section
is required; the last line is mandatory in every brief without exception.

```
Repo: D:\Code\acme-web   (you are in your own git worktree)

What the captain asked for, in his words:
"the login test is flaky, it fails maybe 1 in 5 on CI but never locally"

Your task:
Find the actual cause of the flake and fix it. Not a retry wrapper, not an
increased timeout unless you can show the timeout is genuinely the cause.

Done means:
- the root cause is identified and stated in your report
- the fix is in place
- `npm test -- login` passes 5 runs in a row

Constraints:
- Commit on your own scratch branch only. Never on main. Never push.
- Do not touch anything outside the login test path and its source.
- If the fix turns out to need a decision the captain has to make, stop and
  report the decision instead of picking for him.

Report back: what the cause was, what you changed, the risk, and how you
verified it. Your final message is the return value - no preamble.

Do this work yourself in this turn. Do not call the Agent tool and do not
delegate to another agent.
```

Notes that make or break this:

- **His words, verbatim.** A paraphrase loses the detail that identifies the
  bug. Keep diacritics and the original language intact if that is how he said it.
- **"Done means" is testable or it is not written.** "Improve X" is not a
  brief.
- **The no-delegation line is the last line, every time.** It has been left out
  before, by a session that had already read the rule, and cost ~435k tokens.
- **Name the stop condition.** A crewmate that guesses on a captain-level
  decision produces work that has to be thrown away.

For a **scout**, replace "Your task" with the question, drop the commit
constraints, and end with: `Write nothing. Your report is the deliverable.`

## 3. The ledger row

`.firstmate/fleet.md` at the repo root. Append at dispatch, edit in place on
completion. Plain markdown, because the reader is the next session.

```markdown
# Fleet ledger

<!-- One row per crewmate. Status: dispatched | done | failed | landed. -->

| id | task                  | kind  | branch            | status     | outcome |
|----|-----------------------|-------|-------------------|------------|---------|
| c1 | fix flaky login test  | ship  | fm/flaky-login    | done       | root cause: unawaited redirect; 5/5 green. Not landed. |
| c2 | dark mode settings    | ship  | fm/dark-mode      | dispatched | - |
| c3 | auth token expiry     | scout | -                 | done       | expires in authClient.ts:88, 15min hardcoded. |
```

`landed` is only written after the captain says to land it. Nothing else may
write that status.

## 4. The report block

One per finished crewmate, in chat. This is his status channel - it has to stand
on its own without him opening the diff.

```
**c1 - flaky login test** (done, not landed)
- Cause: the test asserted before the post-login redirect resolved; CI's slower
  box lost the race about 1 in 5.
- Changed: awaits the navigation promise instead of a fixed 200ms sleep.
- Risk: low. One test file, no source change.
- Verified: `npm test -- login` 5/5 green.
- Branch `fm/flaky-login`, worktree still on disk.
```

Then, separately, decisions - **one at a time, highest impact first**:

```
One decision before I go further: c2 found the settings panel has no theme
token layer at all, so dark mode means either (a) adding one properly, ~2h and
touches every panel, or (b) a scoped override just for settings, ~20min and
technically debt. Which?
```

Never batch decisions. A wall of four questions gets one answer.
