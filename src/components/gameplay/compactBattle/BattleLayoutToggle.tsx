/**
 * Live battles use the full window. A desktop player can bring back site
 * navigation for this session independently of browser fullscreen.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import React, { useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { useTacticalViewport } from '@/hooks/gameplay/useTacticalViewport';

import styles from './CompactBattle.module.css';

export interface IBattleLayoutToggle {
  readonly showNavigation: boolean;
  readonly toggle: () => void;
}

interface IBattlePresentation {
  readonly compact: boolean;
  readonly phoneLayout: boolean;
  readonly battleLayout: IBattleLayoutToggle | undefined;
}

export function useBattlePresentation(
  sessionId: string,
  enabled: boolean,
): IBattlePresentation {
  const { breakpoint } = useTacticalViewport();
  const phoneLayout =
    breakpoint === 'phone' || breakpoint === 'constrained-height';
  const constrained = phoneLayout || breakpoint === 'tablet';
  // Changing navigation never replaces the board or the active order.
  const [navigationSession, setNavigationSession] = useState<string | null>(
    null,
  );
  const showNavigation = navigationSession === sessionId;
  return {
    compact: enabled && constrained,
    phoneLayout,
    battleLayout:
      enabled && !constrained
        ? {
            showNavigation,
            toggle: () =>
              setNavigationSession(showNavigation ? null : sessionId),
          }
        : undefined,
  };
}

export function BattleLayoutToggle({
  control,
  iconOnly = false,
}: {
  readonly control: IBattleLayoutToggle;
  readonly iconOnly?: boolean;
}): React.ReactElement {
  const label = control.showNavigation
    ? 'Hide site navigation'
    : 'Show site navigation';
  return (
    <button
      type="button"
      onClick={control.toggle}
      data-testid="battle-layout-toggle"
      className={styles.link}
      aria-label={label}
      title={label}
      aria-pressed={control.showNavigation}
    >
      {iconOnly ? <AppIcon name="folder" className="size-5" /> : label}
    </button>
  );
}
