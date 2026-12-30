/**
 * How one weapon's shot is worked out, and what can be changed about it: the
 * place it aims at, a called shot and the way it fires. Orders that take the
 * place of a volley stand here too.
 */
import React from 'react';

import type { IWeaponStatus, WeaponFireMode } from '@/types/gameplay';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { readShotCover } from '@/lib/battle-session/planning/shotCover';
import { fireModeLabel } from '@/utils/gameplay/weaponAttackBuilder';

import type { ICompactShooting } from '../compactBattle/useBattleShots';
import type { IAimControl, IWeaponPaletteRow } from './composer.types';
import type { ShotSymbol } from './shotSymbolCatalog';

import { roundWording } from '../battleLog/roundLabel';
import { requiredRoll } from '../rollReadout';
import { AimControl, WeaponAimControl, WeaponCallControl } from './AimControl';
import { signedModifier, weaponStamp } from './compactShotFlow';
import styles from './ShootingControls.module.css';
import { shotModifierSymbol, ShotReading } from './ShotSymbols';

/** The picture of each way of firing, by the name the player reads. */
const MODE_ICONS: Partial<Record<string, AppIconName>> = {
  Direct: 'direct-fire',
  Indirect: 'indirect-fire',
  Damage: 'impact',
  Heat: 'flame',
  Pulse: 'pulse',
  Slug: 'slug',
  Cluster: 'cluster',
  SRM: 'short-missile',
  LRM: 'long-missile',
  Homing: 'homing',
  Haywire: 'haywire',
  Explosive: 'bomb',
  Nemesis: 'nemesis',
  ECM: 'ecm',
};

/** "3 Shots" and "2 Mines" are one picture each, with the count beside it. */
function modePicture(label: string): React.ReactElement {
  const [, count, what] = /^(\d+) (Shot|Mine)s?$/.exec(label) ?? [];
  const icon = what
    ? what === 'Shot'
      ? 'burst'
      : 'mine'
    : (MODE_ICONS[label] ?? 'weapon');
  return (
    <>
      <AppIcon name={icon} />
      {count}
    </>
  );
}

/** Parts of the usual sum: at no cost they are only read aloud. A special rule
 * that costs nothing may still explain the shot. */
const USUAL: readonly ShotSymbol[] = [
  'heat',
  'attacker_movement',
  'target_movement_tmm',
];

export interface IShotDetailsProps {
  readonly rows: readonly IWeaponPaletteRow[];
  readonly selected?: IWeaponPaletteRow;
  readonly status?: IWeaponStatus;
  readonly target: string | null;
  readonly choices?: ICompactShooting['choices'];
  readonly aim: IAimControl | null;
  readonly quad: boolean;
  readonly onSelect: (weaponId: string) => void;
  readonly onMode: (weaponId: string, mode: WeaponFireMode) => void;
  /** Artillery and anti-'Mech orders. */
  readonly children?: React.ReactNode;
}

export function ShotDetails({
  rows,
  selected,
  status,
  target,
  choices,
  aim,
  quad,
  onSelect,
  onMode,
  children,
}: IShotDetailsProps): React.ReactElement {
  return (
    <div className={styles.details} data-testid="shot-readings">
      {selected && target && (
        <ShotMath
          selected={selected}
          rows={rows}
          status={status}
          choice={choices?.get(target)}
          quad={quad}
          onSelect={onSelect}
        />
      )}
      <div className={styles.settings}>
        {target && selected && <ModeButton row={selected} onMode={onMode} />}
        {children}
        {target && aim && <AimControl aim={aim} className={styles.button} />}
        {target && selected && (
          <>
            <WeaponAimControl
              row={selected}
              prefix="This Shot"
              className={styles.button}
            />
            <WeaponCallControl row={selected} className={styles.button} />
          </>
        )}
      </div>
    </div>
  );
}

/** Each press goes to the next way of firing: a Rotary autocannon has six. */
function ModeButton({
  row: { weaponId, weaponName, mode, fireModes, assignedTargetId },
  onMode,
}: {
  readonly row: IWeaponPaletteRow;
  readonly onMode: IShotDetailsProps['onMode'];
}): React.ReactElement | null {
  const next = fireModes[(fireModes.indexOf(mode) + 1) % fireModes.length];
  if (!next || !assignedTargetId) return null;
  const label = fireModeLabel(mode, weaponId, weaponName, fireModes);
  return (
    <button
      type="button"
      className={styles.button}
      data-testid={'weapon-mode-' + weaponId}
      aria-label={weaponName + ' fire mode · ' + label}
      title={'Fire mode: ' + label}
      aria-pressed={mode !== fireModes[0]}
      onClick={() => onMode(weaponId, next)}
    >
      {modePicture(label)}
    </button>
  );
}

