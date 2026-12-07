# Memory entry format

One fact per file, plus one line in that store's `MEMORY.md`.

**The store you are writing into overrules this file.** Stores differ in file naming and index style. Read a few existing entries in the target directory and match them; this file describes the common shape, not a standard to impose on a store that does something else.

## File name

`<type>_<topic>.md`, lowercase, underscores. The type prefix is what makes the directory skimmable:

| Type | Holds |
|---|---|
| `user` | Who the user is: role, expertise, standing preferences. |
| `feedback` | Guidance on how to work. Corrections and confirmed approaches both. |
| `project` | Ongoing work, goals or constraints not derivable from the code or git history. |
| `reference` | Pointers to external things: URLs, dashboards, tickets, file locations. |

## Frontmatter

```yaml
---
name: <the file name without .md>
description: "<one line, used to decide relevance during recall>"
metadata:
  node_type: memory
  type: user | feedback | project | reference
  originSessionId: <session id, if known>
  modified: <ISO 8601 timestamp>
---
```

The `description` is the field a future session reads when deciding whether to open the file, so it has to say what the fact *is*, not what area it is about. "Reply in the user's language, every turn" works. "Notes on language" does not.

## Body

State the fact, dated, with the quote or observation it came from where that matters.

For `feedback` and `project`, follow with two labelled parts. They are not decoration:

- **Why:** the reasoning. Without it the rule gets re-litigated on the first day it is inconvenient, which is the day it matters.
- **How to apply:** what to actually do differently, concrete enough to act on. A rule that does not say what changes is a rule that changes nothing.

Link related entries with `[[their_file_name]]`. Link generously. A `[[name]]` with no file behind it yet is fine: it marks something worth writing, not a broken link.

## The index line

One line in that store's `MEMORY.md`:

```markdown
- [Short title](file_name.md) - the hook, i.e. the fact compressed to a clause
```

The hook is what a future session scans. Make it the claim itself, not the category: "Fix found gaps AND write them up" beats "about documenting findings".

Add it in the section where similar entries already sit. Do not append to the end of the file by reflex; the grouping is doing work.

## Before writing, two checks

1. **Does an entry already cover this?** Read `MEMORY.md`. Update the existing file rather than creating a second one. Two entries on one subject is the normal failure here, because the same fact gets learned twice in different words and neither version ends up trusted.
2. **Is this actually durable?** Not something the repo, the commit history or a project document already records, and not something that only matters to the conversation you just had. If it only matters to this work, it is handoff state, not memory.

## After writing

Confirm both the file and the index line are on disk. An entry without a pointer is an entry nobody finds, and it fails silently: the file exists, so nothing looks wrong.
