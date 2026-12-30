import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { computeBackoffDelayMs } from "../comms/realtime";
import {
  getRecentDiagnosticErrors,
  logSilentError,
} from "../diagnostics/errorReporter";
import { ErrorBoundary } from "../../components/shell/ErrorBoundary";

describe("Plan 52 — realtime backoff, silent diagnostics & ErrorBoundary", () => {
  it("computes capped exponential backoff from 2s up to 30s with bounded jitter", () => {
    expect(computeBackoffDelayMs(0, 0)).toBe(2_000);
    expect(computeBackoffDelayMs(1, 0)).toBe(4_000);
    expect(computeBackoffDelayMs(2, 0)).toBe(8_000);
    expect(computeBackoffDelayMs(3, 0)).toBe(16_000);
    expect(computeBackoffDelayMs(4, 0)).toBe(30_000);
    expect(computeBackoffDelayMs(9, 0)).toBe(30_000);
    expect(computeBackoffDelayMs(0, 1)).toBe(2_500);
    expect(computeBackoffDelayMs(4, 1)).toBe(37_500);
  });

  it("records silent background errors without throwing or leaking secrets", () => {
    const before = getRecentDiagnosticErrors().length;
    logSilentError(
      "test.scope",
      new Error("Bearer topsecret_token_999 failed at C:\\Users\\YTEC\\file.log"),
    );
    const list = getRecentDiagnosticErrors();
    expect(list.length).toBeGreaterThanOrEqual(Math.min(before + 1, 25));
    expect(list[0].title).toContain("test.scope");
    expect(list[0].message).not.toContain("topsecret_token_999");
    expect(list[0].message).not.toContain("YTEC");
  });

  it("renders children transparently inside inline ErrorBoundary", () => {
    const html = renderToStaticMarkup(
      createElement(ErrorBoundary, {
        inline: true,
        children: createElement("div", { "data-test": "ok" }, "Healthy Panel"),
      }),
    );
    expect(html).toContain("Healthy Panel");
  });
});
