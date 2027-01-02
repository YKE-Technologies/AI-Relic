import { useRef, useState } from "react";
import { Camera, Loader2, Trash2, User } from "lucide-react";
import { encodeSquarePortrait } from "../../lib/archive/portraitEncoder";
import {
  deleteLoreMedia,
  uploadLoreMedia,
  type LoreMediaItem,
} from "../../lib/ipc";
import { RoleGate } from "../auth/RoleGate";

function initialsFromTitle(title: string): string {
  const words = title
    .replace(/[^A-Za-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^(the|of|and|for|in|at|to)$/i.test(w));
  if (words.length === 0) return "ED";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

export interface LorePortraitSlotProps {
  targetKey: string;
  title: string;
  subtitle?: string;
  media?: LoreMediaItem | null;
  size?: "sm" | "md" | "lg";
  allowUpload?: boolean;
  onUpdated?: (item: LoreMediaItem | null) => void;
  onError?: (msg: string) => void;
}

const SIZE_CLASSES: Record<"sm" | "md" | "lg", string> = {
  sm: "w-11 h-11 text-xs",
  md: "w-16 h-16 text-sm",
  lg: "w-28 h-28 text-xl",
};

/**
 * Plan 102 M102.2 — Synced Portrait / Emblem Frame with Role-Gated Upload Overlay.
 * Displays the global Supabase-synced `256x256` WebP portrait when present or a clean
 * monochrome monogram fallback. Upload/delete controls only render for Admins & Moderators.
 */
export function LorePortraitSlot({
  targetKey,
  title,
  subtitle,
  media,
  size = "md",
  allowUpload = true,
  onUpdated,
  onError,
}: LorePortraitSlotProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);

  const handleFileChange = async (file: File | null | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const encoded = await encodeSquarePortrait(file, 256);
      const saved = await uploadLoreMedia({
        targetKey,
        dataBase64: encoded.base64,
        mimeType: encoded.mimeType,
        caption: title,
        credit: subtitle ?? "",
      });
      onUpdated?.(saved);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setBusy(true);
    try {
      await deleteLoreMedia(targetKey);
      onUpdated?.(null);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`relative shrink-0 overflow-hidden border border-line-strong bg-surface-canvas flex items-center justify-center group select-none ${SIZE_CLASSES[size]}`}
    >
      {media?.mediaUrl ? (
        <img
          src={media.mediaUrl}
          alt={title}
          loading="lazy"
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="flex flex-col items-center justify-center text-ink-tertiary font-mono-tabular">
          {size === "lg" ? (
            <>
              <User className="w-7 h-7 text-ink-tertiary/70 mb-0.5" />
              <span className="text-micro tracking-[0.18em] text-ink-secondary font-semibold">
                {initialsFromTitle(title)}
              </span>
            </>
          ) : (
            <span className="tracking-[0.14em] font-semibold text-ink-secondary">
              {initialsFromTitle(title)}
            </span>
          )}
        </div>
      )}

      {busy && (
        <div className="absolute inset-0 bg-surface-canvas/85 flex items-center justify-center">
          <Loader2 className="w-4 h-4 text-accent-hi animate-spin" />
        </div>
      )}

      {allowUpload && (
        <RoleGate capability="upload_global_media">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => void handleFileChange(e.target.files?.[0])}
          />
          <div className="absolute inset-0 bg-surface-canvas/75 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center justify-center gap-1">
            <button
              type="button"
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation();
                inputRef.current?.click();
              }}
              title={
                media?.mediaUrl
                  ? `Replace global portrait for ${title}`
                  : `Upload global portrait for ${title}`
              }
              className="p-1.5 border border-accent bg-surface-panel/95 text-accent-hi hover:bg-accent/20 cursor-pointer disabled:opacity-40"
            >
              <Camera className="w-3.5 h-3.5" />
            </button>
            {media?.mediaUrl && size !== "sm" && (
              <button
                type="button"
                disabled={busy}
                onClick={(e) => void handleDelete(e)}
                title={`Remove global portrait for ${title}`}
                className="p-1.5 border border-status-critical/70 bg-surface-panel/95 text-status-warning hover:bg-status-critical/20 cursor-pointer disabled:opacity-40"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </RoleGate>
      )}
    </div>
  );
}
