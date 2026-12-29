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

type OrderHeading =
  | { readonly icon: AppIconName; readonly heading?: never }
  | { readonly heading: React.ReactElement; readonly icon?: never };

export function BattleOrderDialog({
  title,
  icon,
  heading,
  subtitle,
  aircraftSide,
  onClose,
  footer,
  children,
  'data-testid': testId,
}: React.PropsWithChildren<
  OrderHeading & {
    readonly title: string;
    readonly subtitle: string;
    readonly aircraftSide?: GameSide;
    readonly onClose: () => void;
    readonly footer: React.ReactNode;
    readonly 'data-testid': string;
  }
>): React.ReactElement {
  const setAirOrderOpen = useBattleSurface()?.setAirOrderOpen;
  React.useLayoutEffect(() => {
    if (!aircraftSide || !setAirOrderOpen) return;
    setAirOrderOpen(true);
    return () => setAirOrderOpen(false);
  }, [aircraftSide, setAirOrderOpen]);

  const cancel = <BattleAction icon="close" label="Cancel" onClick={onClose} />;
  return (
    <BattleDialog
      testId={testId}
      label={aircraftSide ? `${title} · ${subtitle}` : title}
      onCancel={onClose}
    >
      {heading ? (
        <BattleRow data-battle-heading="">
          {heading}
          {cancel}
        </BattleRow>
      ) : (
        <BattleHeading
          icon={icon}
          label={title}
          unit={aircraftSide && subtitle}
          side={aircraftSide}
        >
          {cancel}
        </BattleHeading>
      )}
      {aircraftSide && <BattleScrollRim className={scrollStyles.rim} />}
      <div data-battle-scroll="" data-air-order={aircraftSide && ''}>
        {!aircraftSide && <BattleRow>{subtitle}</BattleRow>}
        {children}
      </div>
      <BattleRow className="justify-end">{footer}</BattleRow>
    </BattleDialog>
  );
}
