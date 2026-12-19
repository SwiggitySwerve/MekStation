/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import React from 'react';

import type { Facing, IUnitGameState } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import { rotateFacingCounterClockwise } from '@/utils/gameplay/unitPosition';
import {
  attackerArcContextFromUnitState,
  attackerSupportsTorsoTwist,
} from '@/utils/gameplay/weaponMountFiringArc';

import type { TwistControlProps } from './TwistControl';

import { useTabletopProjection } from '../HexMapDisplay/TabletopContext';
import { CompactFacingGlyphIcon } from '../overlays/CompactFacingGlyphIcon';
import styles from './CompactShooting.module.css';

/** The engine accepts absolute secondary facings. Match the board's left and
 * right turn controls even when the rules use different direction names. */
export function CompactTorsoControl({
  unit,
  options,
  onSetTwist,
}: TwistControlProps & {
  readonly unit: IUnitGameState;
}): React.ReactElement | null {
  const step = useTabletopProjection()?.rotationStep;
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  if (
    !attackerSupportsTorsoTwist(attackerArcContextFromUnitState(unit.id, unit))
  )
    return null;
  const directions =
    options[0].facing === rotateFacingCounterClockwise(unit.facing)
      ? options
      : [...options].reverse();
  function choose(i: number) {
    onSetTwist(directions[i].facing);
    refs.current[i]?.focus({ preventScroll: true });
  }
  function key(event: React.KeyboardEvent, index: number) {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    let next: number;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowUp':
        next = (index + 2) % 3;
        break;
      case 'ArrowRight':
      case 'ArrowDown':
        next = (index + 1) % 3;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = 2;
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
      aria-label="Torso twist"
      className={styles.torso}
      data-testid="attack-twist-control"
      data-map-fit-inset
    >
      {directions.map(({ active, facing }, i) => {
        const { key: direction, label } = options[i];
        const shown: Facing = facing ?? unit.facing;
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
            data-testid={'twist-option-' + direction}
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
