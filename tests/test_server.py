import http.client
import json
import threading
import unittest
from pathlib import Path
from subprocess import CompletedProcess
from unittest.mock import MagicMock, patch

from scripts import serve


class LocalAiServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.status_patch = patch(
            "scripts.serve.local_ai_status",
            return_value={"available": True, "message": "ready"},
        )
        cls.status_patch.start()
        cls.server = serve.ThreadingHTTPServer(("127.0.0.1", 0), serve.CuePilotHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.port = cls.server.server_port

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()
        cls.status_patch.stop()

    def request(self, method, path, body=None, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port)
        connection.request(method, path, body=body, headers=headers or {})
        response = connection.getresponse()
        payload = response.read()
        connection.close()
        return response.status, payload

    def test_status_endpoint_reports_local_model_readiness(self):
        status, payload = self.request("GET", "/api/ai-status")
        self.assertEqual(status, 200)
        self.assertTrue(json.loads(payload)["available"])

    def test_analysis_requires_same_origin(self):
        status, payload = self.request(
            "POST",
            "/api/ai-analyze",
            body=b"audio",
            headers={"Origin": "https://example.com"},
        )
        self.assertEqual(status, 403)
        self.assertIn(b"this Mac", payload)

    def test_valid_audio_is_passed_to_worker_and_temporary_copy_is_removed(self):
        audio = b"local synthetic audio"
        captured_path = []

        def fake_run(command, **_kwargs):
            audio_path = Path(command[-1])
            captured_path.append(audio_path)
            self.assertEqual(audio_path.read_bytes(), audio)
            result = {"bpm": 120, "downbeats": [0], "segments": []}
            return CompletedProcess(command, 0, stdout=json.dumps(result), stderr="")

        with patch("scripts.serve.subprocess.run", side_effect=fake_run):
            status, payload = self.request(
                "POST",
                "/api/ai-analyze",
                body=audio,
                headers={
                    "Origin": f"http://127.0.0.1:{self.port}",
                    "X-Audio-Filename": "track.wav",
                    "Content-Type": "audio/wav",
                },
            )

        self.assertEqual(status, 200)
        self.assertEqual(json.loads(payload)["bpm"], 120)
        self.assertEqual(len(captured_path), 1)
        self.assertFalse(captured_path[0].exists())

    def test_unsupported_audio_format_is_rejected(self):
        status, payload = self.request(
            "POST",
            "/api/ai-analyze",
            body=b"not audio",
            headers={
                "Origin": f"http://127.0.0.1:{self.port}",
                "X-Audio-Filename": "track.aiff",
            },
        )
        self.assertEqual(status, 415)
        self.assertIn(b"supports these audio extensions", payload)

    def test_ctrl_c_stops_server_without_traceback(self):
        server = MagicMock()
        server.serve_forever.side_effect = KeyboardInterrupt

        with patch("scripts.serve.ThreadingHTTPServer", return_value=server), patch(
            "sys.argv", ["serve.py"]
        ):
            with patch("builtins.print"):
                serve.main()

        server.server_close.assert_called_once_with()


if __name__ == "__main__":
    unittest.main()
