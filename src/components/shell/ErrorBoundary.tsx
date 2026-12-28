import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, Check, Copy, RefreshCw, RotateCcw } from "lucide-react";
import {
  formatDiagnosticReport,
  recordDiagnosticError,
} from "../../lib/diagnostics/errorReporter";
import { useAppStore } from "../../store/appStore";

interface Props {
  children: ReactNode;
  inline?: boolean;
}

interface State {
  hasError: boolean;
  message: string;
  stack: string;
  copied: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: "",
    stack: "",
    copied: false,
  };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return {
      hasError: true,
      message: error?.message || "Unexpected render fault",
      stack: error?.stack || "",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    recordDiagnosticError({
      source: "react_boundary",
      title: "UI Render Fault",
      message: error?.message || "Unexpected render fault",
      stack: `${error?.stack ?? ""}\n${info.componentStack ?? ""}`.trim(),
      pushToast: false,
    });
  }

  handleCopy = () => {
    const report = formatDiagnosticReport({
      source: "react_boundary",
      title: "UI Render Fault",
      message: this.state.message,
      stack: this.state.stack,
    });
    void navigator.clipboard?.writeText(report);
    this.setState({ copied: true });
    window.setTimeout(() => this.setState({ copied: false }), 2000);
  };

  handleResetDashboard = () => {
    useAppStore.getState().setActiveView("dashboard");
    this.setState({ hasError: false, message: "", stack: "", copied: false });
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    const containerCls = this.props.inline
      ? "flex-1 min-h-0 w-full bg-surface-canvas text-ink flex items-center justify-center p-6 font-mono-tabular overflow-y-auto"
      : "h-screen w-screen bg-surface-canvas text-ink flex items-center justify-center p-6 font-mono-tabular";
    return (
      <div className={containerCls}>
        <div className="max-w-lg w-full bg-surface-panel border border-status-critical/60 p-5 space-y-4 shadow-2xl">
          <div className="flex items-center gap-2.5 text-sm uppercase tracking-[0.14em] text-status-critical">
            <AlertTriangle className="w-5 h-5 text-status-critical shrink-0" />
            <span>Containment Fault // View Recovery</span>
          </div>

          <p className="text-xs font-sans text-ink leading-relaxed">
            A panel encountered an unexpected error. Copy the diagnostic report
            below and send it to your YTEC Architect, then reset to Dashboard.
          </p>

          <div className="bg-surface-canvas border border-hairline p-3 text-caption text-status-critical break-words max-h-36 overflow-y-auto">
            {this.state.message}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-caption">
            <button
              type="button"
              onClick={this.handleCopy}
              className="px-3 py-1.5 border border-accent/60 bg-accent/15 hover:bg-accent/25 text-accent-hi inline-flex items-center gap-1.5 uppercase cursor-pointer"
            >
              {this.state.copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-status-complete" />
                  <span>Copied Report</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Diagnostic Report</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={this.handleResetDashboard}
              className="px-3 py-1.5 border border-status-complete/60 bg-status-complete/15 hover:bg-status-complete/25 text-status-complete inline-flex items-center gap-1.5 uppercase cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Return to Dashboard</span>
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3 py-1.5 border border-line-strong bg-surface-elevated text-ink-secondary hover:text-ink inline-flex items-center gap-1.5 uppercase cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reload App</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
