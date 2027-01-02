import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  Compass,
  FileText,
  Rocket,
  Save,
  Tag,
} from "lucide-react";
import { getGalacticRegionName } from "../../lib/galaxy/galacticRegions";
import {
  getGalaxySystemDossier,
  saveSystemFieldNote,
  type GalaxySystemDossier,
} from "../../lib/ipc";

export interface SystemDossierPanelProps {
  systemAddress: number | null;
  fallbackName?: string;
}

export function SystemDossierPanel({
  systemAddress,
  fallbackName,
}: SystemDossierPanelProps) {
  const [dossier, setDossier] = useState<GalaxySystemDossier | null>(null);
  const [loading, setLoading] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [tagsDraft, setTagsDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    if (systemAddress == null) {
      setDossier(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void getGalaxySystemDossier(systemAddress)
      .then((res) => {
        if (cancelled) return;
        setDossier(res);
        setNoteDraft(res?.fieldNoteMd ?? "");
        setTagsDraft((res?.fieldNoteTags ?? []).join(", "));
      })
      .catch(() => {
        if (!cancelled) setDossier(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [systemAddress]);

  const handleSaveNote = async () => {
    if (systemAddress == null) return;
    setSaving(true);
    try {
      const tags = tagsDraft
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      await saveSystemFieldNote(
        systemAddress,
        dossier?.name ?? fallbackName ?? String(systemAddress),
        noteDraft,
        tags
      );
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 1800);
    } finally {
      setSaving(false);
    }
  };

  if (systemAddress == null) {
    return (
      <div className="p-3 font-mono text-caption text-relic-text-muted">
        Select any star to open its local System Dossier.
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-3 font-mono text-caption text-relic-text-muted">
        Loading system dossier...
      </div>
    );
  }

  if (!dossier) {
    return (
      <div className="p-3 font-mono text-caption text-relic-text-muted">
        No local astrometric dossier recorded for {fallbackName ?? systemAddress} yet.
      </div>
    );
  }

  return (
    <div className="space-y-3 p-3 text-xs">
      <div className="flex items-start justify-between gap-2 border-b border-relic-border/70 pb-2">
        <div>
          <div className="font-mono text-sm font-semibold text-relic-text">
            {dossier.name}
          </div>
          <div className="font-mono text-micro text-relic-text-muted">
            {getGalacticRegionName(dossier.regionId)} · {dossier.surveyDepth}
          </div>
        </div>
        <span className="rounded-sm border border-relic-accent/40 bg-relic-accent/10 px-1.5 py-0.5 font-mono text-micro text-relic-accent">
          {dossier.sourceProvenance}
        </span>
      </div>

      {/* Visit Provenance */}
      <div className="grid grid-cols-2 gap-2 rounded-sm border border-relic-border/60 bg-relic-void/50 p-2 font-mono text-micro">
        <div>
          <div className="text-relic-text-muted">Visits</div>
          <div className="text-relic-text">{dossier.visitCount}</div>
        </div>
        <div>
          <div className="text-relic-text-muted">Coords (LY)</div>
          <div className="text-relic-text">
            {dossier.posLy[0].toFixed(1)}, {dossier.posLy[1].toFixed(1)}, {dossier.posLy[2].toFixed(1)}
          </div>
        </div>
        <div>
          <div className="text-relic-text-muted">First Visit</div>
          <div className="text-relic-text">
            {dossier.firstVisitedAt ? dossier.firstVisitedAt.slice(0, 10) : "—"}
          </div>
        </div>
        <div>
          <div className="text-relic-text-muted">Last Visit</div>
          <div className="text-relic-text">
            {dossier.lastVisitedAt ? dossier.lastVisitedAt.slice(0, 10) : "—"}
          </div>
        </div>
      </div>

      {/* Ships Flown */}
      {dossier.shipsFlown.length > 0 && (
        <div>
          <div className="mb-1 flex items-center gap-1.5 font-mono text-micro uppercase tracking-wider text-relic-text-muted">
            <Rocket className="h-3 w-3 text-relic-accent" />
            Ships Flown ({dossier.shipsFlown.length})
          </div>
          <div className="flex flex-wrap gap-1">
            {dossier.shipsFlown.map((s) => (
              <span
                key={s}
                className="rounded-sm border border-relic-border bg-relic-elevated/60 px-1.5 py-0.5 font-mono text-micro text-relic-text"
              >
                {s}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Geotagged F10 Screenshots */}
      {dossier.screenshots.length > 0 && (
        <div>
          <div className="mb-1 flex items-center gap-1.5 font-mono text-micro uppercase tracking-wider text-relic-text-muted">
            <Camera className="h-3 w-3 text-relic-accent" />
            Geotagged Captures ({dossier.screenshots.length})
          </div>
          <div className="space-y-1">
            {dossier.screenshots.slice(0, 4).map((sc) => (
              <div
                key={sc.id}
                className="flex items-center justify-between rounded-sm border border-relic-border/60 bg-relic-void/40 px-2 py-1 font-mono text-micro"
              >
                <span className="truncate text-relic-text">
                  {sc.bodyName || "System Capture"}
                </span>
                <span className="shrink-0 text-relic-text-muted">
                  {sc.capturedAt.slice(0, 10)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Cross-Linked Local Missions */}
      {dossier.missions.length > 0 && (
        <div>
          <div className="mb-1 flex items-center gap-1.5 font-mono text-micro uppercase tracking-wider text-relic-text-muted">
            <Compass className="h-3 w-3 text-relic-accent" />
            Local Missions ({dossier.missions.length})
          </div>
          <div className="space-y-1">
            {dossier.missions.slice(0, 4).map((m) => (
              <div
                key={m.missionId}
                className="flex items-center justify-between gap-2 rounded-sm border border-relic-border/50 bg-relic-void/40 px-2 py-1 font-mono text-micro"
              >
                <span className="truncate text-relic-text">{m.title}</span>
                <span className="shrink-0 uppercase text-relic-text-muted">{m.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Cockpit Incidents */}
      {dossier.incidents.length > 0 && (
        <div>
          <div className="mb-1 flex items-center gap-1.5 font-mono text-micro uppercase tracking-wider text-relic-text-muted">
            <AlertTriangle className="h-3 w-3 text-amber-400" />
            Cockpit Incidents ({dossier.incidents.length})
          </div>
          <div className="space-y-1">
            {dossier.incidents.slice(0, 4).map((inc) => (
              <div
                key={inc.id}
                className="rounded-sm border border-amber-500/30 bg-amber-500/5 px-2 py-1 font-mono text-micro text-relic-text-dim"
              >
                <span className="text-amber-300">{inc.eventType}</span> · {inc.summary}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Private Local Field Notes */}
      <div className="border-t border-relic-border/70 pt-2">
        <div className="mb-1 flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-mono text-micro uppercase tracking-wider text-relic-text-muted">
            <FileText className="h-3 w-3 text-relic-accent" />
            Private Field Notes (Local Only)
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveNote()}
            className="flex items-center gap-1 rounded-sm border border-relic-accent/50 bg-relic-accent/15 px-2 py-0.5 font-mono text-micro text-relic-accent hover:bg-relic-accent/25 disabled:opacity-40"
          >
            {savedToast ? <Check className="h-2.5 w-2.5" /> : <Save className="h-2.5 w-2.5" />}
            {savedToast ? "Saved" : "Save"}
          </button>
        </div>
        <textarea
          value={noteDraft}
          onChange={(e) => setNoteDraft(e.target.value)}
          rows={3}
          placeholder="Private survey notes, mining rings, exobiology finds..."
          className="w-full rounded-sm border border-relic-border bg-relic-void/70 p-2 font-mono text-caption text-relic-text outline-none focus:border-relic-accent"
        />
        <div className="mt-1.5 flex items-center gap-1.5">
          <Tag className="h-3 w-3 text-relic-text-muted" />
          <input
            value={tagsDraft}
            onChange={(e) => setTagsDraft(e.target.value)}
            placeholder="Tags (comma separated, e.g. tritium, ringed, scenic)"
            className="flex-1 rounded-sm border border-relic-border bg-relic-void/70 px-2 py-1 font-mono text-micro text-relic-text outline-none focus:border-relic-accent"
          />
        </div>
      </div>
    </div>
  );
}
