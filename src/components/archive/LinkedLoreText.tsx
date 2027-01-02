import { useMemo } from "react";
import { linkLoreEntities } from "../../lib/archive/entityLinker";
import { useAppStore } from "../../store/appStore";

export interface LinkedLoreTextProps {
  text: string;
}

/**
 * Plan 108 M108.1 — Renders Lore prose with subtle inline clickable `[[Entity]]` links.
 */
export function LinkedLoreText({ text }: LinkedLoreTextProps) {
  const setActiveView = useAppStore((s) => s.setActiveView);
  const segments = useMemo(() => linkLoreEntities(text), [text]);

  return (
    <>
      {segments.map((seg, idx) =>
        seg.kind === "entity" && seg.entity ? (
          <button
            key={idx}
            type="button"
            onClick={() => setActiveView(seg.entity!.navView)}
            title={`${seg.entity.name} (${seg.entity.kind}) · ${seg.entity.summary}`}
            className="inline text-accent-hi underline decoration-accent/45 decoration-dotted underline-offset-2 hover:decoration-solid hover:text-ink transition-colors cursor-pointer"
          >
            {seg.text}
          </button>
        ) : (
          <span key={idx}>{seg.text}</span>
        )
      )}
    </>
  );
}
