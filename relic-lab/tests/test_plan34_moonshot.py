"""Plan 34 moonshot lab tests. Run: python -m unittest discover -s relic-lab/tests"""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(LAB_ROOT))
sys.path.insert(0, str(LAB_ROOT / "scripts"))
sys.path.insert(0, str(LAB_ROOT / "eval"))
sys.path.insert(0, str(LAB_ROOT / "train"))

import self_play_proposer as sp  # noqa: E402
import bench_cockpit_speed as bench  # noqa: E402
import micro_lora_manifest as mlm  # noqa: E402


class TestSelfPlay(unittest.TestCase):
    def test_template_proposals_filter_and_verify(self):
        proposals = sp.template_proposals(count=60)
        kept, rejected = sp.filter_puzzles(proposals + proposals[:3])
        self.assertGreater(len(kept), 20)
        self.assertTrue(any(r["reject"] == "duplicate" for r in rejected))
        result = sp.harvest(kept)
        self.assertEqual(result["stats"]["verified"], len(kept))
        self.assertEqual(result["stats"]["failed"], 0)

    def test_malformed_proposals_rejected(self):
        bad = [
            {"kind": "depot_deficit", "specialty": "colony", "params": {"name": "Steel", "required": -1, "delivered": 0, "staged": 0, "hold": 10}, "question": "?"},
            {"kind": "tool_call", "specialty": "tools", "params": {"tool": "launch_missile", "args": {}}, "question": "?"},
            {"kind": "tool_call", "specialty": "tools", "params": {"tool": "focus_body", "args": {"wrong": "x"}}, "question": "?"},
            {"kind": "slot_math", "specialty": "colony", "params": {"question": {"kind": "nonsense"}}, "question": "?"},
            {"kind": "poem", "specialty": "lore", "params": {}, "question": "?"},
        ]
        kept, rejected = sp.filter_puzzles(bad)
        self.assertEqual(kept, [])
        self.assertEqual(len(rejected), 5)

    def test_wrong_solution_becomes_dpo_pair(self):
        pz = {"kind": "depot_deficit", "specialty": "colony", "difficulty": "medium", "fingerprint": "x",
              "params": {"name": "Steel", "required": 1200, "delivered": 450, "staged": 200, "hold": 720},
              "question": "How much Steel is still needed?"}
        result = sp.harvest([pz], solver=lambda p: "Steel: 999 t net remaining.")
        self.assertEqual(result["stats"]["failed"], 1)
        self.assertEqual(len(result["dpo"]), 1)
        self.assertIn("550", result["dpo"][0]["chosen"])

    def test_parse_nadir_proposals(self):
        text = 'Here you go: [{"kind": "slot_math", "params": {"question": {"kind": "total"}}}] done'
        self.assertEqual(len(sp.parse_nadir_proposals(text)), 1)
        self.assertEqual(sp.parse_nadir_proposals("no json"), [])


class TestBench(unittest.TestCase):
    def test_adoption_rule(self):
        base = [{"latencyMs": 1000 + i, "output": f"a{i}"} for i in range(30)]
        faster = [{**r, "latencyMs": r["latencyMs"] * 0.7} for r in base]
        self.assertTrue(bench.decide_adoption(base, faster)["adopt"])
        self.assertFalse(bench.decide_adoption(base, [{**r, "latencyMs": r["latencyMs"] * 1.2} for r in base])["adopt"])
        changed = [dict(r) for r in faster]
        changed[2]["output"] = "other"
        self.assertFalse(bench.decide_adoption(base, changed)["adopt"])
        self.assertFalse(bench.decide_adoption(base[:5], faster[:5])["adopt"])

    def test_thirty_prompts(self):
        self.assertEqual(len(bench.representative_prompts(30)), 30)


class TestManifest(unittest.TestCase):
    def test_register_starts_unapproved_and_records_sha(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "colony.gguf"
            f.write_bytes(b"adapter")
            entry = mlm.build_entry("colony", f, "BASE", 8)
            self.assertFalse(entry["approved"])
            self.assertEqual(entry["sha256"], mlm.sha256_of_file(f))
            self.assertEqual(entry["baseModelSha256"], "base")
            manifest = Path(d) / "manifest.json"
            mlm.upsert_manifest(manifest, entry)
            data = mlm.upsert_manifest(manifest, {**entry, "rank": 16})
            self.assertEqual(len(data["adapters"]), 1)
            self.assertEqual(json.loads(manifest.read_text())["adapters"][0]["rank"], 16)
            with self.assertRaises(ValueError):
                mlm.build_entry("colony", f, "base", 64)


if __name__ == "__main__":
    unittest.main()
