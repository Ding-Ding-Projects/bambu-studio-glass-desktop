<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Visual installer builder

Tools and hand-off · **Partly here**. Part of it works on this website.

## What it is

A studio for designing Windows installers without writing scripts.

## On this website

The Installer tab on the Tools page plans a Windows installer: the app's name, version, publisher, install folder and app id, who it installs for, the files it puts on the PC, the seven pages of setup with a live preview and your own words, shortcuts, PATH and Start after setup. It checks the plan, then writes the script for Inno Setup 6.3, NSIS 3.10 or WiX Toolset 5, which you build on a Windows PC. The website writes scripts only: it cannot build the installer, and the scripts were not compiled here. Building on a PC, a portable zip and a 7-Zip self-extractor need the files themselves, so they are on the desktop app's Installer studio page; MSIX is not offered yet.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/tools.html#installer)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Installer studio page reads the payload folder as a searchable tree, edits the seven setup pages with a live preview, and writes Inno Setup, NSIS and WiX scripts from the same plan as the website. It builds on this PC with the tools it finds (checked against their pins), writes a GitHub Actions workflow, or builds inside a test machine, and makes a portable zip and 7-Zip self-extractor; signing uses SignTool with a certificate thumbprint. Only tried with stand-in tools and a stand-in VirtualBox: no real installer has been built yet, and MSIX is not offered.

## Settings

Open Tools, choose Installer and press Start from this app, or add your own files or a folder. Pick a format, press Write the script, then save it next to a folder of the files.

## When it goes wrong

If Write the script stays off, the list above it says what to fix, and pressing a line takes you to that field. If the tool on your PC refuses the script, check that its version matches the one named on the format, and that the files sit in the folder the script names.

## Privacy

Files you add are listed by name and size only: the website never opens or reads them, and nothing is sent anywhere. A licence file you choose is read in this browser to fill the licence text. Saved projects are files on your own device.

## How it was checked

Tests write all three scripts from one plan and read back the app id, every file, the shortcuts, the uninstall steps and the hidden pages, check the warnings and the bad names it refuses, and check the tab reads only names and sizes and sends nothing. Checked on desktop, phone and light theme.

## Related

- [Virtual disk manager](virtual-disk-manager.md): Creates, attaches, resizes and converts Windows virtual disk files.
- [Throwaway test machines](test-vm-manager.md): Creates and manages disposable Windows test machines in one click.
- [File converter](file-converter.md): A converter that works on your device, tells the file type by looking inside the file, and names what each conversion needs.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/installer-builder.html) · [Every feature](README.md)
