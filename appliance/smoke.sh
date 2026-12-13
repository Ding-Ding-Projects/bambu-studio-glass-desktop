#!/usr/bin/env bash
set -euo pipefail

if (($# != 2)) || [[ $1 != x86_64 && $1 != arm64 || ! -f ${2:-} ]]; then
    echo 'Usage: appliance/smoke.sh x86_64|arm64 path/to/appliance.img.gz' >&2
    exit 2
fi
arch=$1
image=$(realpath -- "$2")
app_port=${BSG_SMOKE_APP_PORT:-18443}
login_port=${BSG_SMOKE_LOGIN_PORT:-18444}
for port in "$app_port" "$login_port"; do
    if [[ ! $port =~ ^[1-9][0-9]{3,4}$ ]] || ((port > 65535)); then
        echo 'Smoke-test port must be an unprivileged TCP port.' >&2
        exit 2
    fi
done
if [[ $app_port == "$login_port" ]]; then echo 'Smoke-test ports must differ.' >&2; exit 2; fi
attempts=240
board=${BSG_SMOKE_ARM_BOARD:-virt}
if [[ $arch == arm64 ]]; then
    case "$board" in
        virt) required=(virtio-blk-device virtio-net-device) ;;
        raspi4b) required=(usb-net) ;;
        *) echo 'Use virt or raspi4b for BSG_SMOKE_ARM_BOARD.' >&2; exit 2 ;;
    esac
    qemu-system-aarch64 -machine help | grep -E "^${board}[[:space:]]" >/dev/null ||
        { echo "QEMU ARM machine unavailable: $board" >&2; exit 1; }
    adapters=$(qemu-system-aarch64 -device help)
    for adapter in "${required[@]}"; do
        grep -F "\"$adapter\"" <<<"$adapters" >/dev/null ||
            { echo "QEMU device unavailable: $adapter" >&2; exit 1; }
    done
fi

