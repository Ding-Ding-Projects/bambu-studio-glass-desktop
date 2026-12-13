#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
disk=BambuStudio-Glass-Appliance-arm64.img.gz
cd -- "$tmp"
printf 'verified-ARM-image\n' > original
cp original "$disk"
sha256sum "$disk" > arm64.sums
bash "$root/join-arm.sh" .
cmp "$disk" original

split -b 8 -d -a 3 "$disk" "$disk.part-"
sha256sum "$disk".part-* >> arm64.sums
reject() {
    if bash "$root/join-arm.sh" . 2>/dev/null; then
        echo "Unexpected acceptance: $1" >&2
        exit 1
    fi
}
reject 'both a complete file and parts'
rm -- "$disk"
mv "$disk.part-001" missing
reject 'missing middle part'
mv missing "$disk.part-001"
cp "$disk.part-000" first
printf x >> "$disk.part-000"
reject 'damaged first part'
cp first "$disk.part-000"
cp arm64.sums correct
sed '1s/^[0-9a-f]\{64\}/invalid/' correct > arm64.sums
reject 'whole-file digest'
rm -- "$disk"
cp correct arm64.sums
bash "$root/join-arm.sh" .
cmp "$disk" original
echo 'Verified both disk formats and four invalid inputs.'
