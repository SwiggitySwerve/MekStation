/**
 * SyncStatusIndicator Component
 * Compact indicator showing P2P sync connection status and peer count.
 */
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { ConnectionState } from '@/lib/p2p/types';

// =============================================================================
// Types
// =============================================================================

interface SyncStatusIndicatorProps {
  /** Current connection state */
  connectionState: ConnectionState;
  /** Number of connected peers (excluding self) */
  peerCount: number;
  /** Additional CSS classes */
  className?: string;
}

// =============================================================================
// Status Configuration
// =============================================================================

interface StatusConfig {
  dotColor: string;
  pulseColor: string;
  label: string;
  showPulse: boolean;
}

function getStatusConfig(
  state: ConnectionState,
  peerCount: number,
): StatusConfig {
  switch (state) {
    case ConnectionState.Connected:
      return {
        dotColor: 'bg-emerald-500',
        pulseColor: 'bg-emerald-400',
        label:
          peerCount > 0
            ? `${peerCount} peer${peerCount !== 1 ? 's' : ''}`
            : 'Connected',
        showPulse: false,
      };
    case ConnectionState.Connecting:
      return {
        dotColor: 'bg-amber-500',
        pulseColor: 'bg-amber-400',
        label: 'Connecting',
        showPulse: true,
      };
    case ConnectionState.Error:
      return {
        dotColor: 'bg-red-500',
        pulseColor: 'bg-red-400',
        label: 'Error',
        showPulse: false,
      };
    case ConnectionState.Disconnected:
    default:
      return {
        dotColor: 'bg-surface-raised',
        pulseColor: 'bg-surface-raised',
        label: 'Offline',
        showPulse: false,
      };
  }
}

// =============================================================================
// Component
// =============================================================================

export function SyncStatusIndicator({
  connectionState,
  peerCount,
  className = '',
}: SyncStatusIndicatorProps): React.ReactElement {
  const config = getStatusConfig(connectionState, peerCount);

  return (
    <span
      role="status"
      className={`inline-flex items-center gap-2 ${className}`}
      aria-label={`Sync status: ${config.label}`}
    >
      {/* Status dot with optional pulse */}
      <span className="relative flex h-2.5 w-2.5">
        {config.showPulse && (
          <span
            className={`absolute inline-flex h-full w-full rounded-full ${config.pulseColor} animate-ping opacity-75`}
          />
        )}
        <span
          className={`relative inline-flex h-2.5 w-2.5 rounded-full ${config.dotColor}`}
        />
      </span>

      {/* Status label */}
      <span className="text-text-theme-secondary text-sm font-medium">
        {config.label}
      </span>

      {/* Connection icon */}
      <AppIcon name="network" size="inline" className="text-text-theme-muted" />
    </span>
  );
}
