# Build assistant

A small Windows app that runs the repository's own `build.bat` and
`build-installer.bat` and shows their output. It adds no build logic of its
own: every button runs one of those scripts with fixed flags.

| Button | Runs |
| --- | --- |
| Build | `build.bat /s` |
| Build and run | `build.bat /s /run` |
| Build installer | `build-installer.bat /s` (adds `--no-publish` when the box is off) |

Stop ends the whole process tree. Copy log copies the output, and Open output
folder opens `app\dist`.

![Build assistant, dark](../../docs/screenshots/build-assistant-dark.png)

## Building with no checkout

The packaged exe carries the full source of the commit it was built from in
`resources/source`, with a SHA-256 for every file in `source-manifest.json`.
When no checkout is found next to the exe, "Use the source built into this
app" copies those files to `%LOCALAPPDATA%\BambuStudioGlass\source\<commit>`,
checks every file against its hash, writes `SOURCE_COMMIT`, and builds there.
A copy that no longer matches is replaced. Publishing a release still needs a
real git checkout, so installers built from the bundled source are built only.

## Developing

```
npm ci
npm test
npm start
npm run dist
```

`npm run dist` first runs `scripts/bundle-source.cjs`, which copies the
committed bytes of every tracked file (not the working copy) and refuses to
run on uncommitted changes unless given `--allow-dirty`. The exe is unsigned.
