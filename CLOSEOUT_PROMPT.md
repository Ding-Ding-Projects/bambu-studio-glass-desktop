# Closeout prompt

## Current handoff, 2026-12-13

```text
Resume Ding-Ding-Projects/bambu-studio-glass-desktop on main after reading
https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/issues/2#issuecomment-7667542521
and https://github.com/Ding-Ding-Projects/BambuStudio/issues/66.
The normal product is Ding-Ding-Projects/BambuStudio. It is a distinct native
application. Apply each relevant change there and check it separately from Glass.
Native main 22799485e contains a build correction and handoff only. Do not delete
gap/b26-quick (ee23e39f3) or gap/b26-vault (1d70e145e). Neither is integrated.

Resume the Glass Send and preview export changes based on ec7730f9. Check
destination replacement before and during Send, offline Quick add, draft and Ink
retention, unavailable secure storage, ambiguous transfer outcomes and the
independent door monitor. Bind Save As and browser downloads to project, plate,
revision and preview. Exercise cancelling export separately from slicing.
Use only synthetic devices. Check the authenticated read, export and ticket
steps in hosted/README.md. No new tests or screenshots accompanied these edits.
Check the current release, deployment and installed state independently.

Earlier evidence applies to Glass efbbe7b only. Local build and
two C++ tests, 49 hosted tests and 65 companion tests passed. The 43 focused
device checks overlap those suites. Repeat the interrupted full app test suite.
The last verified installed version was 0.1.262. The last verified LAN revision
was 3e18d4d with preserved persistent storage and certificate, first registration
open to trusted LAN clients until the owner exists, and password confirmation.
Do not create an owner on the real instance or replace its volume.

Check the actual release, image digest and running revision before deploying.
Validate the new export and secure-input behavior on the built desktop and in
two isolated hosted browser profiles across container replacement. Verify
saved-ID reconnection with a synthetic peer, and keep codes off client storage.
Bind both bootable images, OVA, delivery checks and install proof to the final
accepted source. Earlier ARM and x86 boot tests do not prove the final media.
Keep all user-consent, network, physical printer and media-write boundaries.
Read the earlier evidence below as history, not a delivery claim.
```

```text
Continue Bambu Studio Glass in Ding-Ding-Projects/bambu-studio-glass-desktop on main.
Fetch before editing, preserve other work, and check the current main SHA. Read the
latest updates in issue 2 and discussion 3 first. They contain results after this
source snapshot, including the exact release number, component hashes and boot jobs.
Do not publish a second release for a revision that already has one.

The approved work covers H2C, Quick add in Send, per-file Bambu plugin verification,
the green printer icon, top workspace and project tabs, simultaneous plates with
side actions and rename, Discover with both Home rows, Super Express, the Docker
workspace, Linux appliance and the portable deployment companion. The optional
word-replacement file is working as expected. Keep the stock LAN guide wording.

The earlier port handoff described work in nine stages. See docs/move-map.md and
docs/app-features.md for the current breakdown. There are 38 built entries, 39
partial, 40 unbuilt, 14 website entries and eight inapplicable items. Do not call
the broader inventory complete. Keep the existing guides and original captures.

Evidence through 4bea6d3:
- The r8 full engine passed 16 cases on Windows and Linux. The A1 0.4 mm profile
  has Super Express. H2C has Express and retains coupled initialization. Do not
  remove thermal waits, homing, Ink loading, flushing or equipment protections.
- The Windows package at 63a246e passed 589 app tests and two C++ tests. The same
  downloaded H2C slice now displays 100 layers. The browser handoff can queue a
  download for the exact project revision. The hosted suite passed 35 cases.
- The live guide and its mirror served eight checked screenshots. 396 layout cases
  passed. The local website suite passed 286 tests and skipped four conditional
  checks. See docs/capture-inventory.json for actual source and image hashes.
- Release 257 was downloaded, validated and installed through the updater on an
  existing installation. The standalone Build Assistant from 254 built both outputs
  without a checkout. A later release must be checked against the accepted channel.
- A restricted first owner was verified from two machines on a test instance. The
  wizard retained the volume and certificate during restart. The test container was
  removed and its volume retained. Never remove the primary workspace.
- Candidate x86-64 boot passed in job 150884289399. Run 49065396944 verified ARM64
  boot, the console TLS fingerprint, both services, anonymous rejection and signed-in
  owner access. Physical hardware and final release media need independent proof.

Check subsequent release work against issue 2. Use one identical source SHA for both
image architectures and the normal release. Verify the manifest, all parts, both disk
images and the OVA. Open the appliance only on a private network. Exercise the actual
LAN endpoint, then record the release readback and current installation separately.
Keep untested hardware, account sign-in, Tailscale enrollment, VM imports and paid
cloud deployment open. Do not accept terms, send a real print, flash media, create
billable resources or make any service public without separate owner authorization.
No private host details or authentication data belong in source or public records.

Use build.bat /s --with-tests and build-installer.bat /s --no-publish for local
rehearsals. Regenerate the wiki from the articles with node site/wiki.mjs and
run node site/wiki.mjs --check, node site/feature-docs.mjs --check and
node site/readme-tabs.mjs --check before publishing. The GitHub wiki itself was
unavailable. Keep the complete prepared copy in docs/wiki. Preserve unrelated
branches and data. Check the historical notes and outstanding limitations in HANDOFF.md.
```
