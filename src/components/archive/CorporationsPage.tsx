import { useEffect, useMemo, useState } from "react";
import {
  Building2,
  GitBranch,
  MapPin,
  Newspaper,
  Scale,
  Search,
  Shield,
  Table2,
  Users,
} from "lucide-react";
import {
  listGalnetArticles,
  listLoreMedia,
  syncLoreMedia,
  type GalnetArticle,
  type LoreMediaItem,
} from "../../lib/ipc";
import { LorePortraitSlot } from "./LorePortraitSlot";
import {
  CORPORATIONS_CATALOG,
  matchCorporationGalnetArticles,
  type CorporationRecord,
} from "../../lib/archive/corporationsCatalog";
import {
  classifyCorporationSector,
  type CorporationSector,
} from "../../lib/archive/pilotsHandbook";
import { parseGalnetAlert } from "../../lib/archive/galnetIntelligence";
import { useAppStore } from "../../store/appStore";

type CorpTab = "dossiers" | "network" | "matrix";

function ethicsTone(tag: string): string {
  switch (tag) {
    case "transparent":
      return "border-status-complete/50 bg-status-complete/12 text-status-complete";
    case "compromised":
      return "border-status-critical/50 bg-status-critical/12 text-status-critical";
    case "opaque":
      return "border-status-warning/50 bg-status-warning/12 text-status-warning";
    default:
      return "border-hairline bg-surface-inset text-ink-secondary";
  }
}

