# Review output format

Six sections, in this order. Omit a section only when it is genuinely empty,
and say so in one line rather than deleting the heading - an absent section
reads as forgotten, an empty one reads as checked.

Keep the whole thing short enough to read in two minutes. If it is longer than
the diff deserves, the ranking in step 2 was not applied.

---

## 1. Intent - asked, claimed, done

Two or three lines, and it comes first because it is the only section a test
suite could never produce.

State the task as the reviewer gave it before reading, then whether the change
matches it. Name any of the three gaps that is real:

> **Asked:** stop a deleted project from taking issued invoices with it.
> **Claimed:** the PR says it guards the delete path.
> **Done:** it guards the live column and not the legacy one, so the rows least
> likely to be noticed are still taken. Asked and done disagree; the description
> is honest about what was built and the build is short of the ask.

**Scope, in the same section:** anything the diff does beyond the ask, listed
plainly. Not as a complaint - a rename or a tidy-up alongside the fix is often
fine - but it has to be *named*, because unnamed extra work is what gets
approved by a reviewer whose attention was spent elsewhere.

If intent was unavailable, say so here in one line and say that the rest of the
review cannot speak to whether this solves the right problem.

---

## 2. What must not be wrong here

One or two lines. The critical domains this change touches, named, and why they
are critical. This frames everything below and it is the sentence the reviewer
carries into the conversation with the author.

> Touches invoice generation and the project delete cascade. A defect here bills
> a client wrongly or removes work that an issued invoice refers to; neither is
> recoverable by re-running anything.

If nothing critical is touched, say that plainly and expect the rest to be
short. Most changes are not dangerous, and a review that manufactures alarm
about a copy change trains the reader to discount the one that matters.

---

## 3. Findings, ranked by what a failure costs

Each finding gets four things and nothing else:

- **Where** - file and line, or the smallest quoted fragment that locates it.
  Quote the text rather than trusting a line number; a warning on the wrong line
  accuses innocent code and pulls attention away from the guilty.
- **What is wrong** - one sentence.
- **Why it matters** - the concrete failure, with inputs if you have them. Not
  "this could be a problem".
- **What would resolve it** - the shape of the fix, not the fix itself.

Ranked by cost of failure, not by confidence and not by order in the diff.

Mark anything you are unsure of as unsure. A finding that turns out to be wrong
is cheap; a finding presented with false certainty spends the author's trust
and they discount the next one.

---

## 4. Doubts - things that need the author, not a fix

Separate from findings on purpose. These are the questions where the code is not
enough and only the person who wrote it knows:

- Why was this removed?
- Was this case considered and rejected, or not considered?
- Is this the third fix to the same thing, and does the shape need to change?
- What does this depend on that is not in the diff?

**A doubt is not a soft finding.** It is a question whose answer decides whether
there is a finding at all, and asking it costs the author one sentence while
guessing costs a wrong review.

---

## 5. What would make this believable

Scaled by the criticality from section 2, and this is the section that replaces
tests when there are none.

State what evidence would be enough - not what tests should exist in an ideal
world, but what the author could actually produce today:

- For a destructive path or an authorisation change: it was run, and here is
  what happened. A demonstration beats an argument, and it is cheap.
- For a two-actor situation - a lost update, a race, a permission - one actor
  cannot observe it. Say that explicitly, because it is the most common way a
  "verified" claim is honestly wrong.
- For a fix: the check that fails without the fix. If nothing fails without it,
  either the fix is unnecessary or the check does not test it.
- For presentation: a screenshot is fine, and asking for more is waste.

Where evidence already exists in the PR, say which claim it covers - and which
claims it does not.

---

## 6. What was not read

The section that makes the other five trustworthy. List what you deliberately
did not open and why: files below the criticality line, generated code, lock
files, fixtures, translations.

Also list anything you **could not** assess and the reason - a runtime you
cannot exercise, a service you cannot reach, domain knowledge you do not have.
"I cannot judge whether this tax rate is correct" is a useful sentence and
pretending otherwise is not.

Never let this section be empty. If everything really was read, the diff was
small enough that the reviewer did not need this skill.
