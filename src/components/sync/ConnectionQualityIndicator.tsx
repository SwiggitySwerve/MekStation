/**
 * ConnectionQualityIndicator Component
 * Displays connection quality metrics for P2P sync.
 *
 * @spec openspec/changes/add-p2p-vault-sync/specs/vault-sync/spec.md
 */
import React, { useState, useEffect } from 'react';

import { ConnectionState } from '@/lib/p2p/types';

// =============================================================================
// Types
// =============================================================================

export type ConnectionQuality =
  | 'excellent'
  | 'good'
  | 'fair'
  | 'poor'
  | 'disconnected';

interface ConnectionQualityIndicatorProps {
  /** Current connection state */
  connectionState: ConnectionState;
  /** Number of connected peers */
  peerCount: number;
  /** Show detailed info on hover/click */
  showDetails?: boolean;
  /** Additional CSS classes */
  className?: string;
}

interface QualityInfo {
  quality: ConnectionQuality;
  label: string;
  color: string;
  bgColor: string;
  bars: number; // 0-4
}

interface RetryState {
  readonly isRetrying: boolean;
  readonly attempts: number;
  readonly maxAttempts: number;
}

const disconnectedRetryState: RetryState = {
  isRetrying: false,
  attempts: 0,
  maxAttempts: 5,
};

async function readRetryState(): Promise<RetryState> {
  const { getRetryState } = await import('@/lib/p2p/SyncProvider');
  return getRetryState();
}

// =============================================================================
// Quality Assessment
// =============================================================================

function assessQuality(
  connectionState: ConnectionState,
  peerCount: number,
  retryAttempts: number,
): QualityInfo {
  // Disconnected
  if (connectionState === ConnectionState.Disconnected) {
    return {
      quality: 'disconnected',
      label: 'Disconnected',
      color: 'text-text-theme-muted',
      bgColor: 'bg-text-theme-muted/30',
      bars: 0,
    };
  }

  // Connecting (a retry keeps the room, so it reads as Connecting + attempts)
  if (connectionState === ConnectionState.Connecting) {
    return {
      quality: 'fair',
      label: retryAttempts > 0 ? 'Reconnecting' : 'Connecting',
      color: 'text-amber-400',
      bgColor: 'bg-amber-400/30',
      bars: 2,
    };
  }

  // Error state
  if (connectionState === ConnectionState.Error) {
    return {
      quality: 'poor',
      label: 'Connection Error',
      color: 'text-red-400',
      bgColor: 'bg-red-400/30',
      bars: 1,
    };
  }

  // Connected - assess quality based on peers and retry state
  if (retryAttempts > 0) {
    return {
      quality: 'fair',
      label: 'Reconnecting',
      color: 'text-amber-400',
      bgColor: 'bg-amber-400/30',
      bars: 2,
    };
  }

  if (peerCount === 0) {
    return {
      quality: 'good',
      label: 'Connected (No peers)',
      color: 'text-cyan-400',
      bgColor: 'bg-cyan-400/30',
      bars: 3,
    };
  }

  if (peerCount >= 1) {
    return {
      quality: 'excellent',
      label: `Connected (${peerCount} peer${peerCount > 1 ? 's' : ''})`,
      color: 'text-emerald-400',
      bgColor: 'bg-emerald-400/30',
      bars: 4,
    };
  }

  return {
    quality: 'good',
    label: 'Connected',
    color: 'text-emerald-400',
    bgColor: 'bg-emerald-400/30',
    bars: 3,
  };
}

// =============================================================================
// Signal Bars
// =============================================================================

interface SignalBarsProps {
  bars: number;
  color: string;
}

function SignalBars({ bars, color }: SignalBarsProps): React.ReactElement {
  return (
    <div className="flex h-4 items-end gap-0.5">
      {[1, 2, 3, 4].map((level) => (
        <div
          key={level}
          className={`w-1 rounded-sm transition-colors ${level <= bars ? color : 'bg-text-theme-muted/20'} `}
          style={{ height: `${level * 25}%` }}
        />
      ))}
    </div>
  );
}

// =============================================================================
// Component
// =============================================================================

