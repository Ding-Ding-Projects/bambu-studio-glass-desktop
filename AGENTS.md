# Agent guide

This file tells coding agents how to work in this repository.

## Agent conversation vocabulary

Agents working in this repository use the shared private conversation vocabulary defined in
the maintainer's canonical agent instructions for every reply, including chat prose, visible
reasoning, status lines, and task or session titles. Read those instructions and apply them
in full. They are deliberately not restated here, because this file is part of this
repository's public record.

That vocabulary never appears in anything published. Keep it out of commit messages, branch
names, code, code comments, test names, documentation, this file, issues, pull requests,
discussions, release notes, published sites, logs, and every other file in this repository.
Published writing uses ordinary professional English, and exact technical identifiers always
keep their literal spelling. The single documented public-safe exception is named in those
canonical instructions; do not infer any other.

Scan any text bound for a public surface against that vocabulary before publishing it. A
reviewer cannot tell a correct release note from a leaking one by reading it, so the scan is
a step, not a habit.

## Repository conventions

- **Build entrypoints:** every build goes through the root `build.bat` and every installer through the root `build-installer.bat`. Both install missing tools with Chocolatey, using pinned versions, and check each tool after installing it.
- **Build assistant:** `tools/build-assistant/` is a small desktop app with Build, Build and run, and Build installer buttons over those two scripts. It ships as one portable `.exe`.
- **Design first:** anything visible is drawn in Claude Design before it is built. The boards live in `design/`, one feature category per page, each with Tweaks and a sticky note.
- **Roadmap:** `ROADMAP.md` is a checklist. Tick an item only when it is built and verified; never delete an item to make the list look done.
- **Handoff:** `HANDOFF.md` says where the work stands and what comes next. `CLOSEOUT_PROMPT.md` is refreshed at the end of every task.
- **Commits:** author, committer and trailer are `Claude Fable 5.2 <noreply@anthropic.com>`, ending with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Messages are in English with a playful Hong Kong Cantonese line, and the subject says exactly what changed. No em dashes.
- **Branches:** work lands on `main`. Check it with `git ls-remote` after every push. Never force-push.
- **Releases:** every release is a normal release with its own tag, never a draft or a prerelease.
- **License:** GNU AGPL 3.0, like Bambu Studio. Keep `LICENSE` and `NOTICE.md`.
