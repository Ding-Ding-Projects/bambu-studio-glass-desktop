#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-only
set -eu
umask 077

data=${BSG_DATA_DIR:-/data}
tls="$data/tls"
cert=${BSG_TLS_CERT:-"$tls/cert.pem"}
key=${BSG_TLS_KEY:-"$tls/key.pem"}
die() { printf '%s\n' "$1" >&2; exit 1; }

if [ "${1:-}" = "--fingerprint" ]; then
    exec node /opt/bsg/hosted/health.cjs --fingerprint
fi

[ -d "$data" ] && [ -w "$data" ] || die 'The private instance data volume must be writable.'
chmod 0700 "$data" || die 'The instance data volume permissions could not be established.'

if [ "${BSG_INTERNAL_PROXY:-0}" = 1 ]; then
    [ "${BSG_SECURE_COOKIE:-0}" = 1 ] || die 'An HTTPS proxy requires Secure cookies.'
    case "${BSG_PUBLIC_ORIGIN:-}" in https://*) ;; *) die 'Set the external HTTPS origin for proxy mode.' ;; esac
    [ -z "${BSG_TLS_CERT:-}" ] && [ -z "${BSG_TLS_KEY:-}" ] || die 'Choose proxy mode or a native certificate.'
else
    if [ -n "${BSG_TLS_CERT:-}" ] || [ -n "${BSG_TLS_KEY:-}" ]; then
        [ -n "${BSG_TLS_CERT:-}" ] && [ -n "${BSG_TLS_KEY:-}" ] || die 'Supply both certificate and key paths.'
    elif [ ! -e "$tls" ]; then
        temporary="$(mktemp -d "$data/.tls.XXXXXXXX")"
        trap 'rm -rf "$temporary"' EXIT
        trap 'exit 1' INT TERM
        san='DNS:localhost,IP:127.0.0.1'
        extra=${BSG_TLS_HOST:-}
        if [ -n "$extra" ]; then
            case "$extra" in
                *[!0-9A-Za-z.-]*) die 'The requested TLS host has an unsupported format.' ;;
                *[!0-9.]*) san="$san,DNS:$extra" ;;
                *) san="$san,IP:$extra" ;;
            esac
        fi
        openssl req -x509 -newkey rsa:3072 -sha256 -nodes -days 365 -subj '/CN=Bambu Studio Glass' \
            -addext "subjectAltName=$san" -addext 'extendedKeyUsage=serverAuth' \
            -keyout "$temporary/key.pem" -out "$temporary/cert.pem" >/dev/null 2>&1 \
            || die 'The instance HTTPS certificate could not be created.'
        chmod 0600 "$temporary/key.pem" "$temporary/cert.pem"
        mv -T "$temporary" "$tls"
        trap - EXIT INT TERM
    fi
    [ -r "$cert" ] && [ -r "$key" ] || die 'The HTTPS certificate and key must both be readable.'
    openssl x509 -in "$cert" -noout -checkend 0 >/dev/null 2>&1 || die 'The HTTPS certificate is expired or invalid.'
    certificate_key="$(openssl x509 -in "$cert" -noout -pubkey)" || die 'The HTTPS certificate is invalid.'
    private_key="$(openssl pkey -in "$key" -pubout -passin pass:)" || die 'The HTTPS key could not be opened.'
    [ "$certificate_key" = "$private_key" ] || die 'The TLS certificate and key do not match.'
    export BSG_TLS_CERT="$cert" BSG_TLS_KEY="$key" BSG_SECURE_COOKIE=1
fi

exec "$@"
