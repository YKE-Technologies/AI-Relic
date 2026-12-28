import { useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Hammer,
  Info,
  Ship,
  Swords,
  Truck,
} from "lucide-react";
import { formatDiagnosticReport } from "../../lib/diagnostics/errorReporter";
import type { AppNotificationEvent } from "../../lib/notifications/events";
import { useAppStore } from "../../store/appStore";
import { useToastStore } from "../../store/toastStore";
import { Toast, type ToastTone } from "../ui";

function mapTone(sev: AppNotificationEvent["severity"]): ToastTone {
  switch (sev) {
    case "success":
      return "success";
    case "warning":
      return "warning";
    case "critical":
      return "critical";
    default:
      return "info";
  }
}

function categoryIcon(event: AppNotificationEvent) {
  const cls = "w-3.5 h-3.5 shrink-0";
  switch (event.category) {
    case "construction":
      return event.type === "construction_completed" ? (
        <CheckCircle2 className={`${cls} text-status-complete`} />
      ) : (
        <Hammer className={`${cls} text-accent-hi`} />
      );
    case "combat":
      return <Swords className={`${cls} text-status-warning`} />;
    case "carrier":
      return <Ship className={`${cls} text-accent-hi`} />;
    case "trade":
      return <Truck className={`${cls} text-status-complete`} />;
    case "bgs":
      return <Activity className={`${cls} text-status-active`} />;
    default:
      return <Info className={`${cls} text-ink-secondary`} />;
  }
}

function ToastCard({ toast }: { toast: AppNotificationEvent }) {
  const dismissToast = useToastStore((s) => s.dismissToast);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setSelectedBodyId = useAppStore((s) => s.setSelectedBodyId);
  const [hovered, setHovered] = useState(false);
  const [copied, setCopied] = useState(false);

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

  const canCopy = toast.severity === "critical" || toast.severity === "warning";

  return (
    <Toast
      tone={mapTone(toast.severity)}
      title={toast.title}
      detail={toast.detail}
      category={toast.category}
      icon={categoryIcon(toast)}
      onOpen={toast.actionView ? handleOpen : undefined}
      onCopy={
        canCopy
          ? () => {
              const report = formatDiagnosticReport({
                title: toast.title,
                message: toast.detail,
                source: `toast:${toast.category}`,
                timestamp: new Date(toast.createdAtMs).toISOString(),
              });
              void navigator.clipboard?.writeText(report);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1800);
            }
          : undefined
      }
      copied={copied}
      onDismiss={() => dismissToast(toast.id)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    />
  );
}

export function ToastViewport() {
  const visible = useToastStore((s) => s.visible);
  if (visible.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-9 right-4 z-[var(--z-toast)] flex flex-col gap-2 pointer-events-none"
    >
      {visible.map((toast) => (
        <ToastCard key={toast.id} toast={toast} />
      ))}
    </div>
  );
}
