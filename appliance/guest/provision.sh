#!/usr/bin/env bash
# Run by virt-customize in the newly expanded Ubuntu filesystem only.
set -euo pipefail
test -f /etc/os-release
test ! -e /opt/glass-appliance/payload
export DEBIAN_FRONTEND=noninteractive
apt-get -o Acquire::Retries=2 -o Acquire::ForceIPv4=true update --error-on=any
apt-get -y --no-install-recommends -o Acquire::Retries=2 -o Acquire::ForceIPv4=true \
    install docker.io nginx curl openssl ca-certificates python3 iproute2 kmod
for tool in docker dockerd nginx curl openssl python3 ip modprobe; do command -v "$tool"; done
dpkg --audit
apt-get clean
systemctl enable docker.service
systemctl disable nginx.service
test -e /lib/systemd/system/docker.service || test -e /usr/lib/systemd/system/docker.service