export function CorporationsPage() {
  const setActiveView = useAppStore((s) => s.setActiveView);
  const [tab, setTab] = useState<CorpTab>("dossiers");
  const [alignmentFilter, setAlignmentFilter] = useState<string>("ALL");
  const [sectorFilter, setSectorFilter] = useState<CorporationSector | "ALL">("ALL");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string>(
    CORPORATIONS_CATALOG[0]?.id ?? "yke-technologies"
  );
  const [galnetArticles, setGalnetArticles] = useState<GalnetArticle[]>([]);
  const [mediaMap, setMediaMap] = useState<Record<string, LoreMediaItem>>({});

  useEffect(() => {
    void listGalnetArticles(2500)
      .then(setGalnetArticles)
      .catch(() => {});
    const apply = (rows: LoreMediaItem[]) => {
      const next: Record<string, LoreMediaItem> = {};
      for (const r of rows) next[r.targetKey] = r;
      setMediaMap(next);
    };
    void listLoreMedia().then(apply).catch(() => {});
    void syncLoreMedia().then(apply).catch(() => {});
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CORPORATIONS_CATALOG.filter((c) => {
      if (
        alignmentFilter !== "ALL" &&
        c.majorFactionAlignment !== alignmentFilter
      ) {
        return false;
      }
      if (sectorFilter !== "ALL" && classifyCorporationSector(c) !== sectorFilter) {
        return false;
      }
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.hqSystem.toLowerCase().includes(q) ||
        c.kind.toLowerCase().includes(q) ||
        c.executives.some((e) => e.name.toLowerCase().includes(q))
      );
    });
  }, [alignmentFilter, sectorFilter, query]);

  const activeCorp: CorporationRecord | null = useMemo(() => {
    return (
      filtered.find((c) => c.id === selectedId) ??
      CORPORATIONS_CATALOG.find((c) => c.id === selectedId) ??
      filtered[0] ??
      null
    );
  }, [filtered, selectedId]);

  const paperTrail = useMemo(() => {
    if (!activeCorp) return [];
    return matchCorporationGalnetArticles(activeCorp, galnetArticles, 20);
  }, [activeCorp, galnetArticles]);

  const parentCorp = useMemo(
    () =>
      activeCorp?.parentCorpId
        ? CORPORATIONS_CATALOG.find((c) => c.id === activeCorp.parentCorpId) ??
          null
        : null,
    [activeCorp]
  );

  const childCorps = useMemo(
    () =>
      activeCorp
        ? CORPORATIONS_CATALOG.filter((c) => c.parentCorpId === activeCorp.id)
        : [],
    [activeCorp]
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas">
      {/* Header + Sub-Tab Strip */}
      <header className="border-b border-hairline bg-surface-panel px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2">
              <Building2 className="w-4 h-4 text-accent-hi shrink-0" />
              <span>Galactic Corporations Intelligence</span>
              <span className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary">
                · {CORPORATIONS_CATALOG.length} dossiers
              </span>
            </h1>
            <p className="text-xs text-ink-secondary mt-0.5">
              Incorporation records, executive leadership, subsidiaries, military capability, and GalNet accountability paper trails.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-xs">
            <div className="flex items-center border border-hairline bg-surface-canvas">
              {(
                [
                  ["dossiers", "Dossiers", Building2],
                  ["network", "Alignment Map", GitBranch],
                  ["matrix", "Comparison", Table2],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`px-2.5 py-1.5 text-micro uppercase inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    tab === id
                      ? "bg-accent/18 text-accent-hi"
                      : "text-ink-secondary hover:text-ink"
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <select
              aria-label="Filter corporation sector"
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value as CorporationSector | "ALL")}
              className="px-2 py-1.5 bg-surface-canvas border border-hairline text-micro text-ink cursor-pointer"
            >
              <option value="ALL">All Sectors</option>
              <option value="Shipbuilders">Shipbuilders</option>
              <option value="Weapon & Suit Manufacturers">Weapon &amp; Suit Manufacturers</option>
              <option value="Megacorporations">Megacorporations</option>
              <option value="Research & Biotech">Research &amp; Biotech</option>
              <option value="Financial & Cartographic">Financial &amp; Cartographic</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search corp, HQ, executive..."
                className="w-52 pl-8 pr-2.5 py-1.5 bg-surface-canvas border border-hairline text-xs text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-micro uppercase">
          {["ALL", "Independent", "Federation", "Empire", "Alliance"].map(
            (al) => (
              <button
                key={al}
                type="button"
                onClick={() => setAlignmentFilter(al)}
                className={`px-2 py-0.5 border cursor-pointer transition-colors ${
                  alignmentFilter === al
                    ? "border-accent bg-accent/18 text-ink"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                {al}
              </button>
            )
          )}
        </div>
      </header>

      {/* Tab 1: Split-Pane Corporate Dossiers */}
      {tab === "dossiers" && (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <aside className="w-72 xl:w-80 border-r border-hairline bg-surface-inset overflow-y-auto shrink-0 divide-y divide-hairline/70">
            {filtered.map((c) => {
              const active = activeCorp?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  className={`w-full text-left px-4 py-2.5 border-l-2 cursor-pointer transition-colors ${
                    active
                      ? "bg-accent/14 border-accent"
                      : "border-transparent hover:bg-surface-hover"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-micro font-mono-tabular uppercase">
                    <span className="text-accent-hi">{c.majorFactionAlignment}</span>
                    <span className="text-ink-tertiary">
                      {c.incorporationYear ? `EST. ${c.incorporationYear}` : "EST. —"}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-ink mt-0.5">
                    {c.name}
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-1 text-micro font-mono-tabular text-ink-tertiary">
                    <span>HQ: {c.hqSystem}</span>
                    <span className={`px-1 border uppercase ${ethicsTone(c.governanceProfile.ethicsTag)}`}>
                      {c.governanceProfile.ethicsTag}
                    </span>
                  </div>
                </button>
              );
            })}
          </aside>

          <section className="flex-1 min-w-0 overflow-y-auto px-6 lg:px-10 py-6">
            {activeCorp ? (
              <div className="max-w-4xl space-y-6">
                {/* Inline Dossier Header Ribbon (no heavy outer box) */}
                <div className="border-b border-hairline pb-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <LorePortraitSlot
                        targetKey={`corp:${activeCorp.id}`}
                        title={activeCorp.name}
                        subtitle={activeCorp.majorFactionAlignment}
                        media={mediaMap[`corp:${activeCorp.id}`] ?? null}
                        size="md"
                        onUpdated={(item) =>
                          setMediaMap((prev) => {
                            const next = { ...prev };
                            if (item) next[item.targetKey] = item;
                            else delete next[`corp:${activeCorp.id}`];
                            return next;
                          })
                        }
                      />
                      <div className="min-w-0">
                        <div className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-accent-hi">
                          {activeCorp.majorFactionAlignment} · {activeCorp.kind.replace(/_/g, " ")}
                        </div>
                        <h2 className="text-2xl font-display font-semibold text-ink mt-0.5 truncate">
                          {activeCorp.name}
                        </h2>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-1 border text-micro font-mono-tabular uppercase ${ethicsTone(
                        activeCorp.governanceProfile.ethicsTag
                      )}`}
                    >
                      Governance: {activeCorp.governanceProfile.ethicsTag}
                    </span>
                  </div>

                  {/* Inline Metric Ribbon */}
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs font-mono-tabular text-ink-secondary">
                    <span>
                      Incorporated:{" "}
                      <strong className="text-ink">
                        {activeCorp.incorporationYear ?? "Undisclosed"}
                      </strong>
                    </span>
                    <span>
                      HQ:{" "}
                      <strong className="text-ink">
                        {activeCorp.hqSystem}
                        {activeCorp.hqStation ? ` (${activeCorp.hqStation})` : ""}
                      </strong>
                    </span>
                    <span>
                      Scale:{" "}
                      <strong className="text-ink uppercase">
                        {activeCorp.assetsAndIncome.estimatedScale.replace(/_/g, " ")}
                      </strong>
                    </span>
                    <span>
                      Military:{" "}
                      <strong className="text-ink uppercase">
                        {activeCorp.militaryCapabilities.rating.replace(/_/g, " ")}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveView("galaxy")}
                      className="text-accent-hi hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <MapPin className="w-3 h-3" />
                      <span>Galactic Map</span>
                    </button>
                  </div>
                </div>

                {/* Two-Column Hairline-Divided Dossier Body */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                  <div className="space-y-5">
                    <div className="space-y-1.5">
                      <div className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-secondary flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-accent-hi" />
                        <span>Executive Leadership</span>
                      </div>
                      <div className="divide-y divide-hairline/60 border-t border-hairline">
                        {activeCorp.executives.map((ex, i) => (
                          <div key={i} className="py-2 space-y-0.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-ink">{ex.name}</span>
                              <span className="text-micro font-mono-tabular uppercase text-ink-tertiary">
                                {ex.title} · {ex.status}
                              </span>
                            </div>
                            {ex.notes && (
                              <p className="text-xs text-ink-secondary leading-relaxed">
                                {ex.notes}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-secondary flex items-center gap-1.5">
                        <Scale className="w-3.5 h-3.5 text-accent-hi" />
                        <span>Governance &amp; Accountability Record</span>
                      </div>
                      <p className="text-xs text-ink leading-relaxed border-l-2 border-accent/50 pl-3 py-1">
                        {activeCorp.governanceProfile.accountabilityNotes}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-5">
                    <div className="space-y-1.5">
                      <div className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-secondary">
                        Assets &amp; Income
                      </div>
                      <p className="text-xs text-ink leading-relaxed">
                        {activeCorp.assetsAndIncome.revenueSummary}
                      </p>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {activeCorp.assetsAndIncome.keyAssets.map((a) => (
                          <span
                            key={a}
                            className="px-2 py-0.5 border border-hairline bg-surface-inset text-micro font-mono-tabular text-ink-secondary"
                          >
                            {a}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-secondary flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5 text-accent-hi" />
                        <span>Military Capabilities</span>
                      </div>
                      <p className="text-xs text-ink leading-relaxed">
                        {activeCorp.militaryCapabilities.summary}
                      </p>
                      {activeCorp.militaryCapabilities.notableForces.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {activeCorp.militaryCapabilities.notableForces.map((f) => (
                            <span
                              key={f}
                              className="px-2 py-0.5 border border-hairline bg-surface-inset text-micro font-mono-tabular text-ink-secondary"
                            >
                              {f}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {(parentCorp || childCorps.length > 0 || activeCorp.subsidiaryIds.length > 0) && (
                      <div className="space-y-1.5">
                        <div className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-secondary">
                          Corporate Hierarchy
                        </div>
                        <div className="text-xs font-mono-tabular space-y-1">
                          {parentCorp && (
                            <div>
                              Parent:{" "}
                              <button
                                type="button"
                                onClick={() => setSelectedId(parentCorp.id)}
                                className="text-accent-hi hover:underline cursor-pointer"
                              >
                                {parentCorp.name}
                              </button>
                            </div>
                          )}
                          {childCorps.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              <span className="text-ink-secondary">Subsidiaries:</span>
                              {childCorps.map((ch) => (
                                <button
                                  key={ch.id}
                                  type="button"
                                  onClick={() => setSelectedId(ch.id)}
                                  className="text-accent-hi hover:underline cursor-pointer"
                                >
                                  {ch.name}
                                </button>
                              ))}
                            </div>
                          )}
                          {childCorps.length === 0 && activeCorp.subsidiaryIds.length > 0 && (
                            <div className="text-ink-secondary">
                              Divisions: {activeCorp.subsidiaryIds.join(", ")}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Live GalNet Paper Trail */}
                <div className="border-t border-hairline pt-5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-secondary flex items-center gap-1.5">
                      <Newspaper className="w-3.5 h-3.5 text-accent-hi" />
                      <span>GalNet Paper Trail ({paperTrail.length} matched dispatches)</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveView("galnet")}
                      className="text-micro font-mono-tabular uppercase text-accent-hi hover:underline cursor-pointer"
                    >
                      Open GalNet Feed →
                    </button>
                  </div>
                  {paperTrail.length === 0 ? (
                    <div className="text-xs font-mono-tabular text-ink-tertiary">
                      No cached GalNet dispatches reference this corporation yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-hairline/60 border-t border-hairline">
                      {paperTrail.slice(0, 12).map((a) => {
                        const parsed = parseGalnetAlert(a.title, a.body);
                        return (
                          <div key={a.uid} className="py-2 flex items-baseline justify-between gap-4">
                            <div className="min-w-0">
                              <span className="text-xs font-medium text-ink">
                                {parsed.cleanTitle}
                              </span>
                              {parsed.isPfAlert && (
                                <span className="ml-2 px-1 py-0.25 border border-status-critical/50 bg-status-critical/12 text-status-critical text-micro font-mono-tabular uppercase">
                                  PF ALERT
                                </span>
                              )}
                            </div>
                            <span className="text-micro font-mono-tabular text-ink-tertiary shrink-0">
                              {a.galnetDate}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </section>
        </div>
      )}

      {/* Tab 2: Alignment & Hierarchy Map */}
      {tab === "network" && (
        <div className="flex-1 min-h-0 overflow-y-auto p-6">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
            {(["Independent", "Federation", "Empire", "Alliance"] as const).map(
              (sp) => {
                const corps = filtered.filter(
                  (c) => c.majorFactionAlignment === sp
                );
                return (
                  <div key={sp} className="space-y-2">
                    <div className="pb-2 border-b border-hairline flex items-center justify-between font-mono-tabular text-xs uppercase tracking-[0.12em]">
                      <span className="text-accent-hi font-semibold">{sp}</span>
                      <span className="text-ink-tertiary">{corps.length}</span>
                    </div>
                    <div className="divide-y divide-hairline/60">
                      {corps.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setSelectedId(c.id);
                            setTab("dossiers");
                          }}
                          className="w-full text-left py-2.5 hover:bg-surface-hover px-2 transition-colors cursor-pointer space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-ink">
                              {c.name}
                            </span>
                            <span
                              className={`px-1 border text-micro font-mono-tabular uppercase ${ethicsTone(
                                c.governanceProfile.ethicsTag
                              )}`}
                            >
                              {c.governanceProfile.ethicsTag}
                            </span>
                          </div>
                          <div className="text-micro font-mono-tabular text-ink-tertiary">
                            {c.hqSystem} · {c.incorporationYear ?? "—"} ·{" "}
                            {c.militaryCapabilities.rating.replace(/_/g, " ")}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              }
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Full-Bleed Comparison Matrix */}
      {tab === "matrix" && (
        <div className="flex-1 min-h-0 overflow-auto">
          <table className="w-full text-left text-xs font-mono-tabular border-collapse">
            <thead className="sticky top-0 bg-surface-panel border-b border-hairline text-micro uppercase text-ink-secondary">
              <tr>
                <th className="px-4 py-2.5">Corporation</th>
                <th className="px-4 py-2.5">Alignment</th>
                <th className="px-4 py-2.5">HQ System</th>
                <th className="px-4 py-2.5 text-right">Est.</th>
                <th className="px-4 py-2.5">Scale</th>
                <th className="px-4 py-2.5">Military</th>
                <th className="px-4 py-2.5">Governance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline/60">
              {filtered.map((c) => (
                <tr
                  key={c.id}
                  onClick={() => {
                    setSelectedId(c.id);
                    setTab("dossiers");
                  }}
                  className="hover:bg-surface-hover cursor-pointer"
                >
                  <td className="px-4 py-2.5 font-semibold text-ink">{c.name}</td>
                  <td className="px-4 py-2.5 text-accent-hi">{c.majorFactionAlignment}</td>
                  <td className="px-4 py-2.5 text-ink-secondary">{c.hqSystem}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-ink">
                    {c.incorporationYear ?? "—"}
                  </td>
                  <td className="px-4 py-2.5 uppercase text-ink-secondary">
                    {c.assetsAndIncome.estimatedScale.replace(/_/g, " ")}
                  </td>
                  <td className="px-4 py-2.5 uppercase text-ink-secondary">
                    {c.militaryCapabilities.rating.replace(/_/g, " ")}
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`px-1.5 py-0.5 border text-micro uppercase ${ethicsTone(
                        c.governanceProfile.ethicsTag
                      )}`}
                    >
                      {c.governanceProfile.ethicsTag}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
