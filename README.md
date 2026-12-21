# Bambu Studio Glass Desktop

<!-- tabs: written by node site/readme-tabs.mjs -->
**Overview** · [From model to print](#from-model-to-print) · [Build it](#build-it) · [Host Glass](#host-glass) · [Releases](#releases) · [Website](#website) · [Status](#status) · [License](#license) · [Dim Sum condition](#dim-sum-condition) · [Feature conditions](#feature-conditions)
<!-- /tabs -->

[Browse the eight-screen gallery](https://ding-ding-projects.github.io/bambu-studio-glass-desktop-screenshots/) · [Glass delivery and remaining checks](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/issues/2) · [Native BambuStudio work](https://github.com/Ding-Ding-Projects/BambuStudio/issues/66)

Open a 3MF project, lay out its plates and inspect the slice before sending it to a printer. Glass shares its workspace between Windows and an authenticated browser service. The desktop uses Bambu Studio's slicing engine and profiles.

![Four H2C plates with names, pencils and side controls under two open projects](docs/screenshots/prepare-h2c-overview.png)

**Start in Prepare.** The upper tab strip holds projects. The lower strip switches workspaces. The pencil above each plate renames it. Its right edge holds Delete, Auto orient, Arrange, Lock, Customize and Group Ink. Use **Home** to fit every plate and **End** to focus the active one.

| Compact desktop | Phone width |
| --- | --- |
| ![A compact bilingual workspace with a pencil and six commands for the active plate](docs/screenshots/prepare-compact-tools.png) | ![Four plates and the Plate actions menu at phone width](docs/screenshots/prepare-phone-tools.png) |

## From model to print

1. Open a local STL, OBJ or 3MF. To browse online, open [Discover](docs/interface/discover.md) and review the network choices. Home shows Online Models and MakerLab below recent files when enabled. Review a downloaded file before importing it.
2. Choose a [printer and nozzle](docs/printers/h2c-and-quick-add.md). An H2C uses a 330 × 320 mm plate. Manual Ink assignments must fit the selected nozzle's travel.
3. Select [print preparation](docs/slicing/plate-settings.md). Normal is the default. Express and Super Express appear according to the installed profile. The reviewed A1 0.4 mm profile supports Super Express. H2C supports Express. Change the mode before slicing.
4. In Preview, choose **Print plate**. Use **Quick add printer** beside the selector to save and select a LAN printer. Check the job and Ink choices. Only **Send** starts a transfer. If the destination changes, [choose it again without losing the draft](docs/printers/h2c-and-quick-add.md#if-the-destination-changes).

**Keep a copy.** On desktop, queue an export during slicing and choose **Save As** when the preview is ready. Cancel the export alone to leave slicing running. In the browser, [download the reviewed G-code](hosted/README.md) and check the browser's downloads. Switching projects retires pending requests. The latest destination and export changes still need verification in the built applications.

| Review the online options | Inspect the sliced layers |
| --- | --- |
| ![Discover with local STL, OBJ and 3MF import and the optional network review](docs/screenshots/discover-offline.png) | ![Layer 100 of the calibration cube with line types, print time and Ink use](docs/screenshots/preview-native-cube.png) |

| Check the preparation summary | Add a printer inside the job |
| --- | --- |
| ![Send print job with Quick add printer and the Super Express preparation summary](docs/screenshots/send-super-express.png) | ![The empty Quick add printer form inside Send print job](docs/screenshots/send-quick-add.png) |

These screenshots show the packaged Windows build at [`b23867a`](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/commit/b23867a4a3293d7d3683a0a4825e2ead436f9c1f) with sample models. See the [capture inventory](docs/capture-inventory.json) for dimensions, checksums and source details. [Earlier screenshots and the recorded tour](docs/visual-archive.md) retain their original context.

## Build it

Run the following in the project folder on Windows.

```bat
.\build.bat --run
```

The build checks the pinned downloads, stages the C++ engines and starts Glass. To build an installer locally without publishing, run `.\build-installer.bat /s --no-publish`. See [build options](docs/building/README.md) and the [portable build assistant](tools/build-assistant/README.md).

## Host Glass

From a published revision with Docker and Compose, run the following on the Windows host.

```bat
.\host.bat --detached
```

Check the printed HTTPS address and certificate on the intended private network. Register the first owner from a trusted device. Use `.\host.bat --logs` for the interactive log view. Press **Q** to leave the view while keeping the service running. [Hosting instructions](hosted/README.md) cover SSH targets, setup restrictions, persistent data, permitted devices and certificate verification.

The [appliance guide](docs/building/appliance.md) covers x86-64 and Raspberry Pi media, boot checks and the separate Tailscale sign-in service. Use only files listed in the matching release manifest. Cloud deployment and removable-media writing require separate confirmation.

To move from the browser to desktop, choose **Device → More → Bambu account → Continue on desktop**, or search for **Continue on desktop** in the command palette. Download a 3MF to keep editing the layout. Download G-code to inspect a finished slice, or queue its download while the engine runs. Open the file in Glass on Windows. The host keeps the original project and the account session.

![H2C G-code from hosted Glass open in desktop Preview at layer 100 of 100](docs/screenshots/preview-h2c-100.png)

## Releases

[Windows releases](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/releases) include the installer, update feed, full package, portable desktop, build and deployment assistants, phone PDF and checksums. The builds are unsigned, so Windows may warn about an unknown publisher. Match the source revision and SHA-256 before installation.

## Website

[Read the guide](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/) · [Cloudflare Pages mirror](https://bambu-studio-glass-desktop.pages.dev/) · [Browse screenshots](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/screens.html) · [Open the documentation](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/docs.html)

## Status

See the [roadmap](ROADMAP.md), [porting map](docs/move-map.md), [desktop inventory](docs/app-features.md) and [handoff](HANDOFF.md) for remaining work. Slicing, simulated transfers and browser tests do not establish physical printer behavior. Bambu account sign-in and hardware tests require the owner.

## License

GNU Affero General Public License, version 3. See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md). Glass downloads the optional network plug-in from Bambu Lab after consent. Bambu Lab licenses that component separately.

## Dim Sum condition

The dim sum code (the dim sum surprise, its switch and the dim sum release code
names) can never be turned off and may not be modified, removed or bypassed
without written permission. See `ADDITIONAL-TERMS.md`.

## Feature conditions

Each feature the software ships is protected by its own condition in `ADDITIONAL-TERMS.md`. No one may modify,
remove, disable or bypass a protected feature without written permission.
