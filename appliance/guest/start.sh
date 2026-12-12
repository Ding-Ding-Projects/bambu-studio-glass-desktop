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
    docker image load --input images.tar
    touch "$state/installed"
    rm -f -- images.tar
fi

lan_address() {
    ip -4 -o addr show up scope global | awk '
        $2 ~ /^e/ && $4 ~ /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/ {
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

modprobe tun
docker volume create glass-appliance-data >/dev/null
docker volume create glass-appliance-tailscale >/dev/null
docker volume create glass-appliance-tailscale-socket >/dev/null
if ! docker network inspect glass-appliance-login >/dev/null 2>&1; then
    docker network create --internal glass-appliance-login >/dev/null
fi

cleanup() {
    if [[ -n ${proxy_pid:-} ]]; then kill "$proxy_pid" 2>/dev/null || true; fi
    docker rm -f glass-appliance-login glass-appliance-tailscale glass-appliance-app >/dev/null 2>&1 || true
}
cleanup
trap cleanup EXIT
trap 'exit 0' TERM INT

docker run -d --pull never --name glass-appliance-app \
    --publish "127.0.0.1:8080:8080" --publish "$lan:8080:8080" --env "BSG_TLS_HOST=$lan" \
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

for ((attempt=0; attempt<60; attempt++)); do
    if docker cp glass-appliance-app:/data/tls/cert.pem "$state/login-cert.pem" 2>/dev/null && \
       docker cp glass-appliance-app:/data/tls/key.pem "$state/login-key.pem" 2>/dev/null; then
        break
    fi
    sleep 2
done
chmod 600 "$state/login-key.pem" "$state/login-cert.pem"
cert=$state/login-cert.pem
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
sed -e "s/@ADDRESS@/$lan/g" -e "s/@LOGIN_ADDRESS@/$login_address/g" /opt/glass-appliance/nginx.conf.in > "$proxy_conf"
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
printf '%s\n' "$message"
for console in /dev/console /dev/tty1; do
    if [[ -c $console ]]; then printf '%s\n' "$message" > "$console"; fi
done

while kill -0 "$proxy_pid" 2>/dev/null; do
    sleep 20 &
    wait $!
    [[ $(lan_address) == "$lan" ]] || exit 1
    for container in glass-appliance-app glass-appliance-tailscale glass-appliance-login; do
        [[ $(docker inspect --format '{{.State.Running}}' "$container") == true ]] || exit 1
    done
done
exit 1
