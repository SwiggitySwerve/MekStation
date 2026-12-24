/**
 * Small translucent readouts beside the unit focus: route cost against
 * capacity, heat generated, own fire penalty and evasion. The parent places
 * them in flow; nothing here is fixed or absolutely positioned.
 */
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { MovementType } from '@/types/gameplay';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';

import { signed } from '../MovementIntentComposer/movementConsequences';
import { movementTypeLabel } from '../movementTypeLabels';
import {
  focusedMovementEffects,
  type IFocusedMovementEffects,
} from './FocusedMovementEffects.model';
import styles from './FocusedMovementEffects.module.css';

type Effect = 'route' | 'heat' | 'fire' | 'evasion';

interface IReadout {
  readonly effect: Effect;
  readonly icon: React.ReactNode;
  readonly text: string;
  readonly label: string;
}

const DEFENSE_ICON = <AppIcon name="shield" size="inline" />;

function readouts(effects: IFocusedMovementEffects): readonly IReadout[] {
  const { route, mode, heatGenerated, attackerToHitModifier, evasion } =
    effects;
  // A sprinting unit makes no attacks, so it has no own-fire penalty to show.
  const sprinting = mode === MovementType.Sprint;
  const list: IReadout[] = [];
  if (route)
    list.push({
      effect: 'route',
      icon: <AppIcon name="location" size="inline" />,
      text: `${route.spent}/${route.capacity}`,
      label: `${movementTypeLabel(mode)} ${route.spent} of ${route.capacity} MP`,
    });
  list.push(
    {
      effect: 'heat',
      icon: <AppIcon name="flame" size="inline" />,
      text: signed(heatGenerated),
      label: `Heat ${signed(heatGenerated)}`,
    },
    {
      effect: 'fire',
      icon: <AppIcon name="encounter" size="inline" />,
      text: sprinting ? 'No Attacks' : signed(attackerToHitModifier),
      label: sprinting
        ? 'No attacks'
        : `Your fire ${signed(attackerToHitModifier)}`,
    },
  );
  if (evasion !== undefined)
    list.push({
      effect: 'evasion',
      icon: DEFENSE_ICON,
      text: signed(evasion),
      label: `Defense ${signed(evasion)}`,
    });
  return list;
}

export interface IFocusedMovementEffectsProps {
  readonly view: IGameplayLayoutViewProps;
  /** A visible allied unit the parent already knows about, or none. */
  readonly unitId: string | null;
  readonly className?: string;
}

export function FocusedMovementEffects({
  view,
  unitId,
  className,
}: IFocusedMovementEffectsProps): React.ReactElement | null {
  const items = useGameplaySelector(
    (state) => state.movementIntent.items.length,
  );
  const effects = focusedMovementEffects(view, unitId, items);
  if (!effects || !unitId) return null;
  const list = readouts(effects);
  const name = view.eventActorLookup[unitId];
  const statement = [name, ...list.map((r) => r.label)]
    .filter(Boolean)
    .join(' · ');
  return (
    <div
      role="img"
      aria-label={statement}
      data-testid="focused-movement-effects"
      data-move-mode={effects.mode}
      className={className ? `${styles.effects} ${className}` : styles.effects}
    >
      {list.map(({ effect, icon, text, label }) => (
        <span
          key={effect}
          data-effect={effect}
          title={label}
          className={styles.readout}
          data-zero={text === '+0' || undefined}
        >
          {icon}
          {text}
        </span>
      ))}
    </div>
  );
}
