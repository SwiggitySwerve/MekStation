import React from 'react';

import type { Facing, IUnitGameState } from '@/types/gameplay';
import type { VehicleTurret } from '@/utils/gameplay/vehicleTurretLifecycle';

import { AppIcon } from '@/components/ui/AppIcon';
import {
  attackerArcContextFromUnitState,
  attackerSupportsTorsoTwist,
} from '@/utils/gameplay/weaponMountFiringArc';

import type {
  ITurretControl,
  ITwistOption,
} from './AttackIntentComposer.model';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { useTabletopProjection } from '../HexMapDisplay/TabletopContext';
import { CompactFacingGlyphIcon } from '../overlays/CompactFacingGlyphIcon';
import styles from './ShootingControls.module.css';

export interface ITorsoControlProps {
  readonly options: readonly ITwistOption[];
  readonly onSetTwist: (twist: Facing | null) => void;
  /** A turret or a turning main gun in place of a torso. */
  readonly turret?: {
    readonly label: string;
    readonly testId: ITurretControl['testId'] | 'twist';
  };
}

/** The twist or turret choices as facing glyphs that follow the board's turn. */
export function TorsoControl({
  unit,
  options,
  onSetTwist,
  turret,
}: ITorsoControlProps & {
  readonly unit: IUnitGameState;
}): React.ReactElement | null {
  const surface = useBattleSurface();
  const step = useTabletopProjection()?.rotationStep;
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  if (
    options.length === 0 ||
    (unit.combatState?.kind !== 'vehicle' &&
      !attackerSupportsTorsoTwist(
        attackerArcContextFromUnitState(unit.id, unit),
      ))
  )
    return null;
  const testId = turret?.testId ?? 'twist';
  const count = options.length;
  function choose(i: number) {
    onSetTwist(options[i].facing);
    refs.current[i]?.focus({ preventScroll: true });
  }
  function key(event: React.KeyboardEvent, index: number) {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    let next: number;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowUp':
        next = (index + count - 1) % count;
        break;
      case 'ArrowRight':
      case 'ArrowDown':
        next = (index + 1) % count;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = count - 1;
        break;
      default:
        return;
    }
    event.stopPropagation();
    event.preventDefault();
    choose(next);
  }
  return (
    <div
      role="radiogroup"
      aria-label={turret?.label ?? 'Torso twist'}
      className={turret ? styles.turret : styles.torso}
      data-testid={`attack-${testId}-control`}
      data-map-fit-inset
    >
      {turret && <span aria-hidden="true">{turret.label}</span>}
      {options.map(({ active, facing, key: direction, label, points }, i) => {
        const shown: Facing = points ?? facing ?? unit.facing;
        return (
          <button
            key={direction}
            type="button"
            className={styles.direction}
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="radio"
            aria-label={label}
            title={label}
            tabIndex={active ? 0 : -1}
            aria-checked={active}
            disabled={surface?.commandGate?.available === false}
            data-testid={testId + '-option-' + direction}
            data-twist-active={active || undefined}
            onClick={() => choose(i)}
            onKeyDown={(e) => key(e, i)}
          >
            <CompactFacingGlyphIcon
              testId={'torso-glyph-' + direction}
              selected={shown}
              rotationStep={step}
            />
            {active && (
              <span aria-hidden="true" className={styles.locked}>
                <AppIcon name="lock" className="size-2.5" />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export interface ITurretControls {
  /** Set for a vehicle, whose turrets replace the torso control. */
  readonly turrets?: readonly ITurretControl[];
  readonly onSetTurret: (twist: Facing | null, turret: VehicleTurret) => void;
}

/** One turret's dial at a time: two would cover the tank on a phone. */
export function TurretControls({
  unit,
  turrets,
  onSetTurret,
}: Required<ITurretControls> & {
  readonly unit: IUnitGameState;
}): React.ReactElement {
  const [chosen, setChosen] = React.useState<VehicleTurret>();
  const shown = turrets.find(({ turret }) => turret === chosen) ?? turrets[0];
  return (
    <div className={styles.turrets} data-map-fit-inset>
      {turrets.length > 1 && (
        <div className={styles.turretChoice} role="group" aria-label="Turret">
          {turrets.map(({ turret, label, testId }) => (
            <button
              key={turret}
              type="button"
              className={styles.button}
              aria-label={label}
              aria-pressed={turret === shown.turret}
              data-testid={`show-${testId}`}
              onClick={() => setChosen(turret)}
            >
              {label.replace(' Turret', '')}
            </button>
          ))}
        </div>
      )}
      {shown && (
        <TorsoControl
          key={shown.turret}
          unit={unit}
          turret={shown}
          options={shown.options}
          onSetTwist={(facing) => onSetTurret(facing, shown.turret)}
        />
      )}
    </div>
  );
}
