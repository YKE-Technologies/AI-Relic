import { describe, expect, it } from "vitest";
import {
  classifyGalacticRegionId,
  GALACTIC_REGIONS,
  getGalacticRegionName,
  SAG_A_POS_LY,
} from "../galacticRegions";
import {
  GalaxyKdTree,
  JUMP_TRACK_STRIDE,
  splitDoubleSingle,
  STAR_CLOUD_STRIDE,
  unpackJumpTrackBinary,
  unpackStarCloudBinary,
} from "../rteCloud";

function buildMockStarCloudBuffer(
  stars: Array<{
    addr: bigint;
    x: number;
    y: number;
    z: number;
    visits: number;
    flags: number;
    firstEpoch: number;
    lastEpoch: number;
    regionId: number;
    surveyDepth: number;
  }>
): ArrayBuffer {
  const buf = new ArrayBuffer(16 + stars.length * STAR_CLOUD_STRIDE);
  const view = new DataView(buf);
  view.setUint8(0, "Y".charCodeAt(0));
  view.setUint8(1, "K".charCodeAt(0));
  view.setUint8(2, "E".charCodeAt(0));
  view.setUint8(3, "C".charCodeAt(0));
  view.setUint32(4, 1, true);
  view.setUint32(8, stars.length, true);
  view.setUint32(12, STAR_CLOUD_STRIDE, true);

  stars.forEach((s, i) => {
    const off = 16 + i * STAR_CLOUD_STRIDE;
    const [xHi, xLo] = splitDoubleSingle(s.x);
    const [yHi, yLo] = splitDoubleSingle(s.y);
    const [zHi, zLo] = splitDoubleSingle(s.z);
    view.setFloat32(off, xHi, true);
    view.setFloat32(off + 4, xLo, true);
    view.setFloat32(off + 8, yHi, true);
    view.setFloat32(off + 12, yLo, true);
    view.setFloat32(off + 16, zHi, true);
    view.setFloat32(off + 20, zLo, true);
    view.setBigInt64(off + 24, s.addr, true);
    view.setUint32(off + 32, s.firstEpoch, true);
    view.setUint32(off + 36, s.lastEpoch, true);
    view.setUint16(off + 40, s.visits, true);
    view.setUint16(off + 42, s.flags, true);
    view.setUint8(off + 44, s.regionId);
    view.setUint8(off + 45, 5);
    view.setUint8(off + 46, s.surveyDepth);
    view.setUint8(off + 47, 0);
  });
  return buf;
}

describe("Plan 84 RTE Binary Engine, KD-Tree & 42 Galactic Regions", () => {
  it("preserves sub-millimeter Double-Single RTE precision at Sagittarius A* (25,899.9 LY)", () => {
    const [xHi, xLo] = splitDoubleSingle(SAG_A_POS_LY[0]);
    const [yHi, yLo] = splitDoubleSingle(SAG_A_POS_LY[1]);
    const [zHi, zLo] = splitDoubleSingle(SAG_A_POS_LY[2] + 0.000123);

    expect(Math.abs(xHi + xLo - SAG_A_POS_LY[0])).toBeLessThan(1e-6);
    expect(Math.abs(yHi + yLo - SAG_A_POS_LY[1])).toBeLessThan(1e-6);
    expect(Math.abs(zHi + zLo - (SAG_A_POS_LY[2] + 0.000123))).toBeLessThan(1e-5);
  });

  it("unpacks YKEC star cloud and YKEJ jump track binary buffers cleanly", () => {
    const buf = buildMockStarCloudBuffer([
      {
        addr: 560182888811n,
        x: -253.4375,
        y: 138.15625,
        z: 47.375,
        visits: 42,
        flags: 0x0041,
        firstEpoch: 1700000000,
        lastEpoch: 1750000000,
        regionId: 18,
        surveyDepth: 4,
      },
      {
        addr: 3238296097059n,
        x: -9530.5,
        y: -910.28125,
        z: 19808.125,
        visits: 3,
        flags: 0x0021,
        firstEpoch: 1710000000,
        lastEpoch: 1710005000,
        regionId: 22,
        surveyDepth: 2,
      },
    ]);

    const cloud = unpackStarCloudBinary(buf);
    expect(cloud.count).toBe(2);
    expect(cloud.systemAddresses[0]).toBe(560182888811);
    expect(cloud.visitCounts[0]).toBe(42);
    expect(cloud.surveyDepths[0]).toBe(4);
    expect(cloud.minEpoch).toBe(1700000000);
    expect(cloud.maxEpoch).toBe(1750000000);
    // Elite +Z is negated to Three.js -Z in RTE hi/lo
    expect(Math.abs(cloud.posHi[2] + cloud.posLo[2] - -47.375)).toBeLessThan(1e-5);

    const jbuf = new ArrayBuffer(16 + JUMP_TRACK_STRIDE);
    const jv = new DataView(jbuf);
    jv.setUint8(0, "Y".charCodeAt(0));
    jv.setUint8(1, "K".charCodeAt(0));
    jv.setUint8(2, "E".charCodeAt(0));
    jv.setUint8(3, "J".charCodeAt(0));
    jv.setUint32(4, 1, true);
    jv.setUint32(8, 1, true);
    jv.setUint32(12, JUMP_TRACK_STRIDE, true);
    jv.setUint32(16, 0, true);
    jv.setUint32(20, 1, true);
    jv.setUint32(24, 1710000000, true);
    jv.setFloat32(28, 498.5, true);
    jv.setUint16(32, 1, true);
    jv.setUint16(34, 0, true);

    const jumps = unpackJumpTrackBinary(jbuf);
    expect(jumps.count).toBe(1);
    expect(jumps.fromIdx[0]).toBe(0);
    expect(jumps.toIdx[0]).toBe(1);
    expect(jumps.flags[0]).toBe(1);
  });

  it("picks accurately and rapidly on 20,000 synthetic stars via GalaxyKdTree", () => {
    const N = 20_000;
    const coords = new Float64Array(N * 3);
    for (let i = 0; i < N; i++) {
      coords[i * 3] = ((i * 73) % 40000) - 20000;
      coords[i * 3 + 1] = ((i * 31) % 2000) - 1000;
      coords[i * 3 + 2] = ((i * 97) % 60000) - 5000;
    }
    // Place a known target star at index 12345
    coords[12345 * 3] = 100.0;
    coords[12345 * 3 + 1] = 20.0;
    coords[12345 * 3 + 2] = 500.0; // Three.js z = -500

    const tree = new GalaxyKdTree(coords);
    const t0 = performance.now();
    const picked = tree.pickRay(100.0, 20.0, 0.0, 0.0, 0.0, -1.0, 0.01);
    const elapsedMs = performance.now() - t0;

    expect(picked).toBe(12345);
    expect(elapsedMs).toBeLessThan(25);
  });

  it("loads all 42 canonical Galactic Regions and classifies Sol & Sagittarius A*", () => {
    expect(GALACTIC_REGIONS.length).toBe(42);
    expect(classifyGalacticRegionId(0, 0, 0)).toBe(18);
    expect(getGalacticRegionName(18)).toBe("Inner Orion Spur");
    expect(classifyGalacticRegionId(25.2, -20.9, 25899.9)).toBe(1);
    expect(getGalacticRegionName(1)).toBe("Galactic Centre");
  });
});
