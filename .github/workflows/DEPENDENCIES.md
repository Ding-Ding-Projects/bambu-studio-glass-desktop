# Workflow dependencies

Every job installs what it needs; nothing is assumed to be on the runner.

| Workflow | Job | Needs | Comes from |
| --- | --- | --- | --- |
| Release | release | Node.js 22.12.0, CMake 4.5.1, GitHub CLI 2.63.2 | `download-dependencies.bat`, pinned in `build.manifest.json` with SHA-256 |
| Release | release | Visual Studio Build Tools (C++) | found with vswhere, else installed by `download-dependencies.bat` with winget |
| Release | release | npm packages for the app and the build assistant | `npm ci` from each `package-lock.json` |
| Release | release | git | `actions/checkout` and the runner image; `scripts/bundle-source.cjs` reads the commit |
| Engine | build | CMake, MSVC | runner image (windows-latest) |
| Desktop app | package | Node.js 22.12.0 | `actions/setup-node` |
| Desktop app | package | CMake, MSVC | runner image (windows-latest) |
| Website | build | Node.js 22.12.0 | `actions/setup-node`. The site build uses no npm package; its fonts are files in `site/fonts` |
| Website | deploy | nothing on the runner | `actions/deploy-pages` publishes the artifact that the build job uploaded |

Not done yet (see ROADMAP.md): a fresh-machine bootstrap test that proves this list is complete.
