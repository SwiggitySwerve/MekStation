/**
 * The selected mount stays on the right rim. Its grip fans the neighbouring
 * mounts along an arc, leaving the field usable between the buttons. The
 * same control serves touch and a desktop mouse and keyboard.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import React, { useId, useLayoutEffect } from 'react';

import type { IWeaponStatus } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';

import type { IWeaponPaletteRow } from './composer.types';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { readyMount, weaponStamp } from './compactShotFlow';
import { useWeaponWheel, WEAPON_WHEEL_STEP } from './useWeaponWheel';
import styles from './WeaponWheel.module.css';

interface IWheelProps {
  readonly weapons: readonly IWeaponStatus[];
  readonly rows: readonly IWeaponPaletteRow[];
  readonly selected?: IWeaponPaletteRow;
  readonly target: string | null;
  readonly staleTarget: boolean;
  readonly numbers?: ReadonlyMap<string, number>;
  readonly names: ReadonlyMap<string, string>;
  readonly waiting: readonly string[];
  readonly quad: boolean;
  readonly onQuick: (id: string) => void;
  readonly onAim: (id: string) => void;
  readonly onPreview?: (id: string | null) => void;
}

export function WeaponWheel({
  weapons,
  rows,
  selected,
  target,
  staleTarget,
  numbers,
  names,
  waiting,
  quad,
  onQuick,
  onAim,
  onPreview,
}: IWheelProps): React.ReactElement {
  const id = useId();
  const desktop = useBattleSurface()?.desktop === true;
  const available = rows.map(
    (row, i) =>
      !!row.assignedTargetId || (!!weapons[i] && readyMount(weapons[i])),
  );
  const wheel = useWeaponWheel(
    selected ? rows.indexOf(selected) : 0,
    available,
    (index) => onAim(rows[index].weaponId),
  );
  const { active, expanded, slots, grip } = wheel;
  const current = rows[active];
  const previewId =
    expanded && available[active] ? current?.weaponId : undefined;
  useLayoutEffect(() => {
    if (!onPreview || !previewId) return;
    onPreview(previewId);
    return () => onPreview(null);
  }, [onPreview, previewId]);
  const stamp = current && weaponStamp(current, rows, quad);
  const showGrip = rows.length > 1;
  const number = String(active + 1) + '/' + rows.length;
  return (
    <div
      className={styles.wheel}
      style={{ '--rise': WEAPON_WHEEL_STEP + 'px' } as React.CSSProperties}
      data-testid="attack-weapon-palette"
      role="group"
      aria-label="Weapon palette"
      data-expanded={expanded}
      data-single={!showGrip || undefined}
      data-desktop={desktop || undefined}
      data-map-fit-inset
      {...wheel.input}
    >
      {showGrip && (
        <button
          type="button"
          ref={grip}
          data-testid="weapon-wheel-grip"
          data-wheel-drag
          aria-label={'Weapon wheel · ' + number + ' · ' + stamp?.label}
          aria-expanded={expanded}
          aria-controls={id}
          aria-keyshortcuts="ArrowUp ArrowDown Home End Enter Space Escape"
          title={
            desktop
              ? 'Click to open the weapon wheel. Scroll, drag or use the arrow keys to turn it.'
              : 'Tap to open the weapon wheel or drag up and down'
          }
          className={styles.grip}
          onClick={wheel.toggle}
        >
          <svg
            width="44"
            height="44"
            viewBox="0 0 44 44"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M17 11l5-4 5 4M17 33l5 4 5-4" />
          </svg>
          <span>{number}</span>
        </button>
      )}
      {expanded && (
        <>
          <svg
            className={styles.arc}
            width="64"
            height="180"
            viewBox="0 0 64 180"
            fill="none"
            stroke="currentColor"
            aria-hidden="true"
          >
            <path d="M60 14Q-13 90 60 166" strokeWidth="2" />
            <path
              d="M57 14h5M57 166h5M18 90h6"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </svg>
          {rows.length > 5 &&
            [-1, 1].map((d) => (
              <button
                key={d}
                type="button"
                className={styles.step}
                data-step={d}
                aria-label={d === -1 ? 'Previous weapon' : 'Next weapon'}
                onClick={() => wheel.turn(d)}
              >
                <AppIcon
                  name={d === -1 ? 'chevron-up' : 'chevron-down'}
                  size="inline"
                />
              </button>
            ))}
        </>
      )}
      <div id={id} className={styles.slots}>
        {!rows.length && <span>No weapons</span>}
        {!!rows.length &&
          slots.map(({ index, offset }) => {
            const row = rows[index];
            const wid = row.weaponId;
            const assigned = row.assignedTargetId;
            const staged = waiting.includes(wid);
            const identity = weaponStamp(row, rows, quad);
            const targetName = assigned ? names.get(assigned) : undefined;
            // A draft can outlive visibility. Keep its check for removal
            // but never reuse a price or failure from the former contact.
            const hidden = assigned ? !names.has(assigned) : staleTarget;
            const contact =
              assigned && !hidden ? numbers?.get(assigned) : undefined;
            const forecast = hidden ? undefined : assigned ? row : row.preview;
            const blocked = hidden
              ? 'Target no longer visible'
              : ((assigned
                  ? row.assignmentBlockedReason
                  : row.toggleDisabledReason) ??
                (!available[index] ? 'Unavailable' : undefined));
            // A gun blocked on the current target can still be picked for another.
            const disabled =
              !available[index] ||
              (!expanded && (staleTarget || (!!target && row.toggleDisabled)));
            const description =
              identity.label +
              (assigned
                ? ', assigned to ' +
                  (contact ? '#' + contact + ' ' : '') +
                  (targetName ?? 'target')
                : '') +
              (staged ? ', waiting for target' : '') +
              (forecast?.finalToHit != null
                ? ', TN ' +
                  forecast.finalToHit +
                  '+, ' +
                  forecast.hitProbability +
                  '%'
                : '') +
              (blocked ? ', ' + blocked : '');
            return (
              <div
                key={wid}
                data-wheel-offset={offset}
                data-testid={'weapon-palette-row-' + wid}
                data-weapon-assigned={assigned ? true : undefined}
                className={styles.mount}
              >
                <button
                  type="button"
                  data-wheel-drag
                  data-testid={'weapon-toggle-' + wid}
                  data-weapon-blocked={!!blocked || undefined}
                  aria-label={description}
                  title={description}
                  aria-pressed={!!assigned || staged}
                  disabled={disabled}
                  data-current={index === active || undefined}
                  data-staged={staged || undefined}
                  onClick={() =>
                    expanded ? wheel.choose(index) : onQuick(wid)
                  }
                >
                  {!contact && (staged || assigned) && (
                    <b aria-hidden="true">{staged ? '＋' : '✓'}</b>
                  )}
                  <span className={styles.name}>{identity.name}</span>
                  <span
                    className={styles.part}
                    data-testid={'weapon-location-' + wid}
                  >
                    {identity.part}
                  </span>
                  {forecast?.finalToHit != null && (
                    <strong
                      data-testid={
                        (assigned ? 'weapon-forecast-' : 'weapon-preview-') +
                        wid
                      }
                    >
                      <span className="sr-only">
                        TN {forecast.finalToHit}+{' '}
                      </span>
                      {forecast.hitProbability}%
                    </strong>
                  )}
                  {contact && (
                    <span
                      className={styles.contact}
                      data-testid={'weapon-assignment-' + wid}
                    >
                      #{contact}
                    </span>
                  )}
                  {blocked && (
                    <span className={styles.blocked}>
                      <AppIcon name="warning" size="inline" />
                    </span>
                  )}
                </button>
              </div>
            );
          })}
      </div>
    </div>
  );
}
