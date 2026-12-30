import ytecLogoUrl from "../../assets/ytec-logo.png";
import type { FusionThermalMode } from "../../lib/types";

interface FusionCoreBadgeProps {
  mode: FusionThermalMode;
  size?: number;
}

export function FusionCoreBadge({ mode, size = 28 }: FusionCoreBadgeProps) {
  const thermal =
    mode === "sync_lock"
      ? {
          dotCls: "bg-accent-hi",
          kelvin: "11,400 K · Sync Lock",
        }
      : mode === "thermal_alert"
        ? {
            dotCls: "bg-status-active",
            kelvin: "4,800 K · Thermal Alert",
          }
        : {
            dotCls: "bg-status-critical",
            kelvin: "2,400 K · Standby",
          };

  return (
    <div
      data-tauri-drag-region
      className="relative flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      title={`YKE Technologies // ${thermal.kelvin}`}
    >
      <img
        src={ytecLogoUrl}
        alt="YKE Technologies"
        draggable={false}
        className="w-[84%] h-[84%] object-contain pointer-events-none select-none"
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-0 right-0 w-1.5 h-1.5 rounded-full ${thermal.dotCls}`}
      />
    </div>
  );
}
