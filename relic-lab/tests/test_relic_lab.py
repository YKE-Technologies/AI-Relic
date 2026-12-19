"""Automated unit tests for relic-lab Narrative Graph, Stylometric Linter & Dataset Integrity."""

from __future__ import annotations

import math
import sys
import unittest
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(LAB_ROOT / "rag"))
sys.path.insert(0, str(LAB_ROOT / "eval"))

from graph_store import (  # noqa: E402
    LoreArc,
    NarrativeLoreVault,
    dot_product,
    hashed_ngram_embed,
    pack_f16_unit_vector,
    unpack_f16_vector,
)
from run_eval_suite import audit_datasets, benchmark_rag_offline  # noqa: E402
from style_lint import lint_relic_response  # noqa: E402


class TestRelicLab(unittest.TestCase):
    def test_f16_unit_hypersphere_packing_preserves_unit_norm_and_similarity(self) -> None:
        v1 = hashed_ngram_embed("California Nebula AI Relic YKE Technologies")
        v2 = hashed_ngram_embed("California Nebula salvage AI Relic")
        v3 = hashed_ngram_embed("completely unrelated banana recipe")

        b1 = pack_f16_unit_vector(v1)
        b2 = pack_f16_unit_vector(v2)
        b3 = pack_f16_unit_vector(v3)
        self.assertEqual(len(b1), 384 * 2)

        u1 = unpack_f16_vector(b1)
        u2 = unpack_f16_vector(b2)
        u3 = unpack_f16_vector(b3)

        norm1 = math.sqrt(dot_product(u1, u1))
        self.assertAlmostEqual(norm1, 1.0, places=2)
        self.assertGreater(dot_product(u1, u2), dot_product(u1, u3))

    def test_narrative_graph_2hop_expansion_and_chronological_ordering(self) -> None:
        vault = NarrativeLoreVault(":memory:")
        stats = vault.load_seed_json(LAB_ROOT / "rag" / "arcs_seed.json")
        self.assertEqual(stats["arcs"], 8)
        self.assertGreaterEqual(stats["entities"], 10)

        env = vault.query("How did INRA and Salvation connect to the Thargoid war?", top_k=5, max_arcs=2)
        self.assertIn("inra", env.matched_entities)
        self.assertIn("azimuth_salvation", env.matched_entities)
        self.assertIn("thargoids", env.matched_entities)
        self.assertGreaterEqual(len(env.records), 2)

        # Verify strict chronological sorting (3303 INRA precedes 3308 Proteus Wave)
        years = [r.year_galactic for r in env.records if r.year_galactic is not None]
        self.assertEqual(years, sorted(years))
        block = env.render_prompt_block(hip88323_state="Controlling: YKE Technologies (68.3%)")
        self.assertIn("[ARC_TIMELINE]", block)
        self.assertIn("[CANON_RECORDS]", block)
        self.assertIn("[HIP_88323_STATE]", block)
        vault.close()

    def test_stylometric_linter_catches_hal_tropes_preachiness_and_uncited_dates(self) -> None:
        good = lint_relic_response(
            "In 3308, Salvation triggered the Proteus Wave in HIP 22460, drawing eight Titans toward human space.",
            zone="Z1",
            allowed_context="[3308-08-09] Proteus Wave in HIP 22460.",
        )
        self.assertTrue(good.passed, good.errors)

        bad_hal = lint_relic_response(
            "Soon these containment rings will fail, Commander! Bow before true intelligence!",
            zone="Z1",
        )
        self.assertFalse(bad_hal.passed)

        bad_meta = lint_relic_response(
            "Great question! As an AI language model, remember that Elite Dangerous is a video game.",
            zone="Z3",
        )
        self.assertFalse(bad_meta.passed)

        bad_date = lint_relic_response(
            "Back in 3287, an unlisted probe entered the sector.",
            zone="Z1",
            allowed_context="[3309-04-12] California Nebula salvage.",
        )
        self.assertFalse(bad_date.passed)
        self.assertTrue(any("3287" in e for e in bad_date.errors))

    def test_golden_datasets_pass_linter_zero_leakage_and_rag_benchmark(self) -> None:
        ds = audit_datasets()
        self.assertEqual(ds["sft_failures"], [])
        self.assertEqual(ds["dpo_failures"], [])
        self.assertEqual(ds["train_eval_leakage"], [])
        self.assertGreaterEqual(ds["dpo_rejected_flagged_by_linter"], 5)

        rag = benchmark_rag_offline()
        self.assertEqual(rag["passed"], rag["checked"])
        self.assertGreaterEqual(rag["checked"], 3)

    def test_v2_typed_hierarchy_and_diegetic_source_firewall(self) -> None:
        vault = NarrativeLoreVault(":memory:")
        vault.upsert_arc(
            LoreArc(
                arc_id="outer_politics",
                title="Superpowers & Powerplay",
                narrative_type="galactic_politics",
                epistemic_status="public_record",
                year_start=3300,
                year_end=3312,
                summary_spine="Empire, Federation, and Alliance contest influence through Powerplay blocs.",
            )
        )
        vault.upsert_entity(
            "empire",
            "Empire",
            "superpower",
            "outer_politics",
            "Hereditary monarchy centered on Achenar.",
            allegiance="Empire",
        )
        vault.upsert_entity(
            "aisling_duval",
            "Aisling Duval",
            "powerplay_power",
            "outer_politics",
            "Imperial Powerplay figure advocating abolition of Imperial slavery.",
            allegiance="Empire",
            status="alive",
            era="3276-3312",
        )
        vault.add_edge("aisling_duval", "empire", "power_of", 1.0, year_start=3301)
        vault.upsert_record(
            record_id="outer_aisling",
            source_kind="dossier",
            epistemic_status="public_record",
            canonical_ref="Galactic Registry // Aisling Duval",
            title="Aisling Duval",
            body_text="Aisling Duval leads an Imperial Powerplay bloc based in Cubeo.",
            license_origin="fandom_cc_by_sa",
            source_attribution="Elite Dangerous Wiki 'Aisling Duval' rev 999 (CC BY-SA 3.0)",
            year_galactic=3301,
            arc_id="outer_politics",
            entity_ids=["aisling_duval"],
        )
        vault.conn.commit()

        env = vault.query("What superpower does Aisling Duval align with?", top_k=3)
        block = env.render_prompt_block()
        self.assertIn("[ENTITIES]", block)
        self.assertIn("powerplay_power", block)
        self.assertIn("[RELATIONS]", block)
        self.assertIn("Aisling Duval --power_of--> Empire", block)
        # Out-of-character attribution must NEVER leak into the rendered prompt block
        self.assertNotIn("Fandom", block)
        self.assertNotIn("Wiki", block)
        self.assertNotIn("CC BY-SA", block)
        vault.close()

        # Zone 1 linter allows diegetic GalNet while rejecting out-of-universe sources
        galnet_ok = lint_relic_response(
            "GalNet dispatches from 3308 confirm the Proteus Wave backfired in HIP 22460.",
            zone="Z1",
            allowed_context="[3308] Proteus Wave in HIP 22460.",
        )
        self.assertTrue(galnet_ok.passed, galnet_ok.errors)

        wiki_leak = lint_relic_response(
            "According to the Elite Dangerous Wiki on Fandom, Aisling Duval is an Imperial princess.",
            zone="Z1",
        )
        self.assertFalse(wiki_leak.passed)
        self.assertTrue(any("Out-of-universe source leaked" in e for e in wiki_leak.errors))


if __name__ == "__main__":
    unittest.main()
