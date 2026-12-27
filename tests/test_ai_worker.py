import unittest
from types import SimpleNamespace

from scripts.ai_worker import result_payload


class AiWorkerTests(unittest.TestCase):
    def test_result_payload_contains_only_cue_relevant_analysis(self):
        result = SimpleNamespace(
            path="/private/music/track.mp3",
            bpm=120,
            downbeats=[0.0, 2.0],
            segments=[
                SimpleNamespace(start=0.0, end=20.0, label="intro"),
                SimpleNamespace(start=20.0, end=40.0, label="chorus"),
            ],
        )

        payload = result_payload(result)

        self.assertEqual(payload["bpm"], 120.0)
        self.assertEqual(payload["downbeats"], [0.0, 2.0])
        self.assertEqual(payload["segments"][1]["label"], "chorus")
        self.assertNotIn("path", payload)

    def test_result_payload_rejects_invalid_model_sections(self):
        result = SimpleNamespace(
            bpm=120,
            downbeats=[],
            segments=[SimpleNamespace(start=10.0, end=5.0, label="verse")],
        )

        with self.assertRaisesRegex(ValueError, "valid labeled sections"):
            result_payload(result)


if __name__ == "__main__":
    unittest.main()
