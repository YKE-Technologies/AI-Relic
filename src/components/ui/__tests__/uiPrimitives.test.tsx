import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  Badge,
  Button,
  Card,
  DataTable,
  MagnitudeBarRow,
  Modal,
  Panel,
  QuietDeltaBadge,
  SearchInput,
  SelectInput,
  SpatialIconRail,
  StatReadout,
  TabBar,
  TextInput,
  Toast,
} from "../index";

describe("Plan 74 M74.1: src/components/ui primitives", () => {
  it("renders Panel with header pip, eyebrow, title, actions, and HUD framing classes", () => {
    const html = renderToStaticMarkup(
      <Panel
        eyebrow="SECTOR 01"
        title="Colony Telemetry"
        badge={<Badge tone="nominal">ONLINE</Badge>}
        actions={<Button size="sm">Sync</Button>}
      >
        <p>Body</p>
      </Panel>
    );
    expect(html).toContain("relic-panel");
    expect(html).toContain("relic-hud-frame");
    expect(html).toContain("relic-hud-chamfer");
    expect(html).toContain("SECTOR 01");
    expect(html).toContain("Colony Telemetry");
    expect(html).toContain("ONLINE");
  });

  it("renders Card variants (elevated, inset, interactive)", () => {
    expect(renderToStaticMarkup(<Card variant="elevated">A</Card>)).toContain("relic-kpi");
    expect(renderToStaticMarkup(<Card variant="inset">B</Card>)).toContain("relic-inset");
    expect(renderToStaticMarkup(<Card variant="interactive">C</Card>)).toContain("cursor-pointer");
  });

  it("renders Button variants with D9 action tokens on primary", () => {
    const primary = renderToStaticMarkup(<Button variant="primary">Commit</Button>);
    expect(primary).toContain("bg-action");
    expect(primary).toContain("text-action-ink");
    const danger = renderToStaticMarkup(<Button variant="danger">Purge</Button>);
    expect(danger).toContain("text-status-critical");
  });

  it("renders TabBar with tablist/tab ARIA roles and active selection", () => {
    const html = renderToStaticMarkup(
      <TabBar
        items={[
          { id: "a", label: "Alpha" },
          { id: "b", label: "Beta" },
        ]}
        activeId="b"
        onChange={() => {}}
      />
    );
    expect(html).toContain('role="tablist"');
    expect(html).toContain('role="tab"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('aria-selected="false"');
    expect(html).toContain("min-h-8");
  });

  it("renders all Badge tones using semantic status wash tokens", () => {
    for (const tone of ["nominal", "active", "warning", "critical", "complete", "neutral"] as const) {
      const html = renderToStaticMarkup(<Badge tone={tone}>{tone}</Badge>);
      expect(html).toContain("text-micro");
      if (tone !== "neutral") {
        expect(html).toContain(`bg-status-${tone}-wash`);
      }
    }
  });

  it("renders StatReadout with tabular monospace KPI value, unit, and delta", () => {
    const html = renderToStaticMarkup(
      <StatReadout label="Tonnage" value="14,200" unit="t" delta="+8%" deltaTone="complete" />
    );
    expect(html).toContain("font-mono-tabular");
    expect(html).toContain("text-kpi");
    expect(html).toContain("14,200");
    expect(html).toContain("+8%");
  });

  it("renders DataTable rows and empty state cleanly", () => {
    const empty = renderToStaticMarkup(
      <DataTable
        columns={[{ key: "name", header: "Name", render: (r: { name: string }) => r.name }]}
        rows={[]}
        rowKey={(r) => r.name}
        emptyState="No records"
      />
    );
    expect(empty).toContain("No records");

    const filled = renderToStaticMarkup(
      <DataTable
        columns={[{ key: "name", header: "Name", sortable: true, render: (r: { name: string }) => r.name }]}
        rows={[{ name: "Sun-Gate" }]}
        rowKey={(r) => r.name}
        selectedKey="Sun-Gate"
        sortKey="name"
        sortDir="asc"
        onSort={() => {}}
      />
    );
    expect(filled).toContain("relic-manifest-table");
    expect(filled).toContain("Sun-Gate");
    expect(filled).toContain('aria-selected="true"');
  });

  it("renders TextInput, SelectInput, and SearchInput with semantic inset tokens", () => {
    expect(renderToStaticMarkup(<TextInput placeholder="Name" />)).toContain("bg-surface-inset");
    expect(
      renderToStaticMarkup(
        <SelectInput>
          <option value="1">One</option>
        </SelectInput>
      )
    ).toContain("bg-surface-inset");
    expect(renderToStaticMarkup(<SearchInput placeholder="Find" />)).toContain('type="search"');
  });

  it("renders Toast with status role, copy button, and dismiss button", () => {
    const html = renderToStaticMarkup(
      <Toast
        tone="warning"
        title="Sync Degraded"
        detail="Remote timeout"
        category="system"
        onCopy={() => {}}
        onDismiss={() => {}}
      />
    );
    expect(html).toContain('role="status"');
    expect(html).toContain("border-l-status-active");
    expect(html).toContain("Copy diagnostic report");
    expect(html).toContain("Dismiss notification");
  });

  it("renders Modal only when open with dialog ARIA semantics", () => {
    expect(
      renderToStaticMarkup(
        <Modal open={false} onClose={() => {}} title="Hidden">
          Body
        </Modal>
      )
    ).toBe("");
    const html = renderToStaticMarkup(
      <Modal open={true} onClose={() => {}} title="Confirm Action" eyebrow="SECURITY">
        Proceed?
      </Modal>
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("Confirm Action");
    expect(html).toContain("relic-hud-frame");
  });

  it("Plan 85 M85.4: renders MagnitudeBarRow, SpatialIconRail, and QuietDeltaBadge cleanly", () => {
    const rowHtml = renderToStaticMarkup(
      <MagnitudeBarRow
        pct={62}
        tone="active"
        thresholdPct={75}
        left={<span>Steel</span>}
        right={<span>56,304 t</span>}
      />
    );
    expect(rowHtml).toContain("Steel");
    expect(rowHtml).toContain("56,304 t");
    expect(rowHtml).toContain("width:62%");
    expect(rowHtml).toContain("left:75%");

    const railHtml = renderToStaticMarkup(
      <SpatialIconRail
        items={[
          { id: "a", label: "Layers", icon: <span>L</span>, active: true, onClick: () => {} },
          { id: "b", label: "Grid", icon: <span>G</span>, dividerBefore: true, onClick: () => {} },
        ]}
      />
    );
    expect(railHtml).toContain('role="toolbar"');
    expect(railHtml).toContain('aria-orientation="vertical"');
    expect(railHtml).toContain('aria-pressed="true"');

    const zeroHtml = renderToStaticMarkup(<QuietDeltaBadge value={0} />);
    expect(zeroHtml).toContain("0.0%");
    expect(zeroHtml).not.toContain("border-status-");
    const posHtml = renderToStaticMarkup(<QuietDeltaBadge value={3.4} />);
    expect(posHtml).toContain("+3.4%");
    expect(posHtml).toContain("text-status-complete");
    const negHtml = renderToStaticMarkup(<QuietDeltaBadge value={-1.2} />);
    expect(negHtml).toContain("-1.2%");
    expect(negHtml).toContain("text-status-warning");
  });

  it("contains zero hardcoded hex colors or arbitrary text-[Npx] classes in any ui primitive", () => {
    const files = [
      "Panel.tsx",
      "Card.tsx",
      "Button.tsx",
      "TabBar.tsx",
      "Badge.tsx",
      "StatReadout.tsx",
      "DataTable.tsx",
      "Input.tsx",
      "Toast.tsx",
      "Modal.tsx",
      "MagnitudeBarRow.tsx",
      "SpatialIconRail.tsx",
      "QuietDeltaBadge.tsx",
      "CopyNameButton.tsx",
    ];
    for (const f of files) {
      const src = readFileSync(resolve(process.cwd(), "src/components/ui", f), "utf8");
      expect(src, `${f} must not contain hex colors`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(src, `${f} must not contain arbitrary text-[Npx]`).not.toMatch(/text-\[\d+(?:\.\d+)?px\]/);
    }
  });
});
