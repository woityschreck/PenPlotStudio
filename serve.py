"""Local static server for PenPlot Studio (no caching, so edits show up on reload).

Also relays two OctoPrint calls, because the browser may not call OctoPrint directly (CORS):
  GET  /octoprint/version   headers X-Octo-Url, X-Api-Key            -> {url}/api/version
  POST /octoprint/upload    headers X-Octo-Url, X-Api-Key, X-Filename, X-Print (0/1), body = G-code
                                                                      -> {url}/api/files/local (multipart)
The API key is only passed through, never stored here.
"""
import functools
import http.server
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid


def octo_base(url):
    u = urllib.parse.urlparse((url or '').strip())
    if u.scheme not in ('http', 'https') or not u.netloc:
        raise ValueError('OctoPrint URL must start with http:// or https://')
    return f'{u.scheme}://{u.netloc}{u.path.rstrip("/")}'


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass

    # ---- OctoPrint relay ----
    def _reply(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _relay(self, req):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                text = r.read().decode('utf-8', 'replace')
                self._reply(200, {'ok': True, 'status': r.status, 'body': text[:2000]})
        except urllib.error.HTTPError as e:
            self._reply(200, {'ok': False, 'status': e.code, 'body': e.read().decode('utf-8', 'replace')[:2000]})
        except Exception as e:  # network errors, bad URL …
            self._reply(200, {'ok': False, 'status': 0, 'body': str(e)})

    def do_GET(self):
        if self.path.startswith('/octoprint/version'):
            try:
                base = octo_base(self.headers.get('X-Octo-Url'))
            except ValueError as e:
                return self._reply(200, {'ok': False, 'status': 0, 'body': str(e)})
            req = urllib.request.Request(base + '/api/version', headers={'X-Api-Key': self.headers.get('X-Api-Key', '')})
            return self._relay(req)
        return super().do_GET()

    def do_POST(self):
        if not self.path.startswith('/octoprint/upload'):
            return self._reply(404, {'ok': False, 'status': 404, 'body': 'unknown endpoint'})
        try:
            base = octo_base(self.headers.get('X-Octo-Url'))
        except ValueError as e:
            return self._reply(200, {'ok': False, 'status': 0, 'body': str(e)})
        data = self.rfile.read(int(self.headers.get('Content-Length', 0)))
        name = os.path.basename(self.headers.get('X-Filename', 'penplot.gcode')) or 'penplot.gcode'
        start = self.headers.get('X-Print') == '1'
        boundary = uuid.uuid4().hex
        parts = [
            f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\n'
            f'Content-Type: application/octet-stream\r\n\r\n'.encode() + data + b'\r\n',
            f'--{boundary}\r\nContent-Disposition: form-data; name="select"\r\n\r\n{"true" if start else "false"}\r\n'.encode(),
            f'--{boundary}\r\nContent-Disposition: form-data; name="print"\r\n\r\n{"true" if start else "false"}\r\n'.encode(),
            f'--{boundary}--\r\n'.encode(),
        ]
        req = urllib.request.Request(base + '/api/files/local', data=b''.join(parts), method='POST', headers={
            'X-Api-Key': self.headers.get('X-Api-Key', ''),
            'Content-Type': f'multipart/form-data; boundary={boundary}',
        })
        return self._relay(req)


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    port = int(args[0]) if args else 5180
    root = os.path.dirname(os.path.abspath(__file__))
    handler = functools.partial(NoCacheHandler, directory=root)
    url = f"http://127.0.0.1:{port}/"
    # No address reuse: on Windows it would let a second copy start silently on a port that is already in use.
    http.server.ThreadingHTTPServer.allow_reuse_address = False
    try:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)   # bind first, so the browser never sees an error page
    except OSError:
        print(f"Port {port} is already in use - PenPlot Studio is probably running already: {url}")
        if "--open" in sys.argv:
            import webbrowser
            webbrowser.open(url)
        sys.exit(2)
    print(f"\n  PenPlot Studio is running at {url}\n  Keep this window open while you work. Close it to stop PenPlot Studio.\n", flush=True)
    if "--open" in sys.argv:
        import webbrowser
        webbrowser.open(url)
    server.serve_forever()
