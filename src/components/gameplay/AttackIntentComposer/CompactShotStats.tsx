import React, { useRef, useState } from 'react';

import type { IWeaponStatus } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import { readShotCover } from '@/lib/battle-session/planning/shotCover';
import { plural } from '@/utils/formatting/plural';
import { hasGunneryAptitude } from '@/utils/gameplay/naturalAptitude';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';

import type { ICompactShooting } from '../compactBattle/useBattleShots';
import type { ILedgerModel } from './AttackIntentComposer.model';
import type { IResolverGroupLine, IWeaponPaletteRow } from './composer.types';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { useUnitCycle } from '../compactBattle/useUnitCycle';
import { requiredRoll } from '../rollReadout';
import styles from './CompactShooting.module.css';
import { rankTargets, signedModifier, weaponStamp } from './compactShotFlow';
import { ShotIcon, shotModifierSymbol, ShotReading } from './ShotSymbols';
import { useScrollSteps } from './useScrollSteps';

interface IStatsProps {
  readonly shooting?: ICompactShooting;
  readonly names: ReadonlyMap<string, string>;
  readonly targetId: string | null;
  readonly selected?: IWeaponPaletteRow;
  readonly status?: IWeaponStatus;
  readonly rows: readonly IWeaponPaletteRow[];
  readonly quad: boolean;
  readonly staged: number;
}

export function CompactShotStats({
  shooting,
  names,
  targetId,
  selected,
  status,
  rows,
  quad,
  staged,
}: IStatsProps): React.ReactElement {
  const surface = useBattleSurface();
  // Re-open the target choices on demand. A new focus immediately gives the
  // space back to its modifiers. Tapping a token works in either state.
  const [comparing, setComparing] = useState<string | null>(null);
  const listOpen = !targetId || comparing === targetId;
  React.useEffect(() => setComparing(null), [targetId]);
  const targets = shooting ? rankTargets(shooting) : [];
  const cycle = useUnitCycle(targets, targetId, shooting?.selectTarget);
  const desktop = surface?.desktop === true;
  const pill = useRef<HTMLButtonElement>(null);
  // A mouse has no swipe. Scrolling over the name walks the same order.
  useScrollSteps(
    () => pill.current,
    !!cycle && !!targetId,
    (direction) => (direction > 0 ? cycle?.next() : cycle?.previous()),
  );
  const choice = targetId ? shooting?.choices.get(targetId) : undefined;
  const option = choice?.option;
  const need = option?.toHitNumber;
  const odds =
    need !== undefined
      ? getTwoD6HitProbability(
          need,
          hasGunneryAptitude(shooting?.context?.unit?.abilities),
        )
      : undefined;
  const cover = readShotCover(need, option?.toHitModifiers);
  const targetName = targetId ? names.get(targetId) : undefined;
  const number = targetId ? shooting?.targetNumbers?.get(targetId) : undefined;
  const stamp = selected && weaponStamp(selected, rows, quad);
  const stats = selected?.listedStats;
  const ranges = stats?.ranges;
  const onTarget = targetId !== null && selected?.assignedTargetId === targetId;
  const reason = onTarget
    ? selected?.assignmentBlockedReason
    : selected?.toggleDisabledReason;
  const locked =
    targetName ?? (staged ? staged + ' picked · Aim' : 'Choose a target');
  const actor =
    shooting && surface?.focusedId && surface.focusedId !== shooting.id
      ? names.get(shooting.id)
      : undefined;
  return (
    <>
      <div
        className={styles.reading}
        data-testid="compact-shot-stats"
        data-desktop={desktop || undefined}
        data-map-fit-inset
      >
        {!targetId ? (
          <span
            className={styles.targetHint}
            data-testid="attack-focused-target"
          >
            {locked}
          </span>
        ) : (
          <button
            type="button"
            ref={pill}
            aria-label={
              targetName
                ? 'Compare targets · ' +
                  (number ? '#' + number + ' ' : '') +
                  targetName
                : 'Available targets'
            }
            {...cycle?.swipe}
            aria-keyshortcuts={cycle ? 'ArrowLeft ArrowRight' : undefined}
            title={
              !cycle
                ? undefined
                : desktop
                  ? 'Click to compare. Scroll or use the arrow keys to change targets.'
                  : 'Tap to compare. Swipe or use the arrow keys to change targets.'
            }
            onKeyDown={(event) => {
              if (
                !cycle ||
                event.altKey ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey
              )
                return;
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')
                return;
              event.preventDefault();
              event.stopPropagation();
              if (event.key === 'ArrowLeft') cycle.previous();
              else cycle.next();
            }}
            aria-expanded={listOpen}
            data-testid="attack-focused-target"
            data-target-id={targetId ?? undefined}
            onClick={() => setComparing(listOpen ? null : targetId)}
          >
            {number ? (
              <span className={styles.contact}>#{number} </span>
            ) : (
              <AppIcon name="encounter" className="size-4 shrink-0" />
            )}
            <span>{locked}</span>
            {need !== undefined && (
              <>
                <b>{need}+</b>
                <strong>{odds}%</strong>
              </>
            )}
            <AppIcon
              name={listOpen ? 'chevron-up' : 'chevron-down'}
              size="inline"
              className="size-3 shrink-0"
            />
          </button>
        )}
        {stamp && (
          <div
            className={styles.weaponSummary}
            aria-live="polite"
            title={stamp.label}
          >
            <span>
              {actor && actor + ' · '}
              {stamp.name} · {stamp.part}
            </span>
            {choice && (
              <ShotReading
                symbol="distance"
                value={String(choice.combat.distance)}
              />
            )}
            {stats?.damage != null && (
              <ShotReading symbol="damage" value={String(stats.damage)} />
            )}
            {stats?.heat != null && (
              <ShotReading symbol="heat" value={'+' + stats.heat} />
            )}
          </div>
        )}
      </div>
      {listOpen ? (
        <div
          className={styles.targets}
          role="group"
          aria-label="Targets by hit chance"
          data-testid="compact-targets"
          data-map-fit-inset
        >
          {targets.map(({ id, number, distance, need, chance }) => (
            <button
              type="button"
              key={id}
              data-target-unit={id}
              data-target-number={number}
              data-need={need}
              aria-pressed={id === targetId}
              aria-label={
                (number ? 'Target ' + number + ', ' : '') +
                names.get(id) +
                ', ' +
                plural(distance, 'hex', 'hexes') +
                ', ' +
                need +
                '+, ' +
                chance +
                '%'
              }
              onClick={() => {
                setComparing(null);
                if (targetId !== id) shooting?.selectTarget(id);
              }}
            >
              <span className={styles.contact}>
                {number ? '#' + number : names.get(id)}
              </span>
              <strong>{chance}%</strong>
            </button>
          ))}
          {!targets.length && (
            <span>No targets for {stamp?.name ?? 'this unit'}</span>
          )}
        </div>
      ) : (
        <div
          key={targetId}
          className={styles.math}
          role="group"
          aria-label="Shot modifiers"
          data-testid="compact-shot-modifiers"
          data-map-fit-inset
        >
          {option?.toHitModifiers?.map((m, i) => (
            <ShotReading
              key={i}
              symbol={shotModifierSymbol(m)}
              value={signedModifier(m)}
              label={m.name}
              description={m.description}
              zero={m.value === 0}
            />
          ))}
          {need !== undefined && (
            <ShotReading
              symbol="roll"
              value={requiredRoll(need, cover.openTargetNumber)}
            />
          )}
          {reason && !option && (
            <span
              className={styles.warning}
              data-testid={'weapon-blocked-reason-' + selected?.weaponId}
            >
              {reason}
            </span>
          )}
          {option?.expectedDamage !== undefined && (
            <ShotReading
              symbol="expected"
              value={String(Number(option.expectedDamage.toFixed(2)))}
            />
          )}
          {ranges && (
            <span title="Short, medium and long ranges in hexes">
              S/M/L{' '}
              <b>
                {ranges.short}/{ranges.medium}/{ranges.long}
              </b>
            </span>
          )}
          {stats?.sheets && <span>Range {stats.sheets}</span>}
          {status?.ranges.minimum ? (
            <ShotReading
              symbol="minimum_range"
              value={String(status.ranges.minimum)}
              label="Minimum range in hexes"
            />
          ) : null}
          {status?.ammoRemaining != null && (
            <ShotReading
              symbol="ammo"
              value={String(status.ammoRemaining)}
              label="Ammunition remaining"
            />
          )}
        </div>
      )}
    </>
  );
}

