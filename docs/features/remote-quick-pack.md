<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Packing on a hosted machine

Tools and hand-off · **Partly here**. Part of it works on this website.

## What it is

Packing a folder can run on a hosted build machine, with the files encrypted on your PC first.

## On this website

The Virtual disk examples page has an On a hosted machine tab. It runs the hosted Quick pack pipeline in eight stages on your files or sample files: they are encrypted in the tab with a password made for the job (AES-256-GCM in chunks, key from PBKDF2), cut into parts with a SHA-256 recorded for each, packed into a VHDX by the stand-in for the hosted machine, encrypted and split again, checked part by part, rejoined, decrypted and checked file by file, and offered as a download. A switch changes one byte of part 2 on its way back to show that nothing is decrypted when a part fails its check. The public run log holds no file names.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/vdisk.html#hosted)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. The Virtual disks page has Use a hosted runner beside Quick pack. After a GitHub CLI sign-in with the workflow and delete repository permissions, the app encrypts the files on this PC with a password made for the job (AES-256-GCM in 1 MiB chunks, PBKDF2 key), cuts the stream into parts of at most 1.5 GB with a SHA-256 for each, makes a temporary public repository, keeps the password only as its Actions secret, puts the parts on a draft release and runs one job on a hosted Windows runner. The runner decrypts, packs a VHDX, checks every file and encrypts it again; the app checks each returned part against its record, decrypts beside the source, checks every file and then deletes the repository and reads it back to confirm it is gone. The public run log holds counts and sizes only. The stream format is the same as the website's. Not done yet: it has not been run against the real GitHub or on a real hosted runner. The tests and screenshots use a stand-in GitHub CLI that runs the runner's steps on this machine, so the Windows parts of the runner (and the volume label it would give the disk) are untried. The website runs the same pipeline on the On a hosted machine tab of the Virtual disk examples page.

## Settings

Open Tools, then Virtual disk examples, then the On a hosted machine tab.

## When it goes wrong

A static website cannot sign in to GitHub, make a temporary repository or start a hosted Windows machine, so the hosted machine is played in this tab and nothing is uploaded. The encryption, splitting, part checks, decryption and file checks are the real ones. Jobs here stop at 100 MB and the parts are cut in three to show them; the app uses parts of up to 1.5 GB.

## Privacy

Files and the job password stay in this tab and are gone when it closes. Nothing is uploaded or kept.

## How it was checked

A scripted run packed the sample files through all eight stages and downloaded the disk, then ran again with a tampered part and saw it stop at the download check; tests decrypt the stream back exactly and refuse a wrong password, a changed byte, a cut stream and changed, missing or reordered parts; captures at desktop and 320 pixels.

## Related

- [Virtual disk manager](virtual-disk-manager.md): Creates, attaches, resizes and converts Windows virtual disk files.
- [Publishing to GitHub from the app](forge-publishing.md): The app can publish a repository under an account you choose, with tokens kept in the credential store of the system.
- [Two-key confirmation](super-confirmation.md): Anything destructive needs two separate keys and names exactly what will be lost.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/remote-quick-pack.html) · [Every feature](README.md)
