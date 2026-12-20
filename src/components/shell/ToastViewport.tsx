import { useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Hammer,
  Info,
  Ship,
  Swords,
  Truck,
  X,
} from "lucide-react";
import type { AppNotificationEvent } from "../../lib/notifications/events";
import { useAppStore } from "../../store/appStore";
import { useToastStore } from "../../store/toastStore";

function severityBorder(sev: AppNotificationEvent["severity"]): string {
  switch (sev) {
    case "success":
      return "border-l-[#4FB39A]";
    case "warning":
      return "border-l-[#D99B38]";
    case "critical":
      return "border-l-[#D93848]";
    default:
      return "border-l-[#3B9EFF]";
  }
}

function categoryIcon(event: AppNotificationEvent) {
  const cls = "w-3.5 h-3.5 shrink-0";
  switch (event.category) {
    case "construction":
      return event.type === "construction_completed" ? (
        <CheckCircle2 className={`${cls} text-[#4FB39A]`} />
      ) : (
        <Hammer className={`${cls} text-[#6CC6FF]`} />
      );
    case "combat":
      return <Swords className={`${cls} text-[#F04E5E]`} />;
    case "carrier":
      return <Ship className={`${cls} text-[#6CC6FF]`} />;
    case "trade":
      return <Truck className={`${cls} text-[#4FB39A]`} />;
    case "bgs":
      return <Activity className={`${cls} text-[#F5C97B]`} />;
    default:
      return <Info className={`${cls} text-[#8B93A7]`} />;
  }
}

function ToastCard({ toast }: { toast: AppNotificationEvent }) {
  const dismissToast = useToastStore((s) => s.dismissToast);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setSelectedBodyId = useAppStore((s) => s.setSelectedBodyId);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (hovered) return;
    const timer = window.setTimeout(() => {
      dismissToast(toast.id);
    }, toast.durationMs);
    return () => window.clearTimeout(timer);
  }, [toast.id, toast.durationMs, hovered, dismissToast]);

  const handleOpen = () => {
    if (toast.actionBodyId != null) {
      setSelectedBodyId(toast.actionBodyId);
    }
    if (toast.actionView) {
      setActiveView(toast.actionView);
    }
    dismissToast(toast.id);
  };

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`pointer-events-auto w-80 bg-[#11141C]/96 border border-[#2B3345] border-l-2 ${severityBorder(toast.severity)} shadow-[0_12px_32px_rgba(0,0,0,0.6)] backdrop-blur-sm transition-all`}
    >
      <div className="flex items-start gap-2.5 px-3 py-2.5">
        <div className="mt-0.5">{categoryIcon(toast)}</div>
        <button
          type="button"
          onClick={toast.actionView ? handleOpen : undefined}
          className={`flex-1 min-w-0 text-left ${
            toast.actionView ? "cursor-pointer group" : "cursor-default"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-display font-semibold text-[#EEF1F7] group-hover:text-[#6CC6FF] transition-colors truncate">
              {toast.title}
            </span>
            <span className="text-[9px] font-mono-tabular uppercase text-[#656E85] shrink-0">
              {toast.category}
            </span>
          </div>
          <p className="text-[11px] text-[#9AA3B8] leading-snug mt-0.5 break-words">
            {toast.detail}
          </p>
        </button>
        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={() => dismissToast(toast.id)}
          className="text-[#656E85] hover:text-[#EEF1F7] p-0.5 cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export function ToastViewport() {
  const visible = useToastStore((s) => s.visible);

  if (visible.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-16 right-4 z-[60] flex flex-col-reverse gap-2"
    >
      {visible.map((t) => (
        <ToastCard key={t.id} toast={t} />
      ))}
    </div>
  );
}
