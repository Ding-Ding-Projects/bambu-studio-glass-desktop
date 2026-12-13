#!/usr/bin/env bash
set -euo pipefail
umask 077
if [[ -n ${MSYSTEM:-} ]]; then export MSYS2_ARG_CONV_EXCL=/CN=; fi
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
source "$root/guest/tls.sh"
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT

# The fixture exercises generation and selection without changing host file ownership.
chown() {
    [[ $1 == root:10001 || $1 == 10001:10001 ]]
}

address=192.168.21.10
slot=$scratch/lan-$address
previous=$slot/generation.abcdefgh
mkdir -p -- "$previous" "$scratch/custom-tls"
openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 1 -subj '/CN=TLS fixture' \
    -addext "subjectAltName=DNS:localhost,IP:$address" \
    -keyout "$previous/key.pem" -out "$previous/cert.pem" >/dev/null 2>&1
printf '%s\n' "${previous##*/}" > "$slot/current"
cp -- "$previous"/{cert,key}.pem "$scratch/custom-tls/"
before=$(sha256sum "$previous"/{cert,key}.pem "$scratch/custom-tls"/{cert,key}.pem)

certificate_matches "$scratch/custom-tls" "$address" 0
if certificate_matches "$scratch/custom-tls" 192.168.21.11 0; then exit 1; fi
if certificate_matches "$scratch/custom-tls" "$address" 604800; then exit 1; fi
selected=$(select_managed_tls "$slot" "$address")
[[ $selected != "$previous" ]]
certificate_matches "$selected" "$address" 604800
[[ $(current_managed_tls "$slot") == "$selected" ]]
[[ $(select_managed_tls "$slot" "$address") == "$selected" ]]
[[ $(sha256sum "$previous"/{cert,key}.pem "$scratch/custom-tls"/{cert,key}.pem) == "$before" ]]

printf '../custom-tls\n' > "$slot/current"
if select_managed_tls "$slot" "$address"; then exit 1; fi
printf 'Generated TLS renewal retained the prior and operator pairs and rejected an invalid pointer.\n'
