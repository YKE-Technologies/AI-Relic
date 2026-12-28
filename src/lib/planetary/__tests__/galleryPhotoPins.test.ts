import { describe, expect, it } from "vitest";
import {
  filterGalleryPhotoPins,
  type GalleryPhotoPinCandidate,
} from "../galleryPhotoPins";

const HIP_88323 = 560182888811;
const HIP_89822 = 999888777666;

const baseCandidate = (
  overrides: Partial<GalleryPhotoPinCandidate>
): GalleryPhotoPinCandidate => ({
  messageId: "msg-1",
  fileName: "Screenshot_0006.bmp",
  caption: "Surface ridge",
  authorCmdr: "CMDR Tester",
  authorHandle: "@tester",
  systemAddress: HIP_88323,
  systemName: "HIP 88323",
  bodyId: 4,
  bodyName: "HIP 88323 A 2",
  latitudeDeg: 44.346203,
  longitudeDeg: 80.554016,
  altitudeM: 1200,
  headingDeg: 18,
  shipType: "Mandalay",
  capturedAt: "2026-12-22T12:00:00Z",
  createdAt: "2026-12-22T12:05:00Z",
  dataUrl: "data:image/webp;base64,AAAA",
  width: 1280,
  height: 720,
  ...overrides,
});

describe("Plan 57: filterGalleryPhotoPins", () => {
  it("matches by systemAddress and bodyId and returns geotagged pins", () => {
    const pins = filterGalleryPhotoPins(
      [
        baseCandidate({ messageId: "m-a2" }),
        baseCandidate({
          messageId: "m-other-body",
          fileName: "Screenshot_0001.bmp",
          bodyId: 12,
          bodyName: "HIP 88323 BC 1 b",
        }),
      ],
      {
        systemAddress: HIP_88323,
        systemName: "HIP 88323",
        bodyId: 4,
        bodyName: "HIP 88323 A 2",
      }
    );

    expect(pins).toHaveLength(1);
    expect(pins[0].messageId).toBe("m-a2");
    expect(pins[0].fileName).toBe("Screenshot_0006.bmp");
    expect(pins[0].latitudeDeg).toBeCloseTo(44.346203, 5);
    expect(pins[0].longitudeDeg).toBeCloseTo(80.554016, 5);
  });

  it("excludes photos with missing or non-finite coordinates (D2)", () => {
    const pins = filterGalleryPhotoPins(
      [
        baseCandidate({ messageId: "m-null-lat", latitudeDeg: null }),
        baseCandidate({ messageId: "m-null-lon", longitudeDeg: null }),
        baseCandidate({ messageId: "m-undef", latitudeDeg: undefined, longitudeDeg: undefined }),
        baseCandidate({ messageId: "m-nan", latitudeDeg: Number.NaN }),
        baseCandidate({ messageId: "m-inf", longitudeDeg: Number.POSITIVE_INFINITY }),
        baseCandidate({ messageId: "m-ok", latitudeDeg: 0, longitudeDeg: 0 }),
      ],
      {
        systemAddress: HIP_88323,
        systemName: "HIP 88323",
        bodyId: 4,
        bodyName: "HIP 88323 A 2",
      }
    );

    expect(pins.map((p) => p.messageId)).toEqual(["m-ok"]);
  });

  it("falls back to case-insensitive systemName and bodyName when numeric IDs are absent", () => {
    const pins = filterGalleryPhotoPins(
      [
        baseCandidate({
          messageId: "m-name-only",
          systemAddress: null,
          systemName: "hip 88323",
          bodyId: null,
          bodyName: "hip 88323 a 2",
        }),
      ],
      {
        systemAddress: HIP_88323,
        systemName: "HIP 88323",
        bodyId: 4,
        bodyName: "HIP 88323 A 2",
      }
    );

    expect(pins).toHaveLength(1);
    expect(pins[0].messageId).toBe("m-name-only");
  });

  it("isolates pins across system switches even when bodyId collides", () => {
    const candidates = [
      baseCandidate({
        messageId: "m-88323",
        systemAddress: HIP_88323,
        systemName: "HIP 88323",
        bodyId: 8,
        bodyName: "HIP 88323 A 3",
      }),
      baseCandidate({
        messageId: "m-89822",
        fileName: "Screenshot_0014.bmp",
        systemAddress: HIP_89822,
        systemName: "HIP 89822",
        bodyId: 8,
        bodyName: "HIP 89822 A 3 a",
        latitudeDeg: 12.222867,
        longitudeDeg: 79.051804,
      }),
    ];

    const on88323 = filterGalleryPhotoPins(candidates, {
      systemAddress: HIP_88323,
      systemName: "HIP 88323",
      bodyId: 8,
      bodyName: "HIP 88323 A 3",
    });
    expect(on88323.map((p) => p.messageId)).toEqual(["m-88323"]);

    const on89822 = filterGalleryPhotoPins(candidates, {
      systemAddress: HIP_89822,
      systemName: "HIP 89822",
      bodyId: 8,
      bodyName: "HIP 89822 A 3 a",
    });
    expect(on89822.map((p) => p.messageId)).toEqual(["m-89822"]);
  });
});