scratch=$(mktemp -d)
umask 077
pid=
cleanup() {
    status=$?
    if [[ -n $pid ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
    if ((status != 0)); then
        for log in "$scratch"/serial*.log; do
            [[ -s $log ]] || continue
            grep -aE 'BSG_APPLIANCE_(ERROR|STEP)|glass-appliance.service|docker.service|Kernel panic|VFS:|failed to mount|systemd-networkd|usb[0-9]:|eth[0-9]:|stall|blocked for more than|Call trace:|pc :|lr :|watchdog|timed out|Failed to start' "$log" |
                tail -n 80 | tr -cd '\11\12\15\40-\176' >&2 || true
            tail -n 16 "$log" | tr -cd '\11\12\15\40-\176' >&2
        done
    fi
    rm -rf -- "$scratch"
}
trap cleanup EXIT
gzip -dc -- "$image" | dd of="$scratch/disk.raw" bs=1M conv=sparse status=none
common=(-display none -no-reboot -serial "file:$scratch/serial.log"
    -netdev "user,id=lan,restrict=on,hostfwd=tcp:127.0.0.1:$app_port-:8080,hostfwd=tcp:127.0.0.1:$login_port-:8099")
if [[ $arch == x86_64 ]]; then
    ovmf=${BSG_OVMF_CODE:-/usr/share/OVMF/OVMF_CODE_4M.fd}
    vars=${BSG_OVMF_VARS:-/usr/share/OVMF/OVMF_VARS_4M.fd}
    if [[ ! -r $ovmf || ! -r $vars ]]; then
        echo 'x86_64 smoke requires readable OVMF code and variable-store files.' >&2
        exit 1
    fi
    cp -- "$vars" "$scratch/efi-vars.fd"
    accel=(-accel tcg,thread=multi)
    if [[ -r /dev/kvm && -w /dev/kvm ]]; then accel=(-accel kvm -cpu host); fi
    qemu-system-x86_64 -machine q35 "${accel[@]}" -m 4096 -smp 2 "${common[@]}" \
        -drive "if=pflash,format=raw,readonly=on,file=$ovmf" \
        -drive "if=pflash,format=raw,file=$scratch/efi-vars.fd" \
        -drive "if=virtio,format=raw,file=$scratch/disk.raw" -device virtio-net-pci,netdev=lan &
else
    # Both machines load the unmodified Pi kernel and initramfs from the
    # release disk. Neither exercises VideoCore firmware or physical media.
    export LIBGUESTFS_BACKEND=direct
    guestfish --ro --format=raw -a "$scratch/disk.raw" -m /dev/sda1 \
        download /vmlinuz "$scratch/vmlinuz" : \
        download /initrd.img "$scratch/initrd.img" : \
        download /bcm2711-rpi-4-b.dtb "$scratch/board.dtb" : \
        download /cmdline.txt "$scratch/cmdline"
    if gzip -t "$scratch/vmlinuz" 2>/dev/null; then
        gzip -dc -- "$scratch/vmlinuz" > "$scratch/Image"
    else
        cp -- "$scratch/vmlinuz" "$scratch/Image"
    fi
    boot_args=$(< "$scratch/cmdline")
    attempts=480
    echo "ARM64 boot machine: $board, kernel and root filesystem from the Raspberry Pi disk"
    arm=(-kernel "$scratch/Image" -initrd "$scratch/initrd.img")
    if [[ $board == virt ]]; then
        # The Ubuntu Pi initramfs also includes virtio-mmio, virtio_blk and
        # virtio_net. Use them instead of relying on emulated SD and USB timing.
        arm+=(-machine virt,gic-version=3 -cpu cortex-a72 -accel tcg,thread=multi -smp 2 -m 3072
            -drive "if=none,format=raw,file=$scratch/disk.raw,id=os"
            -device virtio-blk-device,drive=os -device virtio-net-device,netdev=lan
            -append "root=LABEL=writable rootfstype=ext4 rootwait rw console=ttyAMA0,115200")
    else
        arm+=(-machine raspi4b -accel tcg,thread=single -m 2048 -smp 4 -serial "file:$scratch/serial-aux.log"
            -drive "if=sd,format=raw,file=$scratch/disk.raw" -dtb "$scratch/board.dtb"
            -append "$boot_args maxcpus=1 earlycon=pl011,mmio32,0xfe201000 console=ttyS0,115200 console=ttyAMA0,115200"
            -device usb-net,netdev=lan)
    fi
    qemu-system-aarch64 "${common[@]}" "${arm[@]}" &
fi
pid=$!
last_step=
for ((attempt=0; attempt<attempts; attempt++)); do
    kill -0 "$pid" 2>/dev/null || { echo 'QEMU stopped before appliance readiness.' >&2; exit 1; }
    for log in "$scratch"/serial*.log; do
        [[ -s $log ]] || continue
        current=$(grep -aoE 'BSG_APPLIANCE_STEP [a-z-]+' "$log" | tail -1 || true)
        if [[ -n $current && $current != "$last_step" ]]; then
            printf '%s after %ss\n' "$current" "$((attempt * 5))"
            last_step=$current
        fi
        if grep -aEq 'TLS certificate SHA-256: [0-9A-F:]{95}' "$log"; then break 2; fi
        if grep -aq 'BSG_APPLIANCE_ERROR\|Kernel panic' "$log"; then echo 'Guest startup reported a failure.' >&2; exit 1; fi
    done
    sleep 5
done
if ((attempt == attempts)); then echo 'Appliance readiness timed out.' >&2; exit 1; fi

guest=$(sed -n 's/.*Application: https:\/\/\([0-9.]*\):8080\/.*/\1/p' "$log" | tail -1)
fingerprint=$(sed -n 's/.*TLS certificate SHA-256: \([0-9A-F:]*\).*/\1/p' "$log" | tail -1)
[[ $guest =~ ^[0-9]+(\.[0-9]+){3}$ && $fingerprint =~ ^[0-9A-F]{2}(:[0-9A-F]{2}){31}$ ]]
for port in "$app_port" "$login_port"; do
    timeout 10 openssl s_client -connect "127.0.0.1:$port" -showcerts </dev/null 2>/dev/null |
        openssl x509 -out "$scratch/cert-$port.pem"
    served=$(openssl x509 -in "$scratch/cert-$port.pem" -noout -fingerprint -sha256 | cut -d= -f2)
    test "$served" = "$fingerprint"
done
request() {
    local port=$1; shift
    curl --no-progress-meter --noproxy '*' --max-time 35 --cacert "$scratch/cert-$port.pem" \
        --connect-to "$guest:$port:127.0.0.1:$port" "$@"
}
request "$app_port" --fail "https://$guest:$app_port/healthz" | grep -Eq '"status"[[:space:]]*:[[:space:]]*"ok"'
request "$login_port" --fail "https://$guest:$login_port/health" | grep -Fxq ok
status=$(request "$login_port" --output /dev/null --write-out '%{http_code}' "https://$guest:$login_port/")
[[ $status == 401 || $status == 403 ]]
printf '{"username":"smoke-owner","password":"%s"}' "$(openssl rand -hex 24)" |
    request "$app_port" --fail --cookie-jar "$scratch/session.cookies" --output /dev/null \
        --header "Origin: https://$guest:$app_port" --header 'Content-Type: application/json' \
        --data-binary @- "https://$guest:$app_port/api/register"
request "$login_port" --fail --cookie "$scratch/session.cookies" "https://$guest:$login_port/api/state" |
    grep -Eq '"stage"[[:space:]]*:[[:space:]]*"ready"'
printf 'QEMU %s guest served both HTTPS health endpoints, matched the console certificate, and verified owner sign-in access.\n' "$arch"
