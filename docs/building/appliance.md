# Build and verify the Linux appliance

The appliance uses Ubuntu 24.04 LTS and starts Bambu Studio Glass from a bundled Docker image. The app and its certificate survive a restart in a named volume. A separate Tailscale daemon and browser sign-in service share a socket and persist only Tailscale's own device state in its named volume.

## Build the images

Use a Linux build host with Bash, Python 3.11 or later, libguestfs tools, QEMU utilities, curl, GnuPG and xz. Docker Engine 28 or later with Buildx is needed for platform-qualified image archives. The selected target must run native containers on the builder. On x86 builders, building an ARM64 appliance requires ARM64 binfmt emulation. Use an isolated builder with at least 32 GB of free space. Libguestfs needs a readable host kernel or an already configured supermin appliance. The build never mounts or writes a physical disk.

```sh
image=ghcr.io/ding-ding-projects/bambu-studio-glass-desktop:sha-REPLACE_WITH_40_HEX_SOURCE_REVISION
bash appliance/build.sh --arch x86_64 --output dist/appliances --image "$image"
bash appliance/build.sh --arch arm64 --output dist/appliances --image "$image"
(cd dist/appliances && sha256sum --check SHA256SUMS.txt)
```

A registry digest is also accepted. The app image must contain the matching architecture and support the hosted TLS and owner session routes. The build accepts a locally loaded matching revision before attempting a registry pull. Both runs verify Ubuntu's signed checksum against the pinned SHA-256 before opening the media. The output manifest covers both compressed raw images and the x86 OVA when present in the selected output folder. Ubuntu package security updates may change the package archive across builds. The guest does not download packages or containers at startup.

## Boot the appliance

- **VirtualBox or VMware:** import `BambuStudio-Glass-Appliance-x86_64.ova`, select UEFI firmware and attach the virtual NIC to the intended private network. VirtualBox may require choosing EFI after import. Select a private bridged adapter for direct LAN access.
- **x86_64 computer:** verify and extract `BambuStudio-Glass-Appliance-x86_64.img.gz`. Use the deployment wizard to select and confirm the removable device. The image requires UEFI. The uncompressed disk consumes 12 GiB.
- **Raspberry Pi 4 or 5:** verify and extract `BambuStudio-Glass-Appliance-arm64.img.gz`. The image is based on Ubuntu's Raspberry Pi media and requires a card or removable device with at least 16 GiB of actual capacity. Connect wired Ethernet with DHCP and attach a display for the first-boot status.

The console displays application and private-network sign-in URLs once the corresponding HTTPS health requests succeed. It also displays the certificate SHA-256. Compare the browser's certificate fingerprint with the console before opening the first-owner setup. Visit the application on port 8080 and register from the intended private network. After signing in as the owner in the same browser, open port 8099 to start Tailscale's own sign-in flow. The first account on an uninitialized appliance becomes owner, so boot it on a trusted private network. Use a DHCP reservation because the certificate is tied to the first address.

No default passwords, public listeners, SSH service, Tailscale auth keys or port forwarding are configured. Tailscale's login page only accepts requests backed by the app owner's session. The login page's health route reports service readiness. A working tailnet connection still requires the owner to finish Tailscale's sign-in. The shared sign-in component can display the joined device address, but its built-in application probes currently use HTTP, so the HTTPS app link on the tailnet is unverified.

## Verify in QEMU

```sh
bash appliance/smoke.sh x86_64 dist/appliances/BambuStudio-Glass-Appliance-x86_64.img.gz
bash appliance/smoke.sh arm64 dist/appliances/BambuStudio-Glass-Appliance-arm64.img.gz
```

The x86 check needs QEMU and OVMF. Set `BSG_OVMF_CODE` and `BSG_OVMF_VARS` if the firmware files are installed elsewhere. The Pi check needs QEMU's `raspi4b` machine and guestfish. It directly boots the disk's Linux kernel and initramfs, so it does not test physical Pi firmware. The test uses a disposable disk copy, isolated QEMU user networking and loopback-only forwarded ports. It requires both HTTPS health endpoints, certificate fingerprint agreement with the guest console, anonymous access rejection on the sign-in page, and successful access from a freshly registered owner session. Its verdict cannot establish the physical LAN route, VirtualBox or VMware import, Raspberry Pi firmware boot, or a complete interactive tailnet sign-in.
