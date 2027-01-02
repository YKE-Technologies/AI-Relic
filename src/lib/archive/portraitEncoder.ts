/**
 * Plan 102 M102.2 — Client-side square 256x256 portrait encoder for Codex Individuals
 * & Corporation emblems. Center-crops any PNG/JPG/WebP to a crisp square WebP (with
 * JPEG fallback if the runtime lacks WebP canvas export) under 512 KB.
 */

export interface EncodedPortrait {
  base64: string;
  mimeType: "image/webp" | "image/jpeg" | "image/png";
  byteLength: number;
  width: number;
  height: number;
}

export async function encodeSquarePortrait(
  file: File,
  size = 256
): Promise<EncodedPortrait> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Select a PNG, JPEG, or WebP image file.");
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode the selected image."));
      el.src = bitmapUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context unavailable.");
    }

    // Center-crop slightly bias-up (top 38%) for portraits so faces stay centered
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = Math.max(0, Math.floor((img.naturalWidth - side) / 2));
    const sy = Math.max(0, Math.floor((img.naturalHeight - side) * 0.25));

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

    let dataUrl = canvas.toDataURL("image/webp", 0.86);
    let mimeType: EncodedPortrait["mimeType"] = "image/webp";
    if (!dataUrl.startsWith("data:image/webp")) {
      dataUrl = canvas.toDataURL("image/jpeg", 0.88);
      mimeType = "image/jpeg";
    }

    const base64 = dataUrl.split(",")[1] ?? "";
    const byteLength = Math.floor((base64.length * 3) / 4);
    if (byteLength === 0 || byteLength > 524_288) {
      throw new Error(
        `Encoded portrait size (${Math.round(byteLength / 1024)} KB) exceeded the 512 KB storage limit.`
      );
    }

    return { base64, mimeType, byteLength, width: size, height: size };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}
