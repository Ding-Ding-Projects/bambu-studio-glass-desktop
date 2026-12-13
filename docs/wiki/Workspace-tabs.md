<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Work with several projects

## Keep models separate

Open a model, a 3MF project or a G-code file from Home, the picker or recent files. The file strip above the workspace shows the open documents. Selecting the same local file again focuses its existing tab. Two files with the same name in different directories keep independent models and print output. The hosted edition assigns a new handle to each upload.

Use **New project** or **Ctrl+N** for an empty plate. To put another model on the current plate, use **Add a model to the plate** or drop it onto an occupied Prepare workspace. Dropping a model on Home or Preview opens a separate document.

- **Ctrl+Tab** and **Ctrl+Shift+Tab** switch projects. Each keeps its plates, selections, undo and redo history, view, process and Ink choices, layer preview and printable file in memory.
- **Ctrl+W** closes the active project. A dot marks edits. Closing a modified project or quitting asks before discarding those edits. Cancel keeps the work open. Exporting G-code saves printer instructions only.
- Switch projects during a slice or comparison. Each result belongs to the project revision that started it. Returning restores its preview, original printer profile and print preparation mode. Changing the plate or slicing settings cancels obsolete work and clears outdated output. Opening a G-code file directly does not grant a verified preparation mode.
- File imports hold the editor until all shapes are ready. During an import, choose **Queue** to switch projects afterwards. If a new file cannot be read, the previous document stays available.

## Run jobs in order

When the engine is busy, choose **Queue slice** on another project. The button shows the position, with a cancel control beside it. **Job queue** beside the file tabs and in the command palette opens the running and waiting jobs. Each row shows its name, time and what it follows. Move a waiting job earlier or later, cancel it individually or choose **Cancel all**.

A failed job pauses the jobs behind it. **Try again** retries the same inputs. **Run now** asks before skipping the failed job and continuing with the next one. Cancelling the failed job also releases its followers. An active editor change must finish safely. A running local engine call cannot stop midway, so cancellation discards its output and waits for it to finish before starting another call. The queue is held in this window only because it uses open file permissions. Reloading or closing the window clears it.

File permissions last for the current window. Restarting restores workspace layout, not unsaved models. Use **Home** to reopen a recent file. The layout store contains workspace identities and layout details, never project meshes, G-code or file access grants.

## Arrange workspaces

The rail still opens the main destinations. Each workspace starts open once, including new destinations introduced in an update. A closed workspace stays closed on restart. Closing a workspace keeps its controls in memory for the current window.

1. Select **New tab** or press **Ctrl+T** to browse destinations and commands. Type to filter or use the adjacent regex control for ECMAScript patterns. Press **Escape** to return without changing the project.
2. Drag a tab beside a pane to split it, or right-click it and choose **Move to new group**. Use **Float tab** to detach it within the window. Drag a floating tab back to the target strip to dock it.
3. Right-click a workspace to pin, lock, move, choose a tab edge or create a named group. Right-click a group label to rename it, choose a colour or collapse it. **Alt+Shift+P** pins the focused tab and **Alt+Shift+L** locks it.
4. Use **Ctrl+Shift+A** to search across open workspaces and projects. The tab menu also searches the current pane and named groups. **Open every tab** restores missing destinations. **Reset layout** rebuilds the default arrangement.

The pinned MIT dockview core includes styles and the material layer locally. Its source revision, tool versions, file hashes and licence ship under `ui/vendor/dockview/`. Layout storage is local to the current browser profile. If storage is unavailable, the live arrangement still works but may be lost when the window closes.

## Verification

The tests in `app/tests/dockview.test.cjs` and `app/tests/workspace-tabs.test.cjs` check the offline package, upgrade rules, duplicate identity, draft restoration, discard cancellation and asynchronous ownership. The controller tests use an in-memory adapter. They do not establish visual or native installation results. Full multi-engine RegexBuddy parity and per-tab typography editing remain unfinished.

The Windows build at `b23867a` passed a separate resize check with two projects. Switching from bilingual at 980 px to English at 360 px, then back to 1440 px, kept all 21 workspace titles and accessible names in English. A closed Notes tab stayed closed until reopened. Preview kept focus and the other project kept its four plates.
