#!/usr/bin/env python3
"""Return companion status with appliance-specific, certificate-verified HTTPS links."""

from http.client import HTTPConnection, HTTPSConnection, HTTPException
from http.server import BaseHTTPRequestHandler
import ipaddress
import json
import os
from pathlib import Path
import re
import ssl
import sys


MAX_BODY = 64 * 1024
TAILNET = ipaddress.ip_network("100.64.0.0/10")
SOCKET = Path("/run/glass-appliance-network-status.sock")


def read_json(response):
    if response.status != 200:
        raise ValueError("Status endpoint did not answer with HTTP 200")
    body = response.read(MAX_BODY + 1)
    if len(body) > MAX_BODY:
        raise ValueError("Status response is too large")
    document = json.loads(body)
    if not isinstance(document, dict):
        raise ValueError("Status response is not an object")
    return document


def verify_https(address, certificate, port=8080):
    connection = None
    try:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        ctx.load_verify_locations(cafile=certificate)
        first_pem = certificate.read_text(encoding="ascii").split("-----END CERTIFICATE-----", 1)[0]
        expected = ssl.PEM_cert_to_DER_cert(first_pem + "-----END CERTIFICATE-----")
        connection = HTTPSConnection(address, port, timeout=2, context=ctx)
        connection.connect()
        if connection.sock.getpeercert(binary_form=True) != expected:
            return False
        connection.request("GET", "/healthz")
        return read_json(connection.getresponse()).get("status") == "ok"
    except (OSError, HTTPException, ValueError):
        return False
    finally:
        if connection is not None:
            connection.close()


def status_with_links(status, lan, lan_certificate, appliance_state, probe=verify_https):
    status.pop("links", None)
    if status.get("stage") != "joined":
        return status
    links = []
    if probe(lan, lan_certificate):
        links.append({"label": "Application on the local network", "url": f"https://{lan}:8080/"})
    try:
        ip_text, tls_directory = (appliance_state / "tailnet-live").read_text().splitlines()
        address = ipaddress.IPv4Address(ip_text)
        slot = appliance_state / f"tailnet-{address}"
        pair = Path(tls_directory)
        if pair != slot and (pair.parent != slot or not re.fullmatch(r"generation\.[A-Za-z0-9]{8}", pair.name)):
            raise ValueError("Invalid managed certificate generation")
    except (OSError, ValueError):
        address = None
    if address is not None and address in TAILNET and str(address) == status.get("address"):
        if probe(str(address), pair / "cert.pem"):
            links.append({"label": "Application on the tailnet", "url": f"https://{address}:8080/"})
    status["links"] = links
    return status


def listen(lan, login_container, lan_certificate, appliance_state):
    import grp
    from socketserver import UnixStreamServer

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_GET(self):
            if self.path != "/api/state":
                self.send_error(404)
                return
            upstream = HTTPConnection(login_container, 8099, timeout=10)
            try:
                upstream.request("GET", "/api/state", headers={"Host": f"{lan}:8099"})
                result = status_with_links(read_json(upstream.getresponse()), lan, lan_certificate, appliance_state)
                body = json.dumps(result).encode("utf-8")
            except (OSError, HTTPException, ValueError):
                self.send_error(502)
                return
            finally:
                upstream.close()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    SOCKET.unlink(missing_ok=True)
    with UnixStreamServer(str(SOCKET), Handler) as server:
        os.chown(SOCKET, 0, grp.getgrnam("www-data").gr_gid)
        SOCKET.chmod(0o660)
        server.serve_forever()


if __name__ == "__main__":
    listen(sys.argv[1], sys.argv[2], Path(sys.argv[3]), Path(sys.argv[4]))
