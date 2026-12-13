#!/usr/bin/env bash
set -euo pipefail
umask 077
phase=initialization
report_error() {
    local rc=$1 line=$2
    printf 'BSG_APPLIANCE_ERROR phase=%s line=%s result=%s\n' "$phase" "$line" "$rc" >&2
}
trap 'report_error "$?" "$LINENO"' ERR
step() { phase=$1; printf 'BSG_APPLIANCE_STEP %s\n' "$phase"; }
step environment
cd /opt/glass-appliance/payload
source ./images.env
source /opt/glass-appliance/tls.sh
state=/var/lib/glass-appliance
mkdir -p "$state"

step docker
if ! docker info >/dev/null; then
    echo 'Docker did not become available inside the appliance.' >&2
    exit 1
fi
step load-images
if ! docker image inspect "$APP_IMAGE" "$TAILSCALE_IMAGE" "$LOGIN_IMAGE" >/dev/null 2>&1; then
    if [[ ! -s images.tar.gz ]]; then
        echo 'A required local image is missing and the offline image archive is unavailable.' >&2
        exit 1
    fi
    docker image load --input images.tar.gz
    docker image inspect "$APP_IMAGE" "$TAILSCALE_IMAGE" "$LOGIN_IMAGE" >/dev/null
fi

lan_address() {
    ip -4 -o addr show up scope global | awk '
        $2 ~ /^(e|usb)/ && $4 ~ /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/ {
            split($4, address, "/")
            print address[1]
            exit
        }'
}
step private-network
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

step certificate
if [[ -d $state/custom-tls ]]; then
    tls=$state/custom-tls
else
    tls=$(select_managed_tls "$state/lan-$lan" "$lan")
fi
cert=$tls/cert.pem
key=$tls/key.pem
if ! certificate_matches "$tls" "$lan" 0; then
    echo 'The appliance certificate and key must match. The certificate must be current and cover localhost and the LAN address. Operator files were preserved.' >&2
    exit 1
fi

step storage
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
    local container label
    for container in glass-appliance-app glass-appliance-login glass-appliance-tailscale; do
        label=$(docker inspect --type container --format '{{index .Config.Labels "org.bambu-studio-glass.appliance-managed"}}' "$container" 2>/dev/null) || continue
        if [[ $label == 1 ]]; then
            docker stop --time 10 "$container" >/dev/null 2>&1 || true
            docker rm "$container" >/dev/null 2>&1 || true
        fi
    done
}
cleanup
trap cleanup EXIT
trap 'exit 0' TERM INT

step containers
container_options=(--pull never --label org.bambu-studio-glass.appliance-managed=1 \
    --log-driver json-file --log-opt max-size=10m --log-opt max-file=2)
docker run -d "${container_options[@]}" --name glass-appliance-app \
    --publish "127.0.0.1:8080:8080" --publish "$lan:8080:8080" \
    --env BSG_ALLOW_OWNER_TARGETS=1 \
    --env BSG_TLS_CERT=/appliance-tls/cert.pem --env BSG_TLS_KEY=/appliance-tls/key.pem \
    --volume "$tls:/appliance-tls:ro" \
    --volume glass-appliance-data:/data "$APP_IMAGE" >/dev/null
docker run -d "${container_options[@]}" --name glass-appliance-tailscale \
    --network host --cap-add NET_ADMIN --cap-add NET_RAW --device /dev/net/tun \
    --volume glass-appliance-tailscale:/var/lib/tailscale \
    --volume glass-appliance-tailscale-socket:/var/run/tailscale \
    --entrypoint tailscaled "$TAILSCALE_IMAGE" \
    --state=/var/lib/tailscale/tailscaled.state --socket=/var/run/tailscale/tailscaled.sock >/dev/null
docker run -d "${container_options[@]}" --name glass-appliance-login \
    --network glass-appliance-login \
    --volume glass-appliance-tailscale-socket:/var/run/tailscale \
    --env 'APP_NAME=Bambu Studio Glass' --env APP_PORT=8080 --env LOGIN_PORT=8099 \
    --env TS_HOSTNAME=bambu-studio-glass "$LOGIN_IMAGE" >/dev/null
