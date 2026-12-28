"""Plan 33 verifier + harness unit tests. Run: python -m unittest discover -s relic-lab/tests"""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(LAB_ROOT))
sys.path.insert(0, str(LAB_ROOT / "tools"))

from verifiers.verify_citation import verify_citation  # noqa: E402
from verifiers.verify_depot_deficit import (  # noqa: E402
    carrier_staging_total, hold_feasible, net_deficit, raw_remaining, runs_needed, verify_depot_deficit,
)
from verifiers.verify_slot_math import expected_for_question, load_slot_fixture, slot_summary, verify_slot_math  # noqa: E402
from verifiers.verify_style import shaped_reward, verify_style  # noqa: E402
from verifiers.verify_tool_call import ALLOWED_RELIC_TOOLS, verify_tool_call  # noqa: E402


class TestDepot(unittest.TestCase):
    def test_arithmetic(self):
        self.assertEqual(raw_remaining(100, 130), 0)
        self.assertEqual(net_deficit(1200, 450, 200), 550)
        self.assertEqual(net_deficit(100, 20, 0, 30), 50)
        self.assertEqual(runs_needed(550, 720), 1)
        self.assertEqual(runs_needed(721, 720), 2)
        self.assertTrue(hold_feasible(64, 64))
        self.assertEqual(carrier_staging_total([[{"name": "Steel", "qty": 10}], [{"symbol": "steel", "qty": 5}]], "steel"), 15)

    def test_reply_scoring(self):
        exp = [{"name": "Steel", "netDeficit": 550}]
        self.assertTrue(verify_depot_deficit("Steel: 550 t net remaining.", exp).passed)
        self.assertTrue(verify_depot_deficit("<think>maybe 900</think>Steel needs 550 t.", exp).passed)
        self.assertFalse(verify_depot_deficit("Steel: 750 t net remaining.", exp).passed)
        self.assertFalse(verify_depot_deficit("Titanium: 550 t.", exp).passed)


class TestSlots(unittest.TestCase):
    def test_fixture_matches_blueprint(self):
        s = slot_summary(load_slot_fixture())
        self.assertEqual((s["total"], s["orbital"], s["surface"], s["built"], s["planned"]), (77, 33, 44, 14, 63))
        self.assertEqual(s["byEra"], {"0": 14, "1": 6, "2": 20, "3": 6, "4": 31})

    def test_questions(self):
        self.assertEqual(expected_for_question({"kind": "era", "era": 4}), 31)
        self.assertTrue(verify_slot_math("The blueprint uses 77 slots.", 77).passed)
        self.assertFalse(verify_slot_math("The blueprint uses 76 slots.", 77, distractors=[76]).passed)


def fence(obj):
    return "Noted.\n\n```json\n" + json.dumps(obj) + "\n```"


class TestTools(unittest.TestCase):
    def test_lockstep_with_runtime(self):
        src = (LAB_ROOT.parent / "src-tauri" / "src" / "ai_core" / "mod.rs").read_text(encoding="utf-8")
        start = src.index("pub const ALLOWED_RELIC_TOOLS")
        block = src[start:src.index("];", start)]
        for tool in ALLOWED_RELIC_TOOLS:
            self.assertIn(f'"{tool}"', block)
        self.assertEqual(len(ALLOWED_RELIC_TOOLS), 10)

    def test_valid_and_invalid(self):
        self.assertTrue(verify_tool_call(fence({"tool": "query_depot_manifest", "args": {"depotName": "X"}}), "query_depot_manifest").passed)
        self.assertTrue(verify_tool_call(fence({"tool": "get_flight_status", "args": {}}), "get_flight_status").passed)
        self.assertFalse(verify_tool_call(fence({"tool": "run_shell", "args": {}})).passed)
        self.assertFalse(verify_tool_call(fence({"tool": "set_map_epoch", "args": {"offsetHours": "3"}})).passed)
        self.assertFalse(verify_tool_call(fence({"tool": "search_lore", "args": {"query": "x"}}), "focus_body").passed)
        self.assertFalse(verify_tool_call("No block here.", "search_lore").passed)
        two = fence({"tool": "get_flight_status", "args": {}}) + "\n" + fence({"tool": "get_flight_status", "args": {}})
        self.assertFalse(verify_tool_call(two).passed)
        self.assertTrue(verify_tool_call("Standing by.", tool_expected=False).passed)
        self.assertFalse(verify_tool_call(fence({"tool": "get_flight_status", "args": {}}), tool_expected=False).passed)


