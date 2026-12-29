import React from 'react';

import type { AppIconName } from '@/components/ui/AppIcon';
import type { GameSide } from '@/types/gameplay';

import scrollStyles from './BattleScroll.module.css';
import { BattleScrollRim } from './BattleScrollRim';
import { useBattleSurface } from './BattleSurface';
import {
  BattleAction,
  BattleDialog,
  BattleHeading,
  BattleRow,
} from './BattleWindow';

export function BattleOrderDialog({
  title,
  icon,
  subtitle,
  aircraftSide,
  onClose,
  footer,
  children,
  'data-testid': testId,
}: React.PropsWithChildren<{
  readonly title: string;
  readonly icon: AppIconName;
  readonly subtitle: string;
  readonly aircraftSide?: GameSide;
  readonly onClose: () => void;
  readonly footer: React.ReactNode;
  readonly 'data-testid': string;
}>): React.ReactElement {
  const setAirOrderOpen = useBattleSurface()?.setAirOrderOpen;
  React.useLayoutEffect(() => {
    if (!aircraftSide || !setAirOrderOpen) return;
    setAirOrderOpen(true);
    return () => setAirOrderOpen(false);
  }, [aircraftSide, setAirOrderOpen]);

  return (
    <BattleDialog
      testId={testId}
      label={aircraftSide ? `${title} · ${subtitle}` : title}
      onCancel={onClose}
    >
      <BattleHeading
        icon={icon}
        label={title}
        unit={aircraftSide && subtitle}
        side={aircraftSide}
      >
        <BattleAction icon="close" label="Cancel" onClick={onClose} />
      </BattleHeading>
      {aircraftSide && <BattleScrollRim className={scrollStyles.rim} />}
      <div data-battle-scroll="" data-air-order={aircraftSide && ''}>
        {!aircraftSide && <BattleRow>{subtitle}</BattleRow>}
        {children}
      </div>
      <BattleRow className="justify-end">{footer}</BattleRow>
    </BattleDialog>
  );
}
