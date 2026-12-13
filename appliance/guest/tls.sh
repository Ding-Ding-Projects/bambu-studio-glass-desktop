#!/usr/bin/env bash

# Operator certificates are validated via this function but never sent to the generator.
certificate_matches() {
    local pair=$1 address=$2 minimum_seconds=$3 public_key private_key
    openssl x509 -in "$pair/cert.pem" -noout -checkend "$minimum_seconds" >/dev/null 2>&1 &&
        openssl x509 -in "$pair/cert.pem" -noout -checkhost localhost 2>/dev/null | grep -Fq 'does match certificate' &&
        openssl x509 -in "$pair/cert.pem" -noout -checkip "$address" 2>/dev/null | grep -Fq 'does match certificate' ||
        return 1
    public_key=$(openssl x509 -in "$pair/cert.pem" -noout -pubkey 2>/dev/null) || return 1
    private_key=$(openssl pkey -in "$pair/key.pem" -pubout -passin pass: 2>/dev/null) || return 1
    test -n "$public_key" && test "$public_key" = "$private_key"
}

current_managed_tls() {
    local slot=$1 generation
    if [[ ! -f $slot/current ]]; then
        # Before generation-based rotation, the appliance stored its pair at this path.
        printf '%s\n' "$slot"
        return
    fi
    generation=$(< "$slot/current")
    [[ $generation =~ ^generation\.[[:alnum:]]{8}$ ]] || return 1
    printf '%s/%s\n' "$slot" "$generation"
}

select_managed_tls() {
    local slot=$1 address=$2 selected generation pointer
    selected=$(current_managed_tls "$slot") || return 1
    if certificate_matches "$selected" "$address" 604800; then
        printf '%s\n' "$selected"
        return
    fi
    mkdir -p -- "$slot" || return 1
    generation=$(mktemp -d -- "$slot/generation.XXXXXXXX") || return 1
    if ! openssl req -x509 -newkey rsa:3072 -sha256 -nodes -days 365 -subj '/CN=Bambu Studio Glass' \
        -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:$address" \
        -addext 'extendedKeyUsage=serverAuth' -keyout "$generation/key.pem" \
        -out "$generation/cert.pem" >/dev/null 2>&1 ||
       ! certificate_matches "$generation" "$address" 604800 ||
       ! chmod 0710 "$generation" ||
       ! chown root:10001 "$generation" ||
       ! chmod 0600 "$generation"/{cert,key}.pem ||
       ! chown 10001:10001 "$generation"/{cert,key}.pem; then
        rm -rf -- "$generation"
        return 1
    fi
    pointer=$(mktemp -- "$slot/.current.XXXXXXXX") || return 1
    printf '%s\n' "${generation##*/}" > "$pointer" || return 1
    mv -f -- "$pointer" "$slot/current" || return 1
    printf '%s\n' "$generation"
}
