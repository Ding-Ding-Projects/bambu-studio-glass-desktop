#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
usage() {
    echo 'Usage: appliance/build.sh --arch x86_64|arm64 --output DIRECTORY --image OCI_REFERENCE'
}

arch= output= image=
while (($#)); do
    case "$1" in
        --help) usage; exit 0 ;;
        --arch|--output|--image)
            if (($# < 2)); then usage >&2; exit 2; fi
            case "$1" in
                --arch) arch=$2 ;;
                --output) output=$2 ;;
                --image) image=$2 ;;
            esac
            shift 2 ;;
        *) usage >&2; exit 2 ;;
    esac
done
if [[ -z $output || ! $image =~ ^[a-z0-9][a-z0-9./:_-]*(@sha256:[0-9a-f]{64}|:sha-[0-9a-f]{40})$ ]]; then
    usage >&2
    echo 'An image digest or a source-qualified sha-<40 hex> tag is required.' >&2
    exit 2
fi

case "$arch" in
    x86_64)
        platform=linux/amd64
        system_partition=/dev/sda1
        url=https://cloud-images.ubuntu.com/releases/noble/release-20261017
        media=ubuntu-24.04-server-cloudimg-amd64.img
        hash=04e8f2461a16a44e78a370284471f29616cdd9baf1893df25807b71f985b6c94
        signer=D2EB44626FDDC30B513D5BB71A5D6C4C7DB87C81 ;;
    arm64)
        platform=linux/arm64
        system_partition=/dev/sda2
        url=https://cdimage.ubuntu.com/releases/24.04/release
        media=ubuntu-24.04.5-preinstalled-server-arm64+raspi.img.xz
        hash=b23371a5c8d02f612c26e7c18cacb81c5a48f968c7c66a2645391320aa94351e
        signer=843938DF228D22F7B3742BC0D94AA3F0EFE21092 ;;
    *) usage >&2; exit 2 ;;
esac
for command in curl docker gpg gpgv guestfish gzip python3 qemu-img sha256sum virt-customize virt-resize xz; do
    command -v "$command" >/dev/null || { echo "Required build tool unavailable: $command" >&2; exit 1; }
done
(cd "$root/tailscale-login" && sha256sum --check --strict SHA256SUMS.txt)

