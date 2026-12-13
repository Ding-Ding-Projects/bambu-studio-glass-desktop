import importlib.util
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import ssl
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread
import unittest


source = Path(__file__).resolve().parents[1] / "guest" / "network-status.py"
spec = importlib.util.spec_from_file_location("network_status", source)
network_status = importlib.util.module_from_spec(spec)
spec.loader.exec_module(network_status)


class NetworkStatusTest(unittest.TestCase):
    def test_links_require_joined_status_and_successful_probes(self):
        with TemporaryDirectory() as directory:
            state = Path(directory)
            pair = state / "tailnet-100.75.8.4" / "generation.abcdefgh"
            (state / "tailnet-live").write_text(f"100.75.8.4\n{pair}\n")
            legacy = {"links": [{"url": "http://100.75.8.4:8080/"}]}
            for stage in ("waiting", "failed", "ready"):
                result = network_status.status_with_links({**legacy, "stage": stage}, "10.0.2.15", state, state)
                self.assertNotIn("links", result)

            status = {**legacy, "stage": "joined", "address": "100.75.8.4"}
            result = network_status.status_with_links(
                status.copy(), "10.0.2.15", state / "lan.pem", state, lambda address, cert: address == "10.0.2.15"
            )
            self.assertEqual([link["url"] for link in result["links"]], ["https://10.0.2.15:8080/"])
            result = network_status.status_with_links(
                {**status, "address": "100.75.8.5"}, "10.0.2.15", state / "lan.pem", state, lambda address, cert: True
            )
            self.assertEqual([link["url"] for link in result["links"]], ["https://10.0.2.15:8080/"])
            expected_cert = pair / "cert.pem"
            result = network_status.status_with_links(
                status.copy(), "10.0.2.15", state / "lan.pem", state, lambda address, cert: cert == expected_cert
            )
            self.assertEqual([link["url"] for link in result["links"]], ["https://100.75.8.4:8080/"])
            (state / "tailnet-live").write_text(f"100.75.8.4\n{state / 'custom'}\n")
            result = network_status.status_with_links(
                status.copy(), "10.0.2.15", state / "lan.pem", state, lambda address, cert: True
            )
            self.assertEqual([link["url"] for link in result["links"]], ["https://10.0.2.15:8080/"])

    def test_probe_checks_hostname_certificate_and_health(self):
        class Health(BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path != "/healthz":
                    self.send_error(404)
                    return
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b'{"status":"ok"}')

            def log_message(self, *_args):
                pass

        with TemporaryDirectory() as directory:
            fixture = Path(directory)

            def issue(name):
                cert = fixture / f"{name}.pem"
                key = fixture / f"{name}.key"
                subprocess.run(
                    ["openssl", "req", "-x509", "-newkey", "rsa:2048", "-sha256", "-nodes", "-days", "1",
                     "-subj", "/CN=Health fixture", "-addext", "subjectAltName=IP:127.0.0.1",
                     "-keyout", key, "-out", cert],
                    check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                )
                return cert, key

            cert, key = issue("expected")
            other, _ = issue("other")
            chain = fixture / "trusted-certs.pem"
            chain.write_bytes(other.read_bytes() + cert.read_bytes())
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.load_cert_chain(cert, key)
            with HTTPServer(("127.0.0.1", 0), Health) as server:
                server.socket = context.wrap_socket(server.socket, server_side=True)
                thread = Thread(target=server.serve_forever)
                thread.start()
                try:
                    port = server.server_address[1]
                    self.assertTrue(network_status.verify_https("127.0.0.1", cert, port))
                    self.assertFalse(network_status.verify_https("localhost", cert, port))
                    self.assertFalse(network_status.verify_https("127.0.0.1", other, port))
                    self.assertFalse(network_status.verify_https("127.0.0.1", chain, port))
                finally:
                    server.shutdown()
                    thread.join()


if __name__ == "__main__":
    unittest.main()
