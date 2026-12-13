<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Build and verify the Linux appliance

The appliance uses Ubuntu 24.04 LTS and starts Bambu Studio Glass from a bundled Docker image. The app and its certificate survive a restart in a named volume. A separate Tailscale daemon and browser sign-in service share a socket and persist only Tailscale's own device state in its named volume.

## Build the images

Use a Linux build host with Bash, Python 3.11 or later, libguestfs tools, QEMU utilities, curl, GnuPG and xz. Docker Engine 28 or later with Buildx is needed for platform-qualified image archives. The builder must be able to run containers for the target architecture. An x86 builder needs ARM64 binfmt emulation to assemble the ARM64 variant. Use an isolated builder and run one architecture per 14 GB hosted runner. The build stages sparse disks and deletes the downloaded media and container archive as soon as assembly allows. The exact peak also depends on the app image size and cached Docker layers. Libguestfs needs a readable host kernel or an already configured supermin appliance. The build never mounts or writes a physical disk.

```sh
image=ghcr.io/ding-ding-projects/bambu-studio-glass-desktop:sha-REPLACE_WITH_40_HEX_SOURCE_REVISION
bash appliance/build.sh --arch x86_64 --output dist/appliances --image "$image"
bash appliance/build.sh --arch arm64 --output dist/appliances --image "$image"
(cd dist/appliances && sha256sum --check SHA256SUMS.txt)
```

A registry digest is also accepted. The app image must contain the matching architecture and support the hosted TLS and owner session routes. The build accepts a locally loaded matching revision before attempting a registry pull. Both runs verify Ubuntu's signed checksum against the pinned SHA-256 before opening the media. The output manifest covers both compressed raw images and the x86 OVA when present in the selected output folder. Ubuntu package security updates may change the package archive across builds. The build reads the exact package inventory from the resized guest. A native Ubuntu resolver validates signed indexes and downloads matching packages. Assembly verifies those package checksums again inside a guest with no network. First boot loads all three service images from the appliance. It does not need package or registry access.

## Boot the appliance

- **VirtualBox or VMware:** import `BambuStudio-Glass-Appliance-x86_64.ova`, select UEFI firmware and attach the virtual NIC to the intended private network. VirtualBox may require choosing EFI after import. Select a private bridged adapter for direct LAN access.
- **x86_64 computer:** verify and extract `BambuStudio-Glass-Appliance-x86_64.img.gz`. Use the deployment wizard to select and confirm the removable device. The image requires UEFI. The uncompressed disk consumes 12 GiB.
- **Raspberry Pi 4 or 5:** verify and extract `BambuStudio-Glass-Appliance-arm64.img.gz`. The image is based on Ubuntu's Raspberry Pi media and requires a card or removable device with at least 16 GiB of actual capacity. Connect wired Ethernet with DHCP and attach a display for the first-boot status.

The console displays application and private-network sign-in URLs once the corresponding HTTPS health requests succeed. It also displays the certificate SHA-256. Compare the browser's certificate fingerprint with the console before opening the first-owner setup. Visit the application on port 8080 and register from the intended private network. After signing in as the owner in the same browser, open port 8099 to start Tailscale's own sign-in flow. The first account on an uninitialized appliance becomes owner, so boot it on a trusted private network.

When the DHCP address changes, the appliance restarts the HTTPS endpoint and reports the certificate for the new address. The application data volume and owner account carry over. An operator-supplied certificate pair at `/var/lib/glass-appliance/custom-tls/{cert,key}.pem` takes precedence and is preserved. Its certificate must be current, cover both localhost and the current IPv4 address, and allow the application service to read the mounted files.

Tailscale's sign-in page requires the app owner's session. Successful sign-in can add a second HTTPS listener restricted to the joined tailnet's IPv4 address. The app accepts first-owner registration only on the original private LAN. The sign-in page lists each app link after the appliance has checked its exact TLS certificate, hostname and health response. An external tailnet client is still needed to independently prove end-to-end reachability. Compare the separate tailnet certificate fingerprint with the console before opening that address. No default passwords, public listeners, SSH service, Tailscale auth keys or public port forwarding are configured.

An appliance owner can add specific allowed private printer or monitor targets from the hosted workspace. The guest never grants the application blanket access to arbitrary private addresses.

## Verify in QEMU

```sh
bash appliance/smoke.sh x86_64 dist/appliances/BambuStudio-Glass-Appliance-x86_64.img.gz
bash appliance/smoke.sh arm64 dist/appliances/BambuStudio-Glass-Appliance-arm64.img.gz
```

The x86 check needs QEMU and OVMF. Set `BSG_OVMF_CODE` and `BSG_OVMF_VARS` if the firmware files are installed elsewhere. The ARM check needs guestfish and QEMU with the `virt` machine, virtio block and network devices. It directly boots the disk's Linux kernel and initramfs, so it does not test physical Pi firmware. The test uses a disposable sparse disk copy, isolated QEMU user networking and loopback-only forwarded ports. It requires both HTTPS health endpoints, certificate fingerprint agreement with the guest console, anonymous access rejection on the sign-in page, and successful access from a freshly registered owner session. Its verdict cannot establish the physical LAN route, VirtualBox or VMware import, Raspberry Pi firmware boot, or a complete interactive tailnet sign-in.

See the supported board models in the [QEMU Raspberry Pi documentation](https://www.qemu.org/docs/master/system/arm/raspi.html) and Ubuntu's [Raspberry Pi firmware and media instructions](https://ubuntu.com/hardware/docs/boards/how-to/ubuntu_supported/raspberry-pi/).

Run the local TLS fixtures with `python3 -m unittest discover -s appliance/tests -v`. They verify that a link requires a joined connection and a successful probe, and that an incorrect certificate, identity or certificate pin is rejected.

Native ARM assembly and emulated first boot have separate time limits. The assembly job saves the candidate disk in a short-lived workflow artifact. The boot job verifies each part and the complete SHA-256 with `appliance/join-arm.sh` before it starts QEMU on an x86-64 runner. The release job compares the digest to the one from the successful boot. A candidate alone is not a published disk.

The ARM boot check runs the original Pi kernel, initramfs and filesystem on QEMU’s virtual ARM board with two emulated cores. Only the emulator uses virtual storage, Ethernet and its own kernel command line. The disk keeps its production firmware, drivers and boot configuration. To investigate Pi-specific behavior separately, set `BSG_SMOKE_ARM_BOARD=raspi4b` with QEMU 9 or later. That board model stalled during Linux startup in two runs. Reaching Linux alone does not pass the service checks. A successful emulated boot still needs a separate physical card and firmware test. A release contains appliance media only if the matching workflow verifies both targets. Check `APPLIANCE-SHA256SUMS.txt` before using a raw image or OVA. For split files, verify every numbered part, concatenate them in ascending order and verify the complete file. The deployment assistant checks both levels automatically.
