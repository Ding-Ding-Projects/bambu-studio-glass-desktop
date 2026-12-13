#!/usr/bin/env bash
# Split large, verified media into independently verifiable release assets.
set -euo pipefail
export LC_ALL=C
[[ $# == 2 && ( $2 == x86_64 || $2 == arm64 ) ]] || exit 2
cd -- "$1"
arch=$2
names=("BambuStudio-Glass-Appliance-$arch.img.gz")
if [[ $arch == x86_64 ]]; then names+=(BambuStudio-Glass-Appliance-x86_64.ova); fi
mkdir publish
for name in "${names[@]}"; do
    test -s "$name"
    sha256sum "$name" | grep -Fx -f - SHA256SUMS.txt >> "publish/$arch.sums"
    if (( $(stat -c %s "$name") > 1000000000 )); then
        split --bytes=1000000000 --numeric-suffixes=0 --suffix-length=3 "$name" "publish/$name.part-"
        (cd publish && sha256sum "$name".part-* >> "$arch.sums")
    else
        mv -- "$name" publish/
    fi
done