export function CompactVolleyLedger({
  ledger,
  groups,
  names,
  numbers,
}: {
  readonly ledger: ILedgerModel;
  readonly groups: readonly IResolverGroupLine[];
  readonly names: ReadonlyMap<string, string>;
  readonly numbers?: ReadonlyMap<string, number>;
}): React.ReactElement | null {
  if (!groups.length && ledger.projectedHeat === undefined) return null;
  return (
    <div
      className={styles.ledger}
      data-testid="attack-heat-ledger"
      data-map-fit-inset
    >
      {!!groups.length && (
        <span
          className={styles.assigned}
          aria-label={groups
            .map(
              (g) =>
                g.weaponCount + ' to ' + (names.get(g.targetId) ?? 'target'),
            )
            .join(', ')}
        >
          {groups.map((g, i) => (
            <span
              key={g.targetId}
              data-testid={'volley-group-' + g.targetId}
              data-volley-primary={g.isPrimary || undefined}
            >
              {i > 0 ? ' +' : ''}
              {g.weaponCount} →{' '}
              <span className={styles.contact}>
                {numbers?.has(g.targetId)
                  ? '#' + numbers.get(g.targetId)
                  : (names.get(g.targetId) ?? 'Target')}
              </span>
            </span>
          ))}
        </span>
      )}
      {ledger.projectedHeat !== undefined && (
        <span
          data-testid="volley-commit-heat"
          aria-label={
            'Weapon heat +' +
            ledger.totals.weaponHeat +
            ', end heat ' +
            ledger.projectedHeat +
            (ledger.coolantPod === undefined
              ? ''
              : ', a coolant pod cools ' + ledger.coolantPod)
          }
        >
          <AppIcon name="flame" className="size-3.5" /> +
          {ledger.totals.weaponHeat} → <b>{ledger.projectedHeat}</b>
          {ledger.coolantPod !== undefined && (
            <small> (Coolant Pod −{ledger.coolantPod})</small>
          )}
        </span>
      )}
      <span className={styles.chips}>
        {ledger.chips.map((c) => (
          <small
            key={c.id}
            data-testid={'ledger-chip-' + c.id}
            data-chip-state={c.state}
            data-shot-symbol={c.id}
            role="img"
            aria-label={c.label + ' ' + c.detail}
            title={c.detail}
          >
            <ShotIcon symbol={c.id} />
            {c.state === 'safe' ? (
              <AppIcon name="check" size="inline" />
            ) : c.state === 'auto' ? (
              '!'
            ) : (
              c.targetNumber + '+'
            )}
          </small>
        ))}
      </span>
    </div>
  );
}
