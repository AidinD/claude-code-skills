# Handoff body format

This is the body you write to a file and pass as `--body`. The script adds the header above it: the topic name, the latest-only notice, the date and the session title. Do not write those yourself.

Written for one reader: whoever opens this topic next, weeks later, knowing nothing about the session that produced it. Everything below serves that reader, so anything they would skip is a reason to cut it.

## Shape

```markdown
## Handoff: <one line naming the subject, not the session>

**Context:** What this work is, why it exists, and the framing a newcomer would
otherwise get wrong. Two to five sentences. This is the part that saves the next
session from re-deriving the premise.

### Durable artifacts (read these for full content - not duplicated here)
- `<path>` - what it holds
- `<url>` - what it holds

### Key decisions and why
1. **<The decision>:** what was chosen and the reasoning that made it win.
   Include the alternative that lost when it was a close call.
2. ...

### Current state
Where the work actually stands right now. What is finished, what is half-finished
and in what way, what has been agreed but not done.

### Next steps
- The concrete next action, specific enough to start without asking anything.
- Open questions that need the user, marked as needing the user.

<one line on sensitive information: either that none appeared, or what was
redacted and where the real value lives>
```

## Rules that decide whether it is worth reading in three weeks

- **Reference, never duplicate.** If a document, commit, task or issue already holds the content, give its path and one line on what it holds. A copy here goes stale while looking current, and the next session cannot tell which one is right.
- **Decisions carry their reasoning.** A decision without its why gets re-opened, and the reasoning is the expensive part to reconstruct. This is the section that most justifies the file existing.
- **Distinguish agreed from done.** These read identically in a transcript and mean different things to whoever picks the work up.
- **Next steps are actions, not topics.** "Continue the walkthrough from section 2, one section at a time, pausing for confirmation" is usable. "Continue the walkthrough" is not.
- **Say what is uncertain.** A handoff that reads as uniformly confident makes the next session confident about the wrong things. Mark what was a guess.
- **Write plainly.** No term, error code or acronym without a plain-language gloss on first use. The reader did not attend the session where it was introduced.

## Optional section, when it earns its place

```markdown
### Suggested skills
- `<skill>` - why the next session would want it
```

Include this only when a skill is genuinely non-obvious for the topic. A list of skills the next session would have reached for anyway is noise.

## Length

Whatever the topic actually needs. The real ones in the store run roughly 40 to 90 lines. A handoff that grows past that is usually duplicating a document it should be linking, or reporting a conversation instead of its outcome.
