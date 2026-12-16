import { useCallback, useEffect, useState } from 'react';

import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';

/**
 * True when the browser can create a WebGL context. The probe context is
 * released straight away so it does not count against the context limit.
 */
export function detectWebGLSupport(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const context =
      canvas.getContext('webgl2') ?? canvas.getContext('webgl') ?? null;
    if (!context) return false;
    context.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export type BattleView3dStatus =
  | 'off'
  | 'checking'
  | 'active'
  | 'unsupported'
  | 'context-lost';

export interface BattleView3dMode {
  /** The persisted user preference (the toggle's pressed state). */
  readonly enabled: boolean;
  readonly status: BattleView3dStatus;
  /** Render the Orbit scene instead of the SVG board. */
  readonly active: boolean;
  /** Fallback notice when the preference is on but Orbit cannot render. */
  readonly notice: string | null;
  readonly toggle: () => void;
  readonly markContextLost: () => void;
}

const NOTICES: Partial<Record<BattleView3dStatus, string>> = {
  unsupported:
    'Orbit is unavailable because this browser cannot start WebGL. Showing the playable map instead.',
  'context-lost':
    'Orbit stopped because the WebGL context was lost. Showing the playable map instead.',
};

/**
 * Opt-in Orbit inspection state: the persisted Orbit preference, a one-time
 * WebGL support check, and a session-scoped context-lost fallback. Turning
 * the toggle off and on again retries after a lost context.
 */
export function useBattleView3dMode(
  detect: () => boolean = detectWebGLSupport,
): BattleView3dMode {
  const enabled = useTacticalSettingsStore((state) => state.battleView3d);
  const setEnabled = useTacticalSettingsStore((state) => state.setBattleView3d);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    if (enabled && supported === null) setSupported(detect());
  }, [enabled, supported, detect]);

  const status: BattleView3dStatus = !enabled
    ? 'off'
    : supported === null
      ? 'checking'
      : !supported
        ? 'unsupported'
        : contextLost
          ? 'context-lost'
          : 'active';

  const toggle = useCallback(() => {
    if (!enabled) setContextLost(false);
    setEnabled(!enabled);
  }, [enabled, setEnabled]);
  const markContextLost = useCallback(() => setContextLost(true), []);

  return {
    enabled,
    status,
    active: status === 'active',
    notice: NOTICES[status] ?? null,
    toggle,
    markContextLost,
  };
}
