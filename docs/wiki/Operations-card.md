<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Operations card

How to work in this repository, on one page. [AGENTS.md](Agent-guide) has the full rules and wins wherever the two differ.

## Where things are

| Part | Folder | Its tests |
| --- | --- | --- |
| Desktop app (Electron, glass interface) | `app/` | `cd app && npm test` |
| Slicing engine (C++17) | `engine/` | `ctest` in the build folder |
| Build assistant | `tools/build-assistant/` | `cd tools/build-assistant && npm test` |
| Hosted Glass and deployment | `hosted/`, `tools/deploy/`, `appliance/` | `node --test hosted/tests/*.test.cjs tools/deploy/tests/*.test.cjs`. See [appliance checks](Appliance). |
| Door monitor and its deployment assistant | `door-monitor/` | `cd door-monitor/server && npm test` |
| Website | `site/` | `cd site && node build.mjs && node --test tests/*.test.mjs` |
| Design boards | `design/` | drawn before anything visible is built |

## Building

For local engine checks, run `build.bat /s --with-tests`, then `ctest --test-dir build -C Release --output-on-failure` using the pinned CMake tools. The default release build omits the test executable and fake network plug-in.

- `build.bat` builds, `build-installer.bat` makes the installer. Both fetch missing tools at pinned versions first.
- `build.bat --run` builds and opens the app.

## Before every push

1. Run the tests of each part you changed (table above).
2. After a website layout change, run the clipping check (`site/clip-matrix.cjs`) and keep it at 0 faults.
3. `node scripts/wording-lock.mjs` must say the lock holds.
4. After editing an article, run `node site/wiki.mjs` and inspect the generated diff. Run `node site/wiki.mjs --check` before publishing. An outdated copy blocks both the website and the release PDF.
5. Tick a `ROADMAP.md` item only when it is built and checked. Update `HANDOFF.md`.

## Pushing

- Work lands on `main`. Check the remote with `git ls-remote` after the push. Never force-push.
- Release builds run on each branch. Only a verified main release may become the default download. New commits may supersede queued builds. The hosted image uses the exact main revision. The appliance workflow verifies boot separately.
- Commit messages are in English, say exactly what changed and use no em dashes.

## Never

- Never remove a feature or a roadmap item to make a list look done.
- Never show the AMS as anything but "Ink Dispenser", or filament as anything but "Ink", in the interface.
- Never change the wording rules section of AGENTS.md without `node scripts/wording-lock.mjs --update --reason "why"`.
