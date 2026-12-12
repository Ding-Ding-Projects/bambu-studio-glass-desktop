<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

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

- **Operations card:** `docs/operations.md` is the one-page version of how to work here. Keep it short and in step with this file.
- **Wording rules lock:** the section above is locked by its SHA-256 in `wording-rules.lock.json`. The website build and the Release workflow stop when it changes without a lock update, and so does `scripts/hooks/pre-push` once turned on with `git config core.hooksPath scripts/hooks`. To change the section on purpose, run `node scripts/wording-lock.mjs --update --reason "why"`, which keeps the reason in the lock's history.
- **Build entrypoints:** every build goes through the root `build.bat` and every installer through the root `build-installer.bat`. Both call `download-dependencies.bat`, which downloads missing tools at the versions pinned in `build.manifest.json`, checks each download against its SHA-256 and installs it under `%LOCALAPPDATA%\BambuStudioGlass\toolchain`. The C++ compiler comes from Microsoft through winget, with Chocolatey as the fallback.
- **Build assistant:** `tools/build-assistant/` is a small desktop app with Build, Build and run, and Build installer buttons over those two scripts. It ships as one portable `.exe` that carries the source of its commit, so it can build with no checkout.
- **Design first:** anything visible is drawn in Claude Design before it is built. The boards live in `design/`, one feature category per page, each with Tweaks and a sticky note.
- **Wording:** the interface always shows the AMS as "Ink Dispenser" and filament as "Ink". Setting keys, file formats and code identifiers keep their real names.
- **Important buttons:** the important button of a screen or dialog is a filled button (`g-btn is-filled`), and every filled button carries the shiny highlight (a soft glow and a moving sheen) from `app/ui/kit.css`. Use `data-g="cta"` for anything else that should shine. Danger buttons never shine, and neither does a button that agrees to someone else's terms (`is-calm`). Every button has an icon from the kit. The build assistant uses a copy of the kit; run `node scripts/sync-kit.cjs` after changing it.
- **Move map:** `docs/move-map.md` says what the move from Bambu Studio takes, in stages. The boards for it are in `design/screen-map/`.
- **Roadmap:** `ROADMAP.md` is a checklist. Tick an item only when it is built and verified; never delete an item to make the list look done.
- **Handoff:** `HANDOFF.md` says where the work stands and what comes next. `CLOSEOUT_PROMPT.md` is refreshed at the end of every task.
- **Commits:** author, committer and trailer are `Claude Fable 5.2 <noreply@anthropic.com>`, ending with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Messages are in English with a playful Hong Kong Cantonese line, and the subject says exactly what changed. No em dashes.
- **Branches:** work lands on `main`. Check it with `git ls-remote` after every push. Never force-push.
- **Releases:** every push publishes one normal release with its own tag, never a draft or a prerelease. GitHub Actions runs no tests or lint; run `npm test` in `app/` and `tools/build-assistant/` and `ctest` locally before pushing.
- **Windows first:** the supported builds and releases are for Windows.
- **License:** GNU AGPL 3.0, like Bambu Studio. Keep `LICENSE` and `NOTICE.md`.