mkdir -p -- "$output"
output=$(realpath -- "$output")
scratch=$(mktemp -d -- "$output/.assembly.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
export LIBGUESTFS_BACKEND=direct
cd -- "$scratch"
download() { curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --retry 2 --output "$2" "$1"; }
download "$url/SHA256SUMS" SHA256SUMS
download "$url/SHA256SUMS.gpg" SHA256SUMS.gpg
download "https://keyserver.ubuntu.com/pks/lookup?op=get&search=0x$signer" signer.asc
mkdir -m 700 gpg
gpg --batch --homedir "$scratch/gpg" --import signer.asc
gpg --batch --homedir "$scratch/gpg" --export "$signer" > ubuntu.gpg
test -s ubuntu.gpg
gpgv --keyring "$scratch/ubuntu.gpg" SHA256SUMS.gpg SHA256SUMS
expected=$(awk -v filename="$media" '$2 == "*" filename || $2 == filename { print $1 }' SHA256SUMS)
if [[ $expected != "$hash" ]]; then
    echo "The signed checksum for $media differs from the appliance media pin." >&2
    exit 1
fi
download "$url/$media" "$media"
printf '%s  %s\n' "$hash" "$media" | sha256sum --check --strict

ubuntu=ubuntu@sha256:168a88cc61bdd95c8f871e3903d4e0a525e340c2b28a70dadd6d1503ecc7c391
golang=golang@sha256:8bee1901f1e530bfb4a7850aa7a479d17ae3a18beb6e09064ed54cfd245b7191
tailscale=tailscale/tailscale@sha256:72c1e19e0aedca96b8533bbb0b4368564410ff20b17e53b804eb6c1f04a31be4
tag=$(basename "$scratch" | tr '[:upper:]' '[:lower:]' | sed 's/^\.//')
login="glass-appliance/tailscale-login:$tag"
app_local="glass-appliance/app:$tag"
tailscale_local="glass-appliance/tailscale:$tag"
resolver=
cleanup() {
    if [[ -n $resolver ]]; then docker rm -f "$resolver" >/dev/null 2>&1 || true; fi
    docker image rm "$login" "$app_local" "$tailscale_local" >/dev/null 2>&1 || true
    rm -rf -- "$scratch"
}
trap cleanup EXIT

if ! docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image" 2>/dev/null | grep -Fxq "$platform"; then
    docker pull --platform "$platform" "$image"
fi
docker pull --platform "$platform" "$tailscale"
docker image tag "$image" "$app_local"
docker image tag "$tailscale" "$tailscale_local"
docker buildx build --pull --platform "$platform" --load \
    --build-arg "GO_IMAGE=$golang" --build-arg "TAILSCALE_IMAGE=$tailscale" \
    --tag "$login" "$root/tailscale-login"

mkdir -p payload
docker image save --platform "$platform" "$app_local" "$tailscale_local" "$login" | gzip -1n > payload/images.tar.gz
printf 'APP_IMAGE=%s\nTAILSCALE_IMAGE=%s\nLOGIN_IMAGE=%s\n' "$app_local" "$tailscale_local" "$login" > payload/images.env
printf 'BASE_MEDIA=%s\nBASE_MEDIA_SHA256=%s\nSOURCE_IMAGE=%s\nTAILSCALE_SOURCE_IMAGE=%s\n' "$media" "$hash" "$image" "$tailscale" > payload/media.env

if [[ $arch == x86_64 ]]; then
    qemu-img convert -S 4k -f qcow2 -O raw "$media" appliance.raw
else
    xz -dc -- "$media" | dd of=appliance.raw bs=1M conv=sparse status=none
fi
rm -- "$media"

if [[ $arch == x86_64 ]]; then
    # virt-resize writes only a newly created image. Partition 1 is the Noble cloud root.
    truncate -s 12G expanded.raw
    virt-resize --format raw --output-format raw --align-first never --expand /dev/sda1 appliance.raw expanded.raw
    mv -f -- expanded.raw appliance.raw
else
    # The Pi writable root is the last partition. Keep its boot partition offsets and IDs.
    truncate -s 16G expanded.raw
    virt-resize --format raw --output-format raw --align-first never --expand /dev/sda2 appliance.raw expanded.raw
    mv -f -- expanded.raw appliance.raw
fi

# Resolve using the guest's package inventory, a native build clock and signed
# Ubuntu indexes. Neither guestfs networking nor a guest clock is needed.
guestfish --ro --format=raw -a appliance.raw -m "$system_partition" download /var/lib/dpkg/status "$scratch/guest.status"
grep -Fxq 'Status: install ok installed' guest.status
resolver=$(docker create --platform "$platform" "$ubuntu" bash -euc '
    . /etc/os-release
    test "$VERSION_CODENAME" = noble
    mkdir -p /packages/partial
    apt-get -o Acquire::Retries=2 update --error-on=any
    apt-get -y --no-install-recommends --download-only \
        -o Dir::State::status=/guest.status -o Dir::Cache::archives=/packages \
        install docker.io nginx curl openssl ca-certificates python3 iproute2 kmod
    cd /packages
    sha256sum -- *.deb > SHA256SUMS
')
docker cp guest.status "$resolver:/guest.status"
docker start -a "$resolver"
test "$(docker inspect --format '{{.State.ExitCode}}' "$resolver")" = 0
docker cp "$resolver:/packages" packages
docker rm "$resolver" >/dev/null
resolver=
(cd packages && sha256sum --check --strict SHA256SUMS)
date +%s > packages/build-epoch
virt-customize --no-network --format raw -a appliance.raw \
    --copy-in packages:/tmp \
    --upload "$root/guest/provision.sh:/tmp/glass-provision.sh" \
    --run-command '/bin/bash /tmp/glass-provision.sh' \
    --delete /tmp/glass-provision.sh --delete /tmp/packages
virt-customize --no-network --format raw -a appliance.raw \
    --mkdir /opt/glass-appliance --copy-in payload:/opt/glass-appliance \
    --upload "$root/guest/start.sh:/opt/glass-appliance/start.sh" \
    --upload "$root/guest/tls.sh:/opt/glass-appliance/tls.sh" \
    --upload "$root/guest/nginx.conf.in:/opt/glass-appliance/nginx.conf.in" \
    --upload "$root/guest/tailnet.conf.in:/opt/glass-appliance/tailnet.conf.in" \
    --upload "$root/guest/network-status.py:/opt/glass-appliance/network-status.py" \
    --upload "$root/guest/network.yaml:/etc/netplan/90-glass-appliance.yaml" \
    --chmod 0600:/etc/netplan/90-glass-appliance.yaml \
    --upload "$root/guest/glass-appliance.service:/etc/systemd/system/glass-appliance.service" \
    --link /etc/systemd/system/glass-appliance.service:/etc/systemd/system/multi-user.target.wants/glass-appliance.service \
    --link /dev/null:/etc/systemd/system/ssh.service \
    --link /dev/null:/etc/systemd/system/ssh.socket \
    --link /dev/null:/etc/systemd/system/nginx.service \
    --write /etc/cloud/cloud-init.disabled:disabled \
    --write /etc/machine-id: \
    --edit '/etc/shadow:s/^([^:]+):[^:]*:/$1:!:/'
rm -r -- payload

raw_name="BambuStudio-Glass-Appliance-$arch.img.gz"
gzip -n -c appliance.raw > "$raw_name"
files=("$raw_name")
if [[ $arch == x86_64 ]]; then
    ova_name=BambuStudio-Glass-Appliance-x86_64.ova
    raw_size=$(stat --format=%s appliance.raw)
    qemu-img convert -f raw -O vmdk -o subformat=streamOptimized appliance.raw appliance.vmdk
    rm -- appliance.raw
    python3 "$root/write-ova.py" "$raw_size" appliance.vmdk "$ova_name"
    files+=("$ova_name")
fi
for file in "${files[@]}"; do
    mv -f -- "$file" "$output/$file"
done
cd -- "$output"
for file in BambuStudio-Glass-Appliance-{x86_64,arm64}.img.gz BambuStudio-Glass-Appliance-x86_64.ova; do
    if [[ -f $file ]]; then sha256sum -- "$file"; fi
done > "$scratch/SHA256SUMS.txt"
mv -f -- "$scratch/SHA256SUMS.txt" "$output/SHA256SUMS.txt"
printf 'Created %s in %s\n' "$arch" "$output"