function ShotMath({
  selected,
  rows,
  status,
  choice,
  quad,
  onSelect,
}: {
  readonly selected: IWeaponPaletteRow;
  readonly rows: readonly IWeaponPaletteRow[];
  readonly status?: IWeaponStatus;
  readonly choice?: NonNullable<
    ReturnType<NonNullable<IShotDetailsProps['choices']>['get']>
  >;
  readonly quad: boolean;
  readonly onSelect: (weaponId: string) => void;
}): React.ReactElement {
  const option = choice?.option;
  const need = option?.toHitNumber;
  const cover = readShotCover(need, option?.toHitModifiers);
  const { name, part, label } = weaponStamp(selected, rows, quad);
  const twins = rows.filter((row) => row.weaponName === selected.weaponName);
  const at = twins.indexOf(selected);
  const following = twins[(at + 1) % twins.length];
  const stats = selected.listedStats;
  const reason = selected.assignedTargetId
    ? selected.assignmentBlockedReason
    : selected.toggleDisabledReason;
  return (
    <div
      className={styles.math}
      role="group"
      aria-label="Shot modifiers"
      data-testid="compact-shot-modifiers"
      data-map-fit-inset
    >
      {twins.length > 1 ? (
        <button
          type="button"
          className={styles.button}
          data-testid="shot-next-mount"
          aria-label={`${label}, ${at + 1} of ${twins.length}. Show the next one`}
          title="Show the next weapon of this type"
          onClick={() => onSelect(following.weaponId)}
        >
          {name} · {part}
          <AppIcon name="chevron-right" size="inline" />
        </button>
      ) : (
        <span className={styles.figure} title={label}>
          {name} · {part}
        </span>
      )}
      {option?.toHitModifiers?.map((m, i) => {
        const symbol = shotModifierSymbol(m);
        const quiet = m.value === 0 && USUAL.includes(symbol);
        return (
          <ShotReading
            key={i}
            className={quiet ? styles.spoken : styles.figure}
            symbol={symbol}
            value={signedModifier(m)}
            label={m.name}
            description={m.description}
            zero={m.value === 0}
          />
        );
      })}
      {need !== undefined && (
        <ShotReading
          className={styles.figure}
          symbol="roll"
          value={requiredRoll(need, cover.openTargetNumber)}
        />
      )}
      {reason && !option && (
        <span
          className={`${styles.figure} ${styles.warning}`}
          data-testid={'weapon-blocked-reason-' + selected.weaponId}
        >
          {roundWording(reason)}
        </span>
      )}
      {stats?.damage != null && (
        <ShotReading
          className={styles.figure}
          symbol="damage"
          value={String(stats.damage)}
        />
      )}
      {option?.expectedDamage !== undefined && (
        <ShotReading
          className={styles.figure}
          symbol="expected"
          value={String(Number(option.expectedDamage.toFixed(2)))}
        />
      )}
      {stats?.heat != null && (
        <ShotReading
          className={styles.figure}
          symbol="heat"
          value={'+' + stats.heat}
          label="Heat of this shot"
        />
      )}
      {stats?.ranges && (
        <span
          className={styles.figure}
          title="Short, medium and long ranges in hexes"
        >
          S/M/L{' '}
          <b>
            {stats.ranges.short}/{stats.ranges.medium}/{stats.ranges.long}
          </b>
        </span>
      )}
      {stats?.sheets && (
        <span className={styles.figure} title="Longest range">
          Range <b>{stats.sheets}</b>
        </span>
      )}
      {status?.ranges.minimum ? (
        <ShotReading
          className={styles.figure}
          symbol="minimum_range"
          value={String(status.ranges.minimum)}
          label="Minimum range in hexes"
        />
      ) : null}
      {status?.ammoRemaining != null && (
        <ShotReading
          className={styles.figure}
          symbol="ammo"
          value={String(status.ammoRemaining)}
          label="Ammunition remaining"
        />
      )}
    </div>
  );
}
