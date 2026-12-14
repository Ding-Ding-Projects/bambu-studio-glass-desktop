<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->

# Throwaway test machines

Tools and hand-off · **Partly here**. Part of it works on this website.

## What it is

Creates and manages disposable Windows test machines in one click.

## On this website

Tools has a Test machine examples page. Seven sample machines sit in colour-coded groups (Release checks, Domain lab, Linux targets) with search, a group picker, pins, Start, Shut down, Revert to clean and a two-key Delete. New throwaway machine checks the name and sizes for the guest, then writes the real script that makes it: a VBoxManage PowerShell script for VirtualBox, or a .vmx file and its script for VMware Workstation, which checks the ISO's SHA-256 with you, asks for the password, waits for the guest tools and takes the snapshot clean. Domain controller setup checks the domain name and writes promote-dc.ps1 and dc-health.ps1.

[See it on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/testvm.html)

## In the desktop app

From the app's record, docs/app-features.md: Partly built in the app. Test machines page: lists the machines VirtualBox and VMware know on this PC in colour-coded groups (Release checks, Domain lab, Linux targets) with search, a group picker and pins; machines made elsewhere are listed and left alone. For machines it made it starts, opens a window, shuts down (a throwaway one goes back to its clean snapshot), reverts to clean, copies the kept password and deletes after the two-key confirmation. New throwaway machine is one click: Ubuntu and Debian images and the VirtualBox installer are downloaded from their publishers and checked against the publisher's SHA-256 list; a Windows ISO is found in Downloads and compared with the SHA-256 you paste from Microsoft's page; a strong password for tester is made and sealed with the system key store; VirtualBox installs the guest unattended, and VMware Workstation does the same for Windows guests through vmrun and an answer-file floppy; then it waits for the network and guest tools and takes the snapshot clean. The made card shows why, type, host and IP. Steps only you can take come last on the page: downloading Windows media, installing VirtualBox or VMware and accepting Microsoft's licence terms. Domain controller setup is one run: it makes lab-dc01 if it is missing, installs the AD DS role, promotes it with a restore password made and sealed here, points DNS at itself after the restart and runs the health checks; Save scripts still writes promote-dc.ps1 and dc-health.ps1. Not done yet: it has not been run on a real VirtualBox, VMware Workstation or Windows Server, or against the real publishers' download sites; the tests and screenshots use stand-ins for VBoxManage, vmrun and the publishers. Linux guests on VMware are written as files.

## Settings

Open Tools, then Test machine examples.

## When it goes wrong

A browser cannot start, stop or snapshot a virtual machine, so the list holds sample machines and its buttons change only the page. The scripts are written here for you to run on your own PC; they were checked by tests that read them, not by running them on VirtualBox, VMware or Windows Server, which this website's tools do not have.

## Privacy

Everything is made in this tab and nothing is uploaded or kept. The scripts ask for passwords when they run and never hold one.

## How it was checked

A scripted run pinned, filtered, started and deleted sample machines, refused a taken name, made a VMware machine and downloaded its two files, refused a one-part domain and downloaded both domain controller scripts; captures at desktop in dark and light, and at 320 pixels.

## Related

- [Virtual disk manager](virtual-disk-manager.md): Creates, attaches, resizes and converts Windows virtual disk files.
- [Setup wizard in the terminal](interactive-setup.md): One command starts a guided setup in the terminal.
- [Fetching what a build needs](dependency-fetcher.md): One step fetches the tools and libraries that a build needs.

[This article on the website](https://ding-ding-projects.github.io/bambu-studio-glass-desktop/features/test-vm-manager.html) · [Every feature](README.md)