class TestCitationAndStyle(unittest.TestCase):
    CTX = "[CANON_RECORDS]\n[3301 | galnet | public_record | Ref: GalNet 3301-01-05] Guardian Ruins Survey: Text."

    def test_citation(self):
        self.assertTrue(verify_citation("Per Guardian Ruins Survey, the ruins predate us.", self.CTX, expected_refs=["Guardian Ruins Survey"]).passed)
        self.assertFalse(verify_citation("See [Ref: Invented Record 9].", self.CTX).passed)
        self.assertFalse(verify_citation("According to Fandom, ...", self.CTX).passed)

    def test_style_and_reward(self):
        self.assertFalse(verify_style("Great question!").passed)
        self.assertGreater(shaped_reward(1.0, True, True), shaped_reward(0.5, True, True))
        self.assertGreater(shaped_reward(1.0, True, True), shaped_reward(1.0, False, True))


class TestHarness(unittest.TestCase):
    def test_tasks_disjoint_and_deterministic(self):
        import build_verifiable_tasks as b
        rows_a, _ = b.build(120, 33)
        rows_b, _ = b.build(120, 33)
        self.assertEqual(rows_a, rows_b)
        from eval.run_domain_eval import overlap_report, read_jsonl
        dom = read_jsonl(LAB_ROOT / "datasets" / "eval_domain_v1.jsonl")
        self.assertGreaterEqual(len(dom), 40)
        rep = overlap_report(dom)
        self.assertEqual(rep["domainVsLocked"], 0)
        self.assertEqual(rep["domainDuplicates"], 0)
        held = {b.norm_prompt(r["prompt"]) for r in dom}
        self.assertFalse(any(b.norm_prompt(r["prompt"]) in held for r in rows_a))

    def test_memory_block_recall(self):
        from eval.run_domain_eval import memory_block, read_jsonl, score_reply
        for row in read_jsonl(LAB_ROOT / "datasets" / "eval_domain_v1.jsonl"):
            if row["gate"] == "memory_recall":
                self.assertTrue(score_reply(row, "")["passed"], row["id"])
        self.assertEqual(memory_block("nothing relevant", []), "")

    def test_flywheel_reports_real_counts(self):
        import harvest_flywheel_v3 as fw
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            (d / "session-2026-12-20.jsonl").write_text(
                json.dumps({"turnId": "t1", "ts": "2026-12-20T10:00:00Z", "prompt": "Status?", "reply": "All quiet."}) + "\n" +
                json.dumps({"turnId": "t2", "ts": "2026-12-20T11:00:00Z", "prompt": "Plan?", "reply": "Great question!"}) + "\n",
                encoding="utf-8")
            (d / "feedback.jsonl").write_text(
                json.dumps({"turnId": "t1", "rating": "good"}) + "\n" +
                json.dumps({"turnId": "t2", "rating": "off_voice", "idealReply": "The plan holds."}) + "\n",
                encoding="utf-8")
            out = d / "out"
            stats = fw.curate([d], d / "missing.db", out)
            self.assertEqual(stats["turns"], 2)
            self.assertEqual(stats["ratings"], 2)
            self.assertEqual(stats["sft"], 2)
            self.assertEqual(stats["dpo"], 1)
            self.assertIn("Logged turns: `2`", (out / "review_report.md").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
