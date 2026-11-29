"""Servidor local limitado aos arquivos públicos, sem acesso ao restante da pasta."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from base64 import b64encode
from hmac import compare_digest
import json
import os
from pathlib import Path
import sqlite3
import ssl
import subprocess
import sys
from threading import Thread
from time import sleep
from urllib.parse import parse_qs, unquote, urlsplit

import vectoros_db

ROOT = Path(__file__).resolve().parent
ALLOWED = {'index.html', 'styles.css', 'appearance.js', 'app.js', 'today.js', 'projects.js', 'offline-queue.js', 'manifest.webmanifest', 'sw.js', 'vectoros-icon.png', 'vectoros-icon-large.png'}
LOCAL_PORT = int(os.environ.get('CALENDAR_LOCAL_PORT', '8765'))
ALLOWED.update({'geist.woff2', 'geist-mono.woff2', 'geist-OFL.txt', 'workspace.js'})
LOCAL_HOSTS = {f'127.0.0.1:{LOCAL_PORT}', f'localhost:{LOCAL_PORT}'}


def backup_periodically():
    while True:
        subprocess.run([sys.executable, str(ROOT / 'vectoros_db.py'), 'backup'], check=False)
        sleep(24 * 60 * 60)

class Handler(SimpleHTTPRequestHandler):
    def parse_request(self):
        if not super().parse_request():
            return False
        if not getattr(self.server, 'lan_host', None):
            return True
        if self.headers.get('Host') != self.server.lan_host:
            self.send_error(421)
            return False
        supplied = self.headers.get('Authorization', '')
        if not supplied.isascii() or not compare_digest(supplied, self.server.lan_authorization):
            self.send_response(401)
            self.send_header('WWW-Authenticate', 'Basic realm="Calendario local", charset="UTF-8"')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', '0')
            self.end_headers()
            return False
        return True

    def snapshot_reply(self, status, body=b''):
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def snapshot_allowed(self):
        host = self.headers.get('Host')
        lan_host = getattr(self.server, 'lan_host', None)
        scheme = 'https' if lan_host else 'http'
        return (os.environ.get('CALENDAR_DATA') and host in ({lan_host} if lan_host else LOCAL_HOSTS)
                and (not lan_host or urlsplit(self.path).path == '/api/local-items')
                and self.headers.get('X-Calendar-Local') == '1'
                and self.headers.get('Origin', f'{scheme}://{host}') == f'{scheme}://{host}')

    def do_POST(self):
        if self.path == '/api/local-items':
            if not self.snapshot_allowed():
                self.snapshot_reply(404)
                return
            try:
                raw = self.read_json_body(32 * 1024)
                status, result = vectoros_db.record_item_change(json.loads(raw))
                self.snapshot_reply(status, json.dumps(result).encode('utf-8'))
            except (ValueError, TimeoutError):
                self.snapshot_reply(400)
            except (sqlite3.Error, OSError):
                self.snapshot_reply(503)
            return
        if self.path != '/api/local-snapshot' or not self.snapshot_allowed():
            self.snapshot_reply(404)
            return
        try:
            body = vectoros_db.load_snapshot(self.read_json_body(vectoros_db.LIMIT))
            if not json.loads(body)['storage']:
                raise ValueError('Empty snapshot')
            vectoros_db.save_live_snapshot(body)
        except (ValueError, TimeoutError):
            self.snapshot_reply(400)
        except (sqlite3.Error, OSError):
            self.snapshot_reply(503)
        else:
            self.snapshot_reply(204)

    def read_json_body(self, limit):
        size = int(self.headers.get('Content-Length', '0'))
        if not 0 < size <= limit or self.headers.get_content_type() != 'application/json':
            raise ValueError('Invalid request')
        self.connection.settimeout(10)
        raw = self.rfile.read(size)
        if len(raw) != size:
            raise ValueError('Incomplete body')
        return raw

    def do_GET(self):
        target = urlsplit(self.path)
        if target.path == '/api/local-items':
            if not self.snapshot_allowed():
                self.snapshot_reply(404)
                return
            try:
                params = parse_qs(target.query, keep_blank_values=True, strict_parsing=True, max_num_fields=1)
                if params and set(params) != {'after'}:
                    raise ValueError('Invalid query')
                result = vectoros_db.read_item_changes(int(params.get('after', ['0'])[0]))
                self.snapshot_reply(200, json.dumps(result).encode('utf-8'))
            except ValueError:
                self.snapshot_reply(400)
            except (sqlite3.Error, OSError):
                self.snapshot_reply(503)
            return
        if self.path == '/api/local-snapshot':
            if not self.snapshot_allowed():
                self.snapshot_reply(404)
                return
            try:
                body = vectoros_db.read_live_snapshot()
            except (sqlite3.Error, OSError):
                self.snapshot_reply(503)
            else:
                if body:
                    self.snapshot_reply(200, body.encode('utf-8'))
                else:
                    self.snapshot_reply(404)
            return
        path = unquote(urlsplit(self.path).path).lstrip('/') or 'index.html'
        if path == 'healthz':
            self.send_response(200)
            self.send_header('Content-Type', 'text/plain; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(b'calendario-ok')
            return
        if path not in ALLOWED:
            self.send_error(404)
            return
        super().do_GET()
    def do_HEAD(self):
        path = unquote(urlsplit(self.path).path).lstrip('/') or 'index.html'
        if path not in ALLOWED:
            self.send_error(404)
            return
        super().do_HEAD()
    def translate_path(self, path):
        name = unquote(urlsplit(path).path).lstrip('/') or 'index.html'
        return str(ROOT / name)


class LanServer(ThreadingHTTPServer):
    def process_request_thread(self, request, client_address):
        request.settimeout(10)
        try:
            request = self.tls.wrap_socket(request, server_side=True)
        except OSError:
            request.close()
            return
        super().process_request_thread(request, client_address)


def start_lan(host):
    config = Path('/lan-local')
    secret = (config / 'senha.txt').read_text(encoding='utf-8-sig').strip()
    if len(secret) < 24 or not secret.isascii() or not secret.isalnum():
        raise ValueError('Use uma senha alfanumérica aleatória de pelo menos 24 caracteres.')
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.minimum_version = ssl.TLSVersion.TLSv1_2
    tls.load_cert_chain(config / 'cert.pem', config / 'key.pem')
    server = LanServer(('0.0.0.0', 8443), Handler)
    server.tls = tls
    server.lan_host = host
    server.lan_authorization = 'Basic ' + b64encode(f'calendario:{secret}'.encode('ascii')).decode('ascii')
    Thread(target=server.serve_forever, daemon=True).start()


if __name__ == '__main__':
    if lan_host := os.environ.get('CALENDAR_LAN_HOST'):
        start_lan(lan_host)
    if os.environ.get('CALENDAR_DATA'):
        Thread(target=backup_periodically, daemon=True).start()
    print('http://127.0.0.1:8765', flush=True)
    ThreadingHTTPServer((os.environ.get('CALENDAR_BIND', '127.0.0.1'), 8765), Handler).serve_forever()
