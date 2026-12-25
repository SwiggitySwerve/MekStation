import React from 'react';

import type { Facing, IUnitGameState } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import {
  attackerArcContextFromUnitState,
  attackerSupportsTorsoTwist,
} from '@/utils/gameplay/weaponMountFiringArc';

import type { TwistControlProps } from './TwistControl';

import { useTabletopProjection } from '../HexMapDisplay/TabletopContext';
import { CompactFacingGlyphIcon } from '../overlays/CompactFacingGlyphIcon';
import styles from './CompactShooting.module.css';

/** The twist or turret choices as facing glyphs that follow the board's turn. */
export function CompactTorsoControl({
  unit,
  options,
  onSetTwist,
  turret,
}: TwistControlProps & {
  readonly unit: IUnitGameState;
}): React.ReactElement | null {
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
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="radio"
            aria-label={label}
            title={label}
            tabIndex={active ? 0 : -1}
            aria-checked={active}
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
              <span aria-hidden="true">
                <AppIcon name="lock" className="size-3" />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
