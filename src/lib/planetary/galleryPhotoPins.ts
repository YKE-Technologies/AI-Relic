import type { GalleryPhotoPin } from "../ipc";

export interface GalleryPhotoPinCandidate {
  messageId: string;
  fileName: string;
  caption?: string | null;
  authorCmdr: string;
  authorHandle?: string | null;
  systemAddress?: number | null;
  systemName?: string | null;
  bodyId?: number | null;
  bodyName?: string | null;
  latitudeDeg?: number | null;
  longitudeDeg?: number | null;
  altitudeM?: number | null;
  headingDeg?: number | null;
  shipType?: string | null;
  capturedAt?: string | null;
  createdAt: string;
  dataUrl: string;
  width?: number | null;
  height?: number | null;
}

export interface GalleryPhotoPinTarget {
  systemAddress: number;
  systemName?: string | null;
  bodyId: number;
  bodyName?: string | null;
}

function norm(s: string | null | undefined): string {
  return (s ?? "").trim().toLowerCase();
}

/**
 * Plan 57 M57.2: Filters gallery photo candidates to a single system + body,
 * strictly excluding entries without finite latitude and longitude (D2: no guessed geotags).
 */
export function filterGalleryPhotoPins(
  candidates: readonly GalleryPhotoPinCandidate[],
  target: GalleryPhotoPinTarget
): GalleryPhotoPin[] {
  const targetSysName = norm(target.systemName);
  const targetBodyName = norm(target.bodyName);

  const out: GalleryPhotoPin[] = [];
  for (const c of candidates) {
    if (
      typeof c.latitudeDeg !== "number" ||
      typeof c.longitudeDeg !== "number" ||
      !Number.isFinite(c.latitudeDeg) ||
      !Number.isFinite(c.longitudeDeg)
    ) {
      continue;
    }

    const systemMatches =
      c.systemAddress != null
        ? c.systemAddress === target.systemAddress
        : targetSysName.length > 0 && norm(c.systemName) === targetSysName;
    if (!systemMatches) {
      continue;
    }

    const bodyMatches =
      c.bodyId === target.bodyId ||
      (targetBodyName.length > 0 && norm(c.bodyName) === targetBodyName);
    if (!bodyMatches) {
      continue;
    }

    out.push({
      messageId: c.messageId,
      fileName: c.fileName,
      caption: c.caption ?? "",
      authorCmdr: c.authorCmdr,
      authorHandle: c.authorHandle ?? null,
      systemAddress: c.systemAddress ?? target.systemAddress,
      systemName: c.systemName ?? target.systemName ?? null,
      bodyId: c.bodyId ?? target.bodyId,
      bodyName: c.bodyName ?? target.bodyName ?? null,
      latitudeDeg: c.latitudeDeg,
      longitudeDeg: c.longitudeDeg,
      altitudeM: c.altitudeM ?? null,
      headingDeg: c.headingDeg ?? null,
      shipType: c.shipType ?? null,
      capturedAt: c.capturedAt ?? null,
      createdAt: c.createdAt,
      dataUrl: c.dataUrl,
      width: c.width ?? null,
      height: c.height ?? null,
    });
  }
  return out;
}
