"""Checks what scripts/usage.py charges.  python3 -m unittest discover -s usage-band/tests"""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timezone

SCRIPTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")
sys.path.insert(0, SCRIPTS)
sys.dont_write_bytecode = True

import usage  # noqa: E402


def row(message_id, model, **tokens):
    return json.dumps(
        {
            "type": "assistant",
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "requestId": f"req-{message_id}",
            "message": {"id": message_id, "model": model, "usage": tokens},
        }
    )


class Prices(unittest.TestCase):
    def test_model_ids(self):
        self.assertEqual(usage.price_of("claude-opus-5-6"), (4.0, 20.0, 0.20))
        self.assertEqual(usage.price_of("us.anthropic.claude-sonnet-5-5"), (2.0, 10.0, 0.10))
        self.assertEqual(usage.price_of("claude-haiku-4-5-20251001"), (1.0, 5.0, 0.10))
        self.assertEqual(usage.price_of("claude-opus-4-20250514"), (15.0, 75.0, 1.50))
        self.assertIsNone(usage.price_of("claude-opus-99"))
        self.assertIsNone(usage.price_of("<synthetic>"))

    def test_haiku_costs_more_over_100k(self):
        self.assertEqual(usage.price_of("claude-haiku-5-5", 100_000), (0.10, 0.50, 0.01))
        self.assertEqual(usage.price_of("claude-haiku-5-5", 100_001), (0.50, 2.50, 0.05))


class Script(unittest.TestCase):
    def test_sums_the_transcripts(self):
        with tempfile.TemporaryDirectory() as home:
            project = os.path.join(home, "projects", "p")
            os.makedirs(project)
            rows = [
                # One response, written twice: counted once.
                row("a", "claude-opus-5-6", input_tokens=1_000_000, output_tokens=10),
                row("a", "claude-opus-5-6", input_tokens=1_000_000, output_tokens=100_000),
                # The cache reads alone put this prompt over Haiku's limit.
                row("b", "claude-haiku-5-5", cache_read_input_tokens=1_000_000),
                row("c", "claude-opus-99", input_tokens=5),
            ]
            with open(os.path.join(project, "s1.jsonl"), "w", encoding="utf-8") as handle:
                handle.write("\n".join(rows) + "\n")
            env = {**os.environ, "CLAUDE_CONFIG_DIR": home, "XDG_CACHE_HOME": home}
            script = os.path.join(SCRIPTS, "usage.py")
            for _ in range(2):  # the second run answers from the cache
                out = subprocess.run(
                    [sys.executable, script, "s1"], env=env, capture_output=True, text=True, check=True
                )
                count = json.loads(out.stdout)
                # $4 input + $2 output, and $0.05 of Haiku cache reads.
                self.assertEqual(count["day"], {"costUsd": 6.05, "requests": 2, "unknown": 1})
                self.assertEqual(count["session"]["requests"], 3)


if __name__ == "__main__":
    unittest.main()
