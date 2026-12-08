import React from "react";
import { STORAGE_KEY } from "../../config";

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || "An unexpected rendering error occurred.",
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error("[Signature Minds ErrorBoundary]", error, info.componentStack);
  }

  handleClearAndReload = (): void => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
    window.location.reload();
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--sm-canvas)] text-[var(--sm-ink)]">
          <div className="max-w-lg w-full rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-8 space-y-5">
            <h1 className="font-editorial text-2xl font-semibold text-[var(--sm-terracotta)]">
              Session Recovery Required
            </h1>
            <p className="text-sm text-[var(--sm-ink-secondary)] leading-relaxed">
              The assessment encountered an unexpected state error and paused to protect your browser session.
            </p>
            <div className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-muted)] p-3 font-mono text-xs text-[var(--sm-ink)] break-words">
              {this.state.errorMessage}
            </div>
            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={this.handleClearAndReload}
                className="px-4 py-2.5 rounded-lg text-sm font-medium bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 transition-opacity cursor-pointer"
              >
                Clear Cached Session &amp; Reload
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2.5 rounded-lg text-sm font-medium border border-[var(--sm-border)] bg-[var(--sm-card)] text-[var(--sm-ink)] hover:bg-[var(--sm-muted)] transition-colors cursor-pointer"
              >
                Reload Without Clearing
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