export function ConnectionQualityIndicator({
  connectionState,
  peerCount,
  showDetails = true,
  className = '',
}: ConnectionQualityIndicatorProps): React.ReactElement {
  const [retryState, setRetryState] = useState(disconnectedRetryState);
  const [isExpanded, setIsExpanded] = useState(false);

  // Poll retry state when connecting or in error
  useEffect(() => {
    if (
      connectionState === ConnectionState.Connecting ||
      connectionState === ConnectionState.Error
    ) {
      const interval = setInterval(() => {
        void readRetryState()
          .then(setRetryState)
          .catch(() => {
            setRetryState(disconnectedRetryState);
          });
      }, 1000);
      return () => clearInterval(interval);
    }
    setRetryState(disconnectedRetryState);
    return undefined;
  }, [connectionState]);

  const qualityInfo = assessQuality(
    connectionState,
    peerCount,
    retryState.attempts,
  );

  return (
    <div className={`relative ${className}`}>
      {/* Main indicator button */}
      <button
        onClick={() => showDetails && setIsExpanded(!isExpanded)}
        className={`flex items-center gap-2 rounded-md px-2 py-1 transition-colors ${showDetails ? 'hover:bg-surface-raised/50 cursor-pointer' : 'cursor-default'} ${isExpanded ? 'bg-surface-raised/50' : ''} `}
        aria-label={`Connection quality: ${qualityInfo.label}`}
        aria-expanded={showDetails ? isExpanded : undefined}
      >
        <SignalBars bars={qualityInfo.bars} color={qualityInfo.bgColor} />
        <span className={`text-xs font-medium ${qualityInfo.color}`}>
          {connectionState === ConnectionState.Connected
            ? peerCount > 0
              ? `${peerCount}`
              : '0'
            : connectionState === ConnectionState.Connecting
              ? '...'
              : ''}
        </span>
      </button>

      {/* Details popover */}
      {showDetails && isExpanded && (
        <div className="bg-surface-raised border-border-theme-subtle absolute top-full right-0 z-50 mt-1 w-56 rounded-lg border p-3 shadow-lg">
          <div className="space-y-3">
            {/* Status */}
            <div className="flex items-center justify-between">
              <span className="text-text-theme-muted text-xs">Status</span>
              <span className={`text-xs font-medium ${qualityInfo.color}`}>
                {qualityInfo.label}
              </span>
            </div>

            {/* Quality bar */}
            <div className="space-y-1">
              <span className="text-text-theme-muted text-xs">
                Signal Quality
              </span>
              <div className="flex items-center gap-2">
                <div className="bg-surface-base h-1.5 flex-1 overflow-hidden rounded-full">
                  <div
                    className={`h-full rounded-full transition-all ${qualityInfo.bgColor}`}
                    style={{ width: `${(qualityInfo.bars / 4) * 100}%` }}
                  />
                </div>
                <span className={`text-xs ${qualityInfo.color}`}>
                  {qualityInfo.bars}/4
                </span>
              </div>
            </div>

            {/* Peer count */}
            <div className="flex items-center justify-between">
              <span className="text-text-theme-muted text-xs">Peers</span>
              <span className="text-text-theme-primary text-xs">
                {peerCount} connected
              </span>
            </div>

            {/* Retry info */}
            {retryState.isRetrying && (
              <div className="flex items-center justify-between">
                <span className="text-text-theme-muted text-xs">Retry</span>
                <span className="text-xs text-amber-400">
                  {retryState.attempts}/{retryState.maxAttempts}
                </span>
              </div>
            )}

            {/* Connection type */}
            <div className="flex items-center justify-between">
              <span className="text-text-theme-muted text-xs">Type</span>
              <span className="text-text-theme-secondary text-xs">
                WebRTC P2P
              </span>
            </div>
          </div>

          {/* Close hint */}
          <div className="border-border-theme-subtle/50 mt-3 border-t pt-2">
            <p className="text-text-theme-muted text-center text-[10px]">
              Click outside to close
            </p>
          </div>
        </div>
      )}

      {/* Click outside handler */}
      {isExpanded && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => setIsExpanded(false)}
          aria-hidden="true"
        />
      )}
    </div>
  );
}

export default ConnectionQualityIndicator;
