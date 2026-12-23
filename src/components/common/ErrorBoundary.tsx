/**
 * Error Boundary Component - Comprehensive error handling for BattleTech Customizer
 * Implements the documented error handling patterns
 */

import React, { Component, ErrorInfo, ReactNode } from 'react';

import { SvgIcon } from '@/components/ui/SvgIcon';
import { logger } from '@/utils/logger';

interface ErrorBoundaryState {
  hasError: boolean;
  error?: Error;
  errorInfo?: ErrorInfo;
  errorId?: string;
  canRecover: boolean;
  recoveryAttempts: number;
  reportStatus: 'idle' | 'pending' | 'success' | 'error';
}

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
  maxRecoveryAttempts?: number;
  componentName?: string;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  private static readonly MAX_RECOVERY_ATTEMPTS = 3;
  private mounted = false;
  private reportInFlight = false;
  private reportAttempt = 0;

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      canRecover: true,
      recoveryAttempts: 0,
      reportStatus: 'idle',
    };
  }

  override componentDidMount(): void {
    this.mounted = true;
  }

  override componentWillUnmount(): void {
    this.mounted = false;
    this.invalidateReport();
  }

  private invalidateReport(): void {
    this.reportAttempt += 1;
    this.reportInFlight = false;
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    // CRITICAL: Generate unique error ID for tracking
    const errorId = `error_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    // CRITICAL: Determine if error is recoverable
    const canRecover = ErrorBoundary.isRecoverableError(error);

    return {
      hasError: true,
      error,
      errorId,
      canRecover,
      recoveryAttempts: 0,
      reportStatus: 'idle',
    };
  }

  override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    this.invalidateReport();
    // CRITICAL: Log error for debugging
    logger.error(
      `[ErrorBoundary] Error caught in ${this.props.componentName || 'component'}:`,
      error,
    );
    logger.error('[ErrorBoundary] Error info:', errorInfo);

    // CRITICAL: Call custom error handler if provided
    if (this.props.onError) {
      this.props.onError(error, errorInfo);
    }

    // CRITICAL: Log error with unique ID for tracking
    this.logError(error, errorInfo);

    // CRITICAL: Update state with error info
    this.setState({
      errorInfo,
      canRecover: ErrorBoundary.isRecoverableError(error),
      reportStatus: 'idle',
    });
  }

  private static isRecoverableError(error: Error): boolean {
    // CRITICAL: Determine if error is recoverable based on error type
    const nonRecoverableErrors = ['SyntaxError', 'URIError'];

    // CRITICAL: Check error name
    if (nonRecoverableErrors.includes(error.name)) {
      return false;
    }

    // CRITICAL: Check error message for specific patterns
    const nonRecoverablePatterns = [
      'Maximum call stack size exceeded',
      'Out of memory',
      'Invalid JSON',
      'Unexpected token',
    ];

    const errorMessage = error.message.toLowerCase();
    if (
      nonRecoverablePatterns.some((pattern) =>
        errorMessage.includes(pattern.toLowerCase()),
      )
    ) {
      return false;
    }

    return true;
  }

  private logError(error: Error, errorInfo: ErrorInfo): void {
    // CRITICAL: Log error with comprehensive information
    const errorLog = {
      timestamp: new Date().toISOString(),
      errorId: this.state.errorId,
      componentName: this.props.componentName || 'Unknown',
      errorName: error.name,
      errorMessage: error.message,
      errorStack: error.stack,
      componentStack: errorInfo.componentStack,
      userAgent: navigator.userAgent,
      url: window.location.href,
      recoveryAttempts: this.state.recoveryAttempts,
    };

    // CRITICAL: Send to error logging service (if available)
    try {
      // This would integrate with an error logging service
      logger.error('[ErrorBoundary] Error log:', errorLog);

      // CRITICAL: Store in localStorage for debugging
      const errorLogs = JSON.parse(
        localStorage.getItem('errorLogs') || '[]',
      ) as Array<typeof errorLog>;
      errorLogs.push(errorLog);

      // CRITICAL: Keep only last 10 errors
      if (errorLogs.length > 10) {
        errorLogs.splice(0, errorLogs.length - 10);
      }

      localStorage.setItem('errorLogs', JSON.stringify(errorLogs));
    } catch (logError) {
      logger.error('[ErrorBoundary] Failed to log error:', logError);
    }
  }

  private handleRecovery = (): void => {
    this.invalidateReport();
    const maxAttempts =
      this.props.maxRecoveryAttempts || ErrorBoundary.MAX_RECOVERY_ATTEMPTS;

    if (this.state.recoveryAttempts >= maxAttempts) {
      logger.error('[ErrorBoundary] Maximum recovery attempts reached');
      this.setState({ canRecover: false, reportStatus: 'idle' });
      return;
    }

    logger.debug(
      `[ErrorBoundary] Attempting recovery (attempt ${this.state.recoveryAttempts + 1})`,
    );

    // CRITICAL: Attempt recovery by resetting state
    this.setState((prevState) => ({
      hasError: false,
      error: undefined,
      errorInfo: undefined,
      recoveryAttempts: prevState.recoveryAttempts + 1,
      reportStatus: 'idle',
    }));
  };

  private handleReset = (): void => {
    this.invalidateReport();
    logger.debug('[ErrorBoundary] Resetting component state');

    // CRITICAL: Reset to initial state
    this.setState({
      hasError: false,
      error: undefined,
      errorInfo: undefined,
      errorId: undefined,
      canRecover: true,
      recoveryAttempts: 0,
      reportStatus: 'idle',
    });
  };

  private handleReportError = async (): Promise<void> => {
    if (!this.mounted || !this.state.hasError || this.reportInFlight) return;
    this.reportInFlight = true;
    const attempt = ++this.reportAttempt;
    const errorId = this.state.errorId;
    this.setState({ reportStatus: 'pending' });
    const publishStatus = (reportStatus: 'success' | 'error'): void => {
      if (!this.mounted || attempt !== this.reportAttempt) return;
      this.setState((state) =>
        this.mounted &&
        attempt === this.reportAttempt &&
        state.hasError &&
        state.errorId === errorId
          ? { reportStatus }
          : null,
      );
    };
    // CRITICAL: Generate error report for user
    const errorReport = {
      errorId: this.state.errorId,
      componentName: this.props.componentName || 'Unknown',
      errorMessage: this.state.error?.message || 'Unknown error',
      timestamp: new Date().toISOString(),
      userAgent: navigator.userAgent,
      url: window.location.href,
    };

    // CRITICAL: Copy error report to clipboard
    try {
      if (typeof navigator.clipboard?.writeText !== 'function') {
        throw new Error('Clipboard API is unavailable');
      }
      await navigator.clipboard.writeText(JSON.stringify(errorReport, null, 2));
      publishStatus('success');
    } catch (clipboardError) {
      logger.error(
        '[ErrorBoundary] Failed to copy error report:',
        clipboardError,
      );
      publishStatus('error');
    } finally {
      if (attempt === this.reportAttempt) this.reportInFlight = false;
    }
  };

  override render(): ReactNode {
    if (this.state.hasError) {
      // CRITICAL: Custom fallback UI if provided
      if (this.props.fallback) {
        return this.props.fallback;
      }

      // CRITICAL: Default error UI with dark theme tokens
      return (
        <div className="error-boundary bg-surface-raised m-4 rounded-lg border border-red-500/40 p-6">
          <div className="mb-4 flex items-center">
            <div className="flex-shrink-0">
              <SvgIcon
                size="feature"
                className="h-8 w-8 text-red-400"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.732 16.5c-.77.833.192 2.5 1.732 2.5z"
                />
              </SvgIcon>
            </div>
            <div className="ml-3">
              <h3 className="text-lg font-medium text-red-400">
                Something went wrong
              </h3>
              <p className="text-text-theme-secondary text-sm">
                Error ID: {this.state.errorId}
              </p>
            </div>
          </div>

          <div className="mb-4">
            <p className="text-text-theme-primary text-sm">
              {this.state.error?.message || 'An unexpected error occurred'}
            </p>
            {this.props.componentName && (
              <p className="text-text-theme-secondary mt-1 text-xs">
                Component: {this.props.componentName}
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            {this.state.canRecover && (
              <button
                onClick={this.handleRecovery}
                className="min-h-[44px] rounded bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700"
              >
                Try Again ({this.state.recoveryAttempts + 1}/
                {this.props.maxRecoveryAttempts ||
                  ErrorBoundary.MAX_RECOVERY_ATTEMPTS}
                )
              </button>
            )}

            <button
              onClick={this.handleReset}
              className="bg-surface-base text-text-theme-primary border-border-theme hover:bg-surface-raised min-h-[44px] rounded border px-4 py-2 text-sm font-medium transition-colors"
            >
              Reset
            </button>

            <button
              onClick={this.handleReportError}
              disabled={this.state.reportStatus === 'pending'}
              aria-busy={this.state.reportStatus === 'pending'}
              className="bg-accent text-on-accent hover:bg-accent-hover min-h-[44px] rounded px-4 py-2 text-sm font-medium transition-colors disabled:cursor-wait disabled:opacity-60"
            >
              Report Error
            </button>
          </div>

          {this.state.reportStatus !== 'idle' && (
            <p
              role={this.state.reportStatus === 'error' ? 'alert' : 'status'}
              className={`mt-3 text-sm ${this.state.reportStatus === 'error' ? 'text-red-400' : 'text-text-theme-secondary'}`}
            >
              {this.state.reportStatus === 'pending'
                ? 'Copying error report...'
                : this.state.reportStatus === 'success'
                  ? 'Error report copied to clipboard. Please include this in your bug report.'
                  : 'Failed to copy error report. Please take a screenshot of this error.'}
            </p>
          )}

          {process.env.NODE_ENV === 'development' && this.state.error && (
            <details className="mt-4">
              <summary className="text-text-theme-secondary hover:text-text-theme-primary cursor-pointer text-sm">
                Show Error Details (Development)
              </summary>
              <pre className="bg-surface-base border-border-theme mt-2 max-h-40 overflow-auto rounded border p-3 text-xs text-red-400">
                {this.state.error.stack}
              </pre>
            </details>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}

// CRITICAL: Higher-order component for easy error boundary wrapping
export function withErrorBoundary<P extends object>(
  Component: React.ComponentType<P>,
  errorBoundaryProps?: Omit<ErrorBoundaryProps, 'children'>,
) {
  return function WithErrorBoundary(props: P): React.ReactElement {
    return (
      <ErrorBoundary
        componentName={Component.displayName || Component.name}
        {...errorBoundaryProps}
      >
        <Component {...props} />
      </ErrorBoundary>
    );
  };
}

// CRITICAL: Hook for error boundary context
export function useErrorBoundary(): {
  error: Error | null;
  handleError: (error: Error, errorInfo: ErrorInfo) => void;
  clearError: () => void;
  hasError: boolean;
} {
  const [error, setError] = React.useState<Error | null>(null);

  const handleError = React.useCallback(
    (error: Error, errorInfo: ErrorInfo) => {
      logger.error('[useErrorBoundary] Error caught:', error, errorInfo);
      setError(error);
    },
    [],
  );

  const clearError = React.useCallback(() => {
    setError(null);
  }, []);

  return {
    error,
    handleError,
    clearError,
    hasError: error !== null,
  };
}
