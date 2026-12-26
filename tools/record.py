"""Records the spoken numbers in a real voice. Everything stays on this computer.

    python tools/record.py      then open http://localhost:8126
"""
import argparse, json, pathlib, re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from words import words

here = pathlib.Path(__file__).resolve().parent
options = argparse.ArgumentParser()
options.add_argument("--port", type=int, default=8126)
options.add_argument("--folder", type=pathlib.Path, default=here / "recordings")
options = options.parse_args()
options.folder.mkdir(parents=True, exist_ok=True)
KEYS = {key for key, _ in words("ar")}


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body=b"", kind="text/plain"):
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def local(self):   # refuses other sites that point a name at this computer
        return self.headers.get("Host") in (f"localhost:{options.port}", f"127.0.0.1:{options.port}")

    def do_GET(self):
        clip = re.fullmatch(r"/clip/([a-z]\d{0,2})(\?.*)?", self.path)
        if not self.local():
            self.reply(403)
        elif self.path.split("?")[0] == "/":
            self.reply(200, (here / "record.html").read_bytes(), "text/html; charset=utf-8")
        elif self.path == "/words":
            done = [key for key in KEYS if (options.folder / f"{key}.wav").exists()]
            self.reply(200, json.dumps({"words": words("ar"), "done": done}).encode(), "application/json")
        elif clip and clip[1] in KEYS and (options.folder / f"{clip[1]}.wav").exists():
            self.reply(200, (options.folder / f"{clip[1]}.wav").read_bytes(), "audio/wav")
        else:
            self.reply(404)

    def do_PUT(self):
        key, size = self.path.removeprefix("/clip/"), int(self.headers.get("Content-Length") or 0)
        if not self.local() or key not in KEYS or not 0 < size < 2_000_000:
            return self.reply(400)
        body = self.rfile.read(size)
        if body[:4] != b"RIFF":
            return self.reply(400)
        (options.folder / f"{key}.wav").write_bytes(body)
        self.reply(200)

    def log_message(self, *_):
        pass


print(f"http://localhost:{options.port}", flush=True)
ThreadingHTTPServer(("127.0.0.1", options.port), Handler).serve_forever()
