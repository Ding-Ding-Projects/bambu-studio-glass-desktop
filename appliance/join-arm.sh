#!/usr/bin/env bash
# Assemble only the ARM image downloaded into this job's private directory.
set -euo pipefail
export LC_ALL=C
[[ $# == 1 ]] || exit 2
cd -- "$1"
disk=BambuStudio-Glass-Appliance-arm64.img.gz
test -s arm64.sums
check_file() {
    local file=$1
    [[ -s $file && ! -L $file ]]
    sha256sum -- "$file" | grep -Fx -f - arm64.sums >/dev/null
}
shopt -s nullglob
parts=("$disk".part-*)
if ((${#parts[@]})); then
    [[ ! -e $disk && ! -L $disk && ${#parts[@]} -ge 2 ]]
    for i in "${!parts[@]}"; do
        [[ ${parts[i]} == "$(printf '%s.part-%03d' "$disk" "$i")" ]]
        check_file "${parts[i]}"
    done
    cat -- "${parts[@]}" > "$disk"
fi
[[ $(wc -l < arm64.sums) -eq $((1 + ${#parts[@]})) ]]
check_file "$disk"
