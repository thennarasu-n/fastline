import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    from race_ai.engine import analyze
except ModuleNotFoundError:
    from engine import analyze


class PulseAIHandler(BaseHTTPRequestHandler):
    def _send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path != "/health":
            self._send_json(404, {"message": "Endpoint not found."})
            return
        self._send_json(200, {"status": "ok", "engine": "local-rule-engine"})

    def do_POST(self):
        if self.path != "/analyze":
            self._send_json(404, {"message": "Endpoint not found."})
            return

        content_length = self.headers.get("Content-Length")
        if not content_length or not content_length.isdigit() or int(content_length) > 16384:
            self._send_json(400, {"message": "Request body is missing or too large."})
            return

        try:
            payload = json.loads(self.rfile.read(int(content_length)))
            result = analyze(payload.get("question"), payload.get("telemetry"))
        except (json.JSONDecodeError, UnicodeDecodeError, AttributeError, ValueError) as error:
            self._send_json(400, {"message": str(error) or "Request body must be valid JSON."})
            return

        self._send_json(200, result)

    def log_message(self, format_string, *args):
        print(f"PulseAI: {format_string % args}")


if __name__ == "__main__":
    print("PulseAI local rule engine listening on http://127.0.0.1:8001")
    ThreadingHTTPServer(("127.0.0.1", 8001), PulseAIHandler).serve_forever()
