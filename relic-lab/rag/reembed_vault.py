"""Re-embeds all records in a Narrative Lore Vault SQLite DB with BAAI/bge-small-en-v1.5 (384-dim f16).

Also benchmarks exact CPU query latency (p50/p95) and records the embedder metadata in `vault_meta`.
"""

from __future__ import annotations

import argparse
import sqlite3
import sys
import time
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parents[1]
if str(LAB_ROOT) not in sys.path:
    sys.path.insert(0, str(LAB_ROOT))

from rag.graph_store import NarrativeLoreVault, pack_f16_unit_vector


def main() -> None:
    parser = argparse.ArgumentParser(description="Dense-embed SQLite Lore Vault with bge-small-en-v1.5")
    parser.add_argument("--db", default="relic-lab/work/relic_lore_v1.sqlite")
    parser.add_argument("--model", default="BAAI/bge-small-en-v1.5")
    parser.add_argument("--device", default="cpu", help="cpu or cuda")
    args = parser.parse_args()

    from sentence_transformers import SentenceTransformer

    t0 = time.perf_counter()
    model = SentenceTransformer(args.model, device=args.device)
    print(f"Loaded {args.model} on {args.device} in {time.perf_counter() - t0:.2f}s")

    conn = sqlite3.connect(args.db)
    conn.row_factory = sqlite3.Row
    rows = conn.execute(
        "SELECT record_id, canonical_ref, title, body_text FROM lore_records ORDER BY record_id"
    ).fetchall()
    texts = [f"{r['title']} {r['canonical_ref']} {r['body_text']}" for r in rows]

    t1 = time.perf_counter()
    vecs = model.encode(texts, batch_size=64, normalize_embeddings=True, show_progress_bar=False)
    print(f"Encoded {len(texts)} records in {time.perf_counter() - t1:.2f}s (dim={len(vecs[0])})")

    for r, vec in zip(rows, vecs):
        blob = pack_f16_unit_vector(vec.tolist())
        conn.execute(
            "UPDATE lore_records SET embedding_f16 = ? WHERE record_id = ?",
            (blob, r["record_id"]),
        )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS vault_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
    )
    conn.execute(
        "INSERT INTO vault_meta(key, value) VALUES('embedder', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (args.model,),
    )
    conn.execute(
        "INSERT INTO vault_meta(key, value) VALUES('embed_dim', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (str(len(vecs[0])),),
    )
    conn.commit()
    conn.close()

    # Latency benchmark (query vector pre-computed to measure pure SQLite FTS5 + f16 dot-product + 2-hop graph)
    queries = [
        "Who is Aisling Duval and what superpower does she align with?",
        "How did INRA and Azimuth Biotech connect to the Proteus Wave in HIP 22460?",
        "What do we know about Raxxla and The Dark Wheel?",
        "Where did CMDR Dylan D recover Nadir and how does YKE Technologies run HIP 88323?",
        "What happened to the Guardians and their Constructs?",
    ]
    q_vecs = {q: model.encode(q, normalize_embeddings=True).tolist() for q in queries}

    vault = NarrativeLoreVault(args.db, embedder=lambda s: q_vecs.get(s, model.encode(s, normalize_embeddings=True).tolist()))
    lat_ms: list[float] = []
    for _ in range(3):
        for q in queries:
            s = time.perf_counter()
            env = vault.query(q, top_k=5, max_arcs=2, token_budget=1100)
            lat_ms.append((time.perf_counter() - s) * 1000.0)
            if _ == 0:
                print(
                    f"  Q='{q[:56]}...' -> entities={env.matched_entities[:4]} "
                    f"records={len(env.records)} tokens={env.approx_tokens}"
                )
    vault.close()
    lat_ms.sort()
    p50 = lat_ms[len(lat_ms) // 2]
    p95 = lat_ms[int(len(lat_ms) * 0.95)]
    print(f"Pure vault retrieval latency (n={len(lat_ms)}): p50={p50:.2f} ms, p95={p95:.2f} ms")


if __name__ == "__main__":
    main()
