#!/usr/bin/env python3
"""One-command local development server for the site.

Regenerates public/tree-content.json on startup and automatically on every
request to /tree-content.json, while disabling browser caching so local edits
show up immediately on refresh.
"""

import argparse
import functools
import importlib.util
import os
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPTS_DIR)


def _load_scanner():
    path = os.path.join(SCRIPTS_DIR, 'scan-ressources.py')
    spec = importlib.util.spec_from_file_location('scan_ressources', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main(argv=None):
    parser = argparse.ArgumentParser(description='Serve the site locally with automatic tree updates.')
    parser.add_argument('--dir', default=os.path.join(REPO_ROOT, 'public'), help='Directory to serve (default: public)')
    parser.add_argument('--host', default='127.0.0.1', help='Host to bind (default: 127.0.0.1)')
    parser.add_argument('--port', type=int, default=8000, help='Port to bind (default: 8000)')
    args = parser.parse_args(argv)

    root = os.path.abspath(args.dir)
    scanner = _load_scanner()
    lock = threading.Lock()

    scanner.build_tree(root)

    class DevHandler(SimpleHTTPRequestHandler):
        def end_headers(self):
            self.send_header('Cache-Control', 'no-store')
            super().end_headers()

        def do_GET(self):
            if urlsplit(self.path).path == '/tree-content.json':
                with lock:
                    scanner.build_tree(root)
            super().do_GET()

    handler = functools.partial(DevHandler, directory=root)
    server = ThreadingHTTPServer((args.host, args.port), handler)
    print(f'Serving {root} at http://{args.host}:{args.port} (Ctrl+C to stop)')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nStopped.')
    finally:
        server.server_close()
    return 0


if __name__ == '__main__':
    sys.exit(main())
