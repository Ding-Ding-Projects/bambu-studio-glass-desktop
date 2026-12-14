<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Virtual disk manager

Tools and hand-off · **Partly here**. Part of it works on this website.

## What it is

Creates, attaches, resizes and converts Windows virtual disk files.

## On this website

Tools has a Virtual disk examples page. Sample VHD, VHDX, VHD Set and ISO disks sit in a searchable list with attach, detach, compact, convert, resize and a two-key merge, each showing the diskpart lines that do it on Windows. Create a disk writes a real, empty, expandable VHDX or VHD file. Open a disk file reads the kind and size of one of yours. Quick pack turns dropped files or a folder, up to 200 MB, into a real VHDX with a FAT32 volume and checks every file by SHA-256 by reading the disk back.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/vdisk.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. Virtual disks page: lists VHD, VHDX and ISO files with their differencing chain and usage ring, creates new disks, converts VHD and VHDX by copying used blocks and comparing each one, and shows the diskpart lines for each action. Quick pack makes a VHDX from dropped files or folders (up to 256 GB, files under 4 GB, FAT32), reads it back and checks every file by SHA-256, and Express mode packs the moment files are dropped. Attach, detach, compact, resize and merge run diskpart with administrator rights on Windows only and have not been tried on Windows yet; no outside disk tool has opened the files made here.

## Settings

Open Tools, then Virtual disk examples. Quick pack is its second tab.

## When it goes wrong

A browser cannot attach, compact, resize or merge a disk on this computer, so those act on sample disks and show the diskpart lines instead. Quick pack here stops at 200 MB and writes FAT32; the app packs any size. The disk files are checked by reading them back in this page; no outside disk tool was available to check them.

## Privacy

Disk files you open are read in this tab, only their start and end. Files you pack are read in this tab. Nothing is uploaded or kept.

## How it was checked

A scripted run attached, resized and merged sample disks, created a VHDX, packed the sample files and downloaded both; tests read every written disk back byte for byte; captures at desktop, phone and 320 pixels.

## Related

- [Base64 tools](base64-tools.md): Encode and decode text and files as Base64, with the usual variants and the exact position of any error.
- [File converter](file-converter.md): A converter that works on your device, tells the file type by looking inside the file, and names what each conversion needs.
- [Two-key confirmation](super-confirmation.md): Anything destructive needs two separate keys and names exactly what will be lost.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/virtual-disk-manager.html) · [Every feature](README.md)