login_address=$(docker inspect --format '{{(index .NetworkSettings.Networks "glass-appliance-login").IPAddress}}' glass-appliance-login)
[[ $login_address =~ ^[0-9]+(\.[0-9]+){3}$ ]]

step container-health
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
    for container in glass-appliance-app glass-appliance-login glass-appliance-tailscale; do
        docker inspect --format '{{.Name}} status={{.State.Status}} exit={{.State.ExitCode}}' "$container" >&2 || true
    done
    echo 'An appliance service did not become healthy.' >&2
    exit 1
fi

step proxy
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

step verified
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
if [[ -f $state/last-lan-fingerprint && $(< "$state/last-lan-fingerprint") != "$fingerprint" ]]; then
    publish_console 'The LAN certificate changed. Confirm the current certificate fingerprint before reconnecting.'
fi
printf '%s\n' "$lan" > "$state/last-lan"
printf '%s\n' "$fingerprint" > "$state/last-lan-fingerprint"

refresh_tailnet() {
    local address live_tls
    address=$(ip -4 -o addr show dev tailscale0 scope global 2>/dev/null | awk '
        $4 ~ /^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\./ {
            split($4, v, "/")
            print v[1]
            exit
        }') || address=
    if [[ -n $address && $(docker exec glass-appliance-tailscale tailscale ip -4 2>/dev/null) != "$address" ]]; then address=; fi
    if [[ -n $address ]]; then
        live_tls=$(select_managed_tls "$state/tailnet-$address" "$address") || return 1
    else
        live_tls=
    fi
    if [[ $address == "$tailnet_address" && $live_tls == "${tailnet_tls:-}" ]]; then return 0; fi
    rm -f -- "$state/tailnet-live"
    if [[ -z $address ]]; then
        : > "$tailnet_conf"
    else
        sed -e "s/@TAILNET_ADDRESS@/$address/g" \
            -e "s|@TAILNET_CERT@|$live_tls/cert.pem|g" -e "s|@TAILNET_KEY@|$live_tls/key.pem|g" \
            -e "s|@LAN_CERT@|$cert|g" /opt/glass-appliance/tailnet.conf.in > "$tailnet_conf"
    fi
    if ! nginx -t -c "$proxy_conf" || ! nginx -c "$proxy_conf" -s reload; then
        : > "$tailnet_conf"
        nginx -c "$proxy_conf" -s reload || return 1
        tailnet_address=
        tailnet_tls=
        return 1
    fi
    tailnet_address=$address
    tailnet_tls=$live_tls
    if [[ -n $address ]]; then
        if curl --noproxy '*' --connect-timeout 2 --max-time 5 --cacert "$live_tls/cert.pem" \
            --fail --silent --retry 2 --retry-delay 1 "https://$address:8080/healthz" | grep -Eq '"status"[[:space:]]*:[[:space:]]*"ok"'; then
            printf '%s\n%s\n' "$address" "$live_tls" > "$state/.tailnet-live"
            mv -f -- "$state/.tailnet-live" "$state/tailnet-live"
            publish_console "$(printf 'Tailnet application: https://%s:8080/\nTailnet TLS certificate SHA-256: %s' \
                "$address" "$(openssl x509 -in "$live_tls/cert.pem" -noout -fingerprint -sha256 | cut -d= -f2)")"
        else
            tailnet_address=
            tailnet_tls=
        fi
    fi
}

while kill -0 "$proxy_pid" 2>/dev/null; do
    sleep 20 &
    wait $!
    [[ $(lan_address) == "$lan" ]] || exit 1
    if ! openssl x509 -in "$cert" -noout -checkend 0 >/dev/null 2>&1; then
        publish_console 'The LAN certificate expired. Restarting the guest services to recheck the configured identity.'
        exit 1
    fi
    kill -0 "$status_pid" 2>/dev/null || exit 1
    refresh_tailnet || echo 'The tailnet HTTPS listener could not be configured.' >&2
    for container in glass-appliance-app glass-appliance-tailscale glass-appliance-login; do
        [[ $(docker inspect --format '{{.State.Running}}' "$container") == true ]] || exit 1
    done
done
exit 1
