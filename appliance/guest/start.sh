#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /opt/glass-appliance/payload
source ./images.env
state=/var/lib/glass-appliance
mkdir -p "$state"

if [[ ! -e $state/installed ]]; then
    # Prevent packages from starting ambient listeners while setup is incomplete.
    DEBIAN_FRONTEND=noninteractive apt-get -y --no-download --no-install-recommends install "$PWD"/packages/*.deb
fi
systemctl start docker.service
if [[ ! -e $state/installed ]]; then
    docker image load --input images.tar.gz
    touch "$state/installed"
    rm -f -- images.tar.gz
fi

lan_address() {
    ip -4 -o addr show up scope global | awk '
        $2 ~ /^(e|usb)/ && $4 ~ /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/ {
            split($4, address, "/")
            print address[1]
            exit
        }'
}
lan=
for ((attempt=0; attempt<60; attempt++)); do
    lan=$(lan_address)
    if [[ -n $lan ]]; then break; fi
    sleep 2
done
if [[ -z $lan ]]; then
    echo 'Appliance setup requires DHCP on a private IPv4 Ethernet network.' >&2
    exit 1
fi

make_certificate() {
    local directory=$1 address=$2 temp
    if [[ -s $directory/cert.pem && -s $directory/key.pem ]]; then return 0; fi
    temp=$(mktemp -d -- "$state/.certificate.XXXXXXXX")
    if openssl req -x509 -newkey rsa:3072 -sha256 -nodes -days 365 -subj '/CN=Bambu Studio Glass' \
        -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:$address" \
        -addext 'extendedKeyUsage=serverAuth' -keyout "$temp/key.pem" -out "$temp/cert.pem" >/dev/null 2>&1; then
        chmod 0710 "$temp"
        chown root:10001 "$temp"
        chmod 0600 "$temp"/{cert,key}.pem
        chown 10001:10001 "$temp"/{cert,key}.pem
        mv -T -- "$temp" "$directory"
    else
        rm -rf -- "$temp"
        return 1
    fi
}

if [[ -d $state/custom-tls ]]; then
    tls=$state/custom-tls
else
    tls=$state/lan-$lan
    make_certificate "$tls" "$lan"
fi
cert=$tls/cert.pem
key=$tls/key.pem
if ! openssl x509 -in "$cert" -noout -checkend 0 >/dev/null ||
   ! openssl x509 -in "$cert" -noout -checkhost localhost | grep -Fq 'does match certificate' ||
   ! openssl x509 -in "$cert" -noout -checkip "$lan" | grep -Fq 'does match certificate'; then
    echo 'The appliance certificate must be current and cover localhost and the current LAN address. Custom certificate files were preserved.' >&2
    exit 1
fi

modprobe tun
docker volume create glass-appliance-data >/dev/null
docker volume create glass-appliance-tailscale >/dev/null
docker volume create glass-appliance-tailscale-socket >/dev/null
if ! docker network inspect glass-appliance-login >/dev/null 2>&1; then
    docker network create --internal glass-appliance-login >/dev/null
fi

cleanup() {
    if [[ -n ${proxy_pid:-} ]]; then kill "$proxy_pid" 2>/dev/null || true; fi
    if [[ -n ${status_pid:-} ]]; then kill "$status_pid" 2>/dev/null || true; fi
    docker rm -f glass-appliance-login glass-appliance-tailscale glass-appliance-app >/dev/null 2>&1 || true
}
cleanup
trap cleanup EXIT
trap 'exit 0' TERM INT

docker run -d --pull never --name glass-appliance-app \
    --publish "127.0.0.1:8080:8080" --publish "$lan:8080:8080" \
    --env BSG_ALLOW_OWNER_TARGETS=1 \
    --env BSG_TLS_CERT=/appliance-tls/cert.pem --env BSG_TLS_KEY=/appliance-tls/key.pem \
    --volume "$tls:/appliance-tls:ro" \
    --volume glass-appliance-data:/data "$APP_IMAGE" >/dev/null
docker run -d --pull never --name glass-appliance-tailscale \
    --network host --cap-add NET_ADMIN --cap-add NET_RAW --device /dev/net/tun \
    --volume glass-appliance-tailscale:/var/lib/tailscale \
    --volume glass-appliance-tailscale-socket:/var/run/tailscale \
    --entrypoint tailscaled "$TAILSCALE_IMAGE" \
    --state=/var/lib/tailscale/tailscaled.state --socket=/var/run/tailscale/tailscaled.sock >/dev/null
docker run -d --pull never --name glass-appliance-login \
    --network glass-appliance-login \
    --volume glass-appliance-tailscale-socket:/var/run/tailscale \
    --env 'APP_NAME=Bambu Studio Glass' --env APP_PORT=8080 --env LOGIN_PORT=8099 \
    --env TS_HOSTNAME=bambu-studio-glass "$LOGIN_IMAGE" >/dev/null
login_address=$(docker inspect --format '{{(index .NetworkSettings.Networks "glass-appliance-login").IPAddress}}' glass-appliance-login)
[[ $login_address =~ ^[0-9]+(\.[0-9]+){3}$ ]]

health_check() { curl --noproxy '*' --connect-timeout 2 --max-time 5 --cacert "$cert" --fail --silent "$1"; }
for ((attempt=0; attempt<60; attempt++)); do
    if health_check "https://$lan:8080/healthz" >/dev/null &&
       curl --noproxy '*' --connect-timeout 2 --max-time 5 --fail --silent "http://$login_address:8099/health" >/dev/null &&
       docker exec glass-appliance-tailscale sh -c 'test -S /var/run/tailscale/tailscaled.sock'; then
        break
    fi
    sleep 2
done
if ((attempt == 60)); then
    echo 'An appliance service did not become healthy.' >&2
    exit 1
fi

proxy_conf=/run/glass-appliance-nginx.conf
tailnet_conf=/run/glass-appliance-tailnet.conf
tailnet_address=
rm -f -- "$state/tailnet-live"
: > "$tailnet_conf"
python3 /opt/glass-appliance/network-status.py "$lan" "$login_address" "$cert" "$state" &
status_pid=$!
sed -e "s/@ADDRESS@/$lan/g" -e "s/@LOGIN_ADDRESS@/$login_address/g" \
    -e "s|@LAN_CERT@|$cert|g" -e "s|@LAN_KEY@|$key|g" \
    /opt/glass-appliance/nginx.conf.in > "$proxy_conf"
nginx -t -c "$proxy_conf"
nginx -c "$proxy_conf" -g 'daemon off;' &
proxy_pid=$!
for ((attempt=0; attempt<10; attempt++)); do
    if health_check "https://$lan:8099/health" >/dev/null; then break; fi
    sleep 1
done
if ((attempt == 10)); then
    echo 'The sign-in proxy did not become healthy.' >&2
    exit 1
fi
owner_status=$(curl --noproxy '*' --connect-timeout 2 --max-time 5 --cacert "$cert" \
    --silent --output /dev/null --write-out '%{http_code}' "https://$lan:8099/")
if [[ $owner_status != 401 && $owner_status != 403 ]]; then
    echo "The sign-in proxy did not enforce owner access (HTTP $owner_status)." >&2
    exit 1
fi

fingerprint=$(openssl x509 -in "$cert" -noout -fingerprint -sha256 | cut -d= -f2)
message=$(printf 'BSG_APPLIANCE_READY\nApplication: https://%s:8080/\nPrivate network sign-in: https://%s:8099/\nTLS certificate SHA-256: %s' "$lan" "$lan" "$fingerprint")
publish_console() {
    printf '%s\n' "$1"
    local console
    for console in /dev/console /dev/tty1; do
        if [[ -c $console ]]; then printf '%s\n' "$1" > "$console"; fi
    done
}
publish_console "$message"
if [[ -f $state/last-lan && $(< "$state/last-lan") != "$lan" ]]; then
    publish_console 'The LAN address changed. Confirm the current certificate fingerprint before reconnecting.'
fi
printf '%s\n' "$lan" > "$state/last-lan"

refresh_tailnet() {
    local address live_tls
    address=$(ip -4 -o addr show dev tailscale0 scope global 2>/dev/null | awk '
        $4 ~ /^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\./ {
            split($4, v, "/")
            print v[1]
            exit
        }') || address=
    if [[ -n $address && $(docker exec glass-appliance-tailscale tailscale ip -4 2>/dev/null) != "$address" ]]; then address=; fi
    if [[ $address == "$tailnet_address" ]]; then return 0; fi
    rm -f -- "$state/tailnet-live"
    if [[ -z $address ]]; then
        : > "$tailnet_conf"
    else
        live_tls=$state/tailnet-$address
        make_certificate "$live_tls" "$address" || return 1
        sed -e "s/@TAILNET_ADDRESS@/$address/g" \
            -e "s|@TAILNET_CERT@|$live_tls/cert.pem|g" -e "s|@TAILNET_KEY@|$live_tls/key.pem|g" \
            -e "s|@LAN_CERT@|$cert|g" /opt/glass-appliance/tailnet.conf.in > "$tailnet_conf"
    fi
    if ! nginx -t -c "$proxy_conf" || ! nginx -c "$proxy_conf" -s reload; then
        : > "$tailnet_conf"
        nginx -c "$proxy_conf" -s reload || return 1
        tailnet_address=
        return 1
    fi
    tailnet_address=$address
    if [[ -n $address ]]; then
        printf '%s\n' "$address" > "$state/.tailnet-live"
        mv -f -- "$state/.tailnet-live" "$state/tailnet-live"
        if curl --noproxy '*' --connect-timeout 2 --max-time 5 --cacert "$live_tls/cert.pem" \
            --fail --silent --retry 2 --retry-delay 1 "https://$address:8080/healthz" | grep -Eq '"status"[[:space:]]*:[[:space:]]*"ok"'; then
            publish_console "$(printf 'Tailnet application: https://%s:8080/\nTailnet TLS certificate SHA-256: %s' \
                "$address" "$(openssl x509 -in "$live_tls/cert.pem" -noout -fingerprint -sha256 | cut -d= -f2)")"
        fi
    fi
}

while kill -0 "$proxy_pid" 2>/dev/null; do
    sleep 20 &
    wait $!
    [[ $(lan_address) == "$lan" ]] || exit 1
    kill -0 "$status_pid" 2>/dev/null || exit 1
    refresh_tailnet || echo 'The tailnet HTTPS listener could not be configured.' >&2
    for container in glass-appliance-app glass-appliance-tailscale glass-appliance-login; do
        [[ $(docker inspect --format '{{.State.Running}}' "$container") == true ]] || exit 1
    done
done
exit 1
