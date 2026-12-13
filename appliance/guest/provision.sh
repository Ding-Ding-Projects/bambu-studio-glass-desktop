#!/usr/bin/env bash
# Run by virt-customize in the newly expanded Ubuntu filesystem only.
set -euo pipefail
test -f /etc/os-release
test ! -e /opt/glass-appliance/payload
export DEBIAN_FRONTEND=noninteractive
cd /tmp/packages
sha256sum --check --strict SHA256SUMS
apt-get -y --no-install-recommends -o Dpkg::Options::=--force-confold \
    install /tmp/packages/*.deb
for tool in docker dockerd nginx curl openssl python3 ip modprobe; do command -v "$tool"; done
audit=$(dpkg --audit)
if [[ -n $audit ]]; then printf '%s\n' "$audit" >&2; exit 1; fi
apt-get clean
# A board without an RTC can recover a lower time bound on first boot.
install -d /var/lib/systemd/timesync
touch --date="@$(< build-epoch)" /var/lib/systemd/timesync/clock
systemctl enable docker.service
systemctl disable nginx.service
test -e /lib/systemd/system/docker.service || test -e /usr/lib/systemd/system/docker.service
