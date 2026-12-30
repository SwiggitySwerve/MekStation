/**
 * Fly a strafing run: choose the hexes and the weapons. What it hits, every
 * target number and every refusal come from the engine's `planStrafe`, the
 * same declaration the order makes.
 */
import React, { useMemo, useState } from 'react';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type { useGameplayStore } from '@/stores/useGameplayStore';
import type { IHexCoordinate } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import {
  planStrafe,
  worthwhileRuns,
  type StrafeView,
} from '@/lib/battle-session/planning/strafeRuns';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { plural } from '@/utils/formatting/plural';
import { titleCase } from '@/utils/gameplay/ammoFeedOrder';
import { battleSides } from '@/utils/gameplay/battleSides';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { hasGunneryAptitude } from '@/utils/gameplay/naturalAptitude';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';

import { BoardOrder } from './BoardOrder';
import {
  BattleCount,
  BattleSelect,
  BattleCheck,
} from './compactBattle/BattleFields';
import { BattleOrderDialog } from './compactBattle/BattleOrderDialog';
import { useBattleSurface } from './compactBattle/BattleSurface';
import { BattleAction, BattleRow } from './compactBattle/BattleWindow';
import { sideName } from './sideLook';
import { deriveLabelNames } from './tabletop/labelNames';

function TargetName({
  name,
  label,
}: {
  readonly name: string;
  readonly label: string;
}) {
  const [expanded, setExpanded] = useState(false);
  if (name === label)
    return (
      <span title={name} data-strafe-target="">
        {name}
      </span>
    );
  return (
    <button
      type="button"
      data-strafe-target=""
      title={name}
      aria-label={name}
      aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}
    >
      <span>{expanded ? name : label}</span>
      <AppIcon name={expanded ? 'chevron-up' : 'chevron-down'} size="inline" />
    </button>
  );
}

const roll = (needed: number) =>
  needed > 12 ? 'Cannot be hit' : `To hit ${Math.max(2, needed)}+`;

const STRAFE_HELP =
  'Each weapon fires at every unit in these hexes, friends too, at their woods and buildings, and at nothing else this round.';

type GameplayState = ReturnType<typeof useGameplayStore.getState>;

interface IStrafeMount {
  readonly weapon: ReturnType<GameplayState['hexAttackWeapons']>[number];
  readonly alone: ReturnType<typeof planStrafe>;
}

/** Opposite wings can make the same shot. Compare the guns and their
 * forecasts for this run, keeping every refused mount beside its reason. */
function strafeGroups(rows: readonly IStrafeMount[]) {
  const groups = new Map<string, IStrafeMount[]>();
  for (const row of rows) {
    const { weapon, alone } = row;
    const key = alone.ok
      ? JSON.stringify([
          { ...weapon, id: undefined, location: undefined },
          alone.shots.map(
            ({ toHitNumber, weaponAttacks }) =>
              weaponAttacks?.[0]?.toHitNumber ?? toHitNumber,
          ),
          alone.terrain.map(
            ({ weaponAttacks }) => weaponAttacks[0]?.toHitNumber,
          ),
        ])
      : weapon.id;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  // Put the quantity controls in the first screenful. This only orders the
  // controls. The declaration still uses the aircraft's original mount order.
  return Array.from(groups.values()).sort((a, b) => b.length - a.length);
}

function StrafeWeapons({
  group,
  left,
  setLeft,
}: {
  readonly group: readonly IStrafeMount[];
  readonly left: ReadonlySet<string>;
  readonly setLeft: (next: ReadonlySet<string>) => void;
}) {
  const heat = React.useId();
  const { weapon, alone } = group[0];
  if (!alone.ok)
    return (
      <BattleCheck
        label={weapon.name}
        disabled
        checked={false}
        onChange={() => undefined}
        description={alone.reason}
      />
    );
  const ids = group.map(({ weapon }) => weapon.id);
  const selected = ids.filter((id) => !left.has(id));
  const choose = (count: number) => {
    const next = new Set(left);
    // Keep the selected mounts. Remove from the end or add the first free one.
    for (const id of selected.slice(count)) next.add(id);
    if (count > selected.length) {
      const free = ids.filter((id) => left.has(id));
      for (const id of free.slice(0, count - selected.length)) next.delete(id);
    }
    setLeft(next);
  };
  return (
    <BattleRow data-strafe-guns="">
      <span>
        {weapon.name}
        <small id={heat} className="block text-xs">
          Heat {weapon.heat}
          {ids.length > 1 && ' each'}
        </small>
      </span>
      <BattleCount
        hideLabel
        label={weapon.name}
        describedBy={heat}
        value={selected.length}
        min={0}
        max={ids.length}
        onChange={choose}
      />
    </BattleRow>
  );
}

function StrafeDialog({
  battle,
  runs,
  onClose,
}: {
  readonly battle: StrafeView;
  readonly runs: readonly (readonly IHexCoordinate[])[];
  readonly onClose: () => void;
}): React.ReactElement {
  const { session, attackerId } = battle;
  const surface = useBattleSurface();
  const weaponsOf = useGameplaySelector((state) => state.hexAttackWeapons);
  const commit = useGameplaySelector((state) => state.commitStrafe);
  const forecast = React.useId();
  const help = React.useId();
  const [hexes, setHexes] = useState(runs[0] ?? []);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());

  const weapons = weaponsOf(attackerId);
  const plan = (weaponIds: readonly string[]) =>
    planStrafe({
      ...battle,
      hexes,
      weaponIds,
      weaponsByUnit: new Map([[attackerId, weapons]]),
    });
  const rows = weapons.map((weapon) => ({ weapon, alone: plan([weapon.id]) }));
  const groups = strafeGroups(rows);
  const available = groups.filter(([mount]) => mount.alone.ok);
  const refused = groups.filter(([mount]) => !mount.alone.ok);
  const chosen = rows.filter(
    ({ weapon, alone }) => alone.ok && !left.has(weapon.id),
  );
  const weaponIds = chosen.map(({ weapon }) => weapon.id);
  const planned = plan(weaponIds);
  const mark = surface?.markStrafeTargets;
  const marked = surface?.strafeTargets;
  // The forecast is rebuilt on every render. Only change the map when the
  // affected units change, even if the player adds another identical gun.
  React.useLayoutEffect(() => {
    if (!mark) return;
    const ids = new Set(
      planned.ok ? planned.shots.map(({ targetId }) => targetId) : [],
    );
    if (
      marked?.size === ids.size &&
      Array.from(ids).every((id) => marked.has(id))
    )
      return;
    mark(ids);
  }, [mark, marked, planned]);
  React.useLayoutEffect(() => () => mark?.(undefined), [mark]);
  const heat = chosen.reduce((sum, { weapon }) => sum + weapon.heat, 0);
  const totals = `${plural(chosen.length, 'weapon')} · Heat ${heat}`;

  const { units } = session.currentState;
  const own = units[attackerId];
  const aptitude = hasGunneryAptitude(own?.abilities);
  const nameOf = (id: string) =>
    session.units.find((unit) => unit.id === id)?.name ?? 'Unknown Unit';
  const aircraft = own
    ? `${nameOf(attackerId)} · ${sideName(own.side, battleSides(units))}`
    : nameOf(attackerId);
  const [first] = hexes;
  const starts = new Set(
    runs.flatMap(([hex]) => (hex ? [coordToKey(hex)] : [])),
  );
  const sameStart = runs.filter(
    ([hex]) => hex && first && coordToKey(hex) === coordToKey(first),
  );
  const lengths = sameStart.map((run) => run.length);
  // Reuse the visible map's ordinals. Off the map only disclosed shots
  // may contribute a name or ordinal.
  const labels =
    surface?.mapLabels ??
    deriveLabelNames(
      planned.ok
        ? planned.shots.flatMap(({ targetId }) => {
            const unit = units[targetId];
            if (!unit) return [];
            const name = nameOf(targetId);
            return [
              { unitId: targetId, name, designation: name, side: unit.side },
            ];
          })
        : [],
    );
  const targets = planned.ok
    ? [
        ...planned.shots.map(({ targetId, toHitNumber }) => ({
          key: targetId,
          name: nameOf(targetId),
          label: labels.get(targetId)?.full,
          friend: units[targetId]?.side === own?.side,
          toHitNumber,
        })),
        ...planned.terrain.map(({ hex, targetKind, weaponAttacks }) => ({
          key: `${targetKind} ${coordToKey(hex)}`,
          name: `${titleCase(targetKind, '-')} · Hex ${coordToKey(hex)}`,
          label: undefined,
          friend: false,
          toHitNumber: weaponAttacks[0]?.toHitNumber ?? 2,
        })),
      ]
    : [];
  const chances = targets.map(({ toHitNumber }) =>
    getTwoD6HitProbability(toHitNumber, aptitude),
  );
  const low = Math.min(...chances);
  const high = Math.max(...chances);
  const single = targets.length === 1 ? targets[0] : undefined;
  const friendly = targets.some(({ friend }) => friend);
  const start = first ? coordToKey(first) : '';
  const onFirst =
    single &&
    units[single.key] &&
    coordToKey(units[single.key].position) === start;
  // A visible unit is a landmark, even before the player selects the run.
  // Use only the map's disclosed labels, never the unfiltered roster.
  const landmarks = new Map<string, string[]>();
  for (const [id, label] of surface?.mapLabels ?? []) {
    const unit = units[id];
    if (id === attackerId || !unit || unit.destroyed) continue;
    const hex = coordToKey(unit.position);
    if (starts.has(hex))
      landmarks.set(hex, [...(landmarks.get(hex) ?? []), label.full]);
  }
  const firstHex = (
    <BattleSelect
      label="First Hex"
      aria-describedby={help}
      value={start}
      options={Array.from(starts, (value) => {
        // The selected unit already stands beside this reading. Keep both
        // signed coordinates visible, including on a one-row phone.
        const names =
          value === start && onFirst ? undefined : landmarks.get(value);
        return {
          value,
          label: names ? names.join(', ') + ' · ' + value : value,
        };
      })}
      onChange={({ target }) => {
        const next = runs.find(
          ([hex]) => hex && coordToKey(hex) === target.value,
        );
        if (next) setHexes(next);
      }}
    />
  );
  const targetList = (
    <ul aria-label="Targets in the Run" data-strafe-targets="">
      {targets.map(({ key, name, label, friend, toHitNumber }, index) => (
        <li key={key}>
          {friend && (
            <AppIcon name="warning" label="Friendly fire" size="inline" />
          )}
          <TargetName name={name} label={label ?? name} />
          {!single && (
            <span data-strafe-roll="">
              <span>{roll(toHitNumber)}</span>
              {toHitNumber <= 12 && <span>{chances[index]}%</span>}
            </span>
          )}
        </li>
      ))}
    </ul>
  );

  return (
    <BattleOrderDialog
      onClose={onClose}
      title="Strafe"
      subtitle={aircraft}
      aircraftSide={own?.side}
      data-testid="strafe-dialog"
      heading={
        <>
          <div data-strafe-heading="" title={aircraft}>
            <h3 title={STRAFE_HELP}>Strafe</h3>
            <span id={help} className="sr-only">
              {STRAFE_HELP}
            </span>
            <div
              data-strafe-totals=""
              role="img"
              aria-label={totals}
              title={totals}
            >
              <AppIcon name="armament" size="inline" />
              {chosen.length}
              <AppIcon name="flame" size="inline" />
              {heat}
            </div>
          </div>
        </>
      }
      footer={
        <>
          <div
            id={forecast}
            data-strafe-forecast=""
            role={planned.ok ? 'status' : 'alert'}
          >
            <span className="sr-only">
              {totals}
              {single && ` ${single.name}`}
            </span>
            {!planned.ok ? (
              <p>{planned.reason}</p>
            ) : (
              <>
                <div>
                  {friendly && (
                    <strong>
                      <AppIcon name="warning" size="inline" />
                      Friendly fire
                    </strong>
                  )}
                  <span>
                    {single
                      ? roll(single.toHitNumber)
                      : plural(targets.length, 'target')}
                  </span>
                </div>
                {(!single || single.toHitNumber <= 12) && (
                  <b data-wide={low !== high || high === 100 || undefined}>
                    {low === high ? low : `${low}–${high}`}%
                  </b>
                )}
              </>
            )}
          </div>
          <BattleAction
            tone={friendly ? 'danger' : 'primary'}
            data-danger-confirm={friendly || undefined}
            icon="cannon"
            label="Fire Strafe"
            aria-describedby={forecast}
            data-testid="strafe-fire"
            disabled={!planned.ok}
            onClick={() => {
              commit({ attackerId, hexes, weaponIds });
              onClose();
            }}
          />
        </>
      }
    >
      <div>
        <div data-strafe-start="">
          {onFirst && targetList}
          {firstHex}
        </div>
        <BattleCount
          label="Hexes"
          value={hexes.length}
          min={Math.min(...lengths)}
          max={Math.max(...lengths)}
          onChange={(length) => {
            const next = sameStart.find((run) => run.length === length);
            if (next) setHexes(next);
          }}
        />
        {!onFirst && targets.length > 0 && targetList}
        {available.map((group) => (
          <StrafeWeapons
            key={group[0].weapon.id}
            group={group}
            left={left}
            setLeft={setLeft}
          />
        ))}
        {refused.length > 0 && (
          <details data-strafe-refusals="">
            <summary>Unavailable · {refused.length}</summary>
            {refused.map((group) => (
              <StrafeWeapons
                key={group[0].weapon.id}
                group={group}
                left={left}
                setLeft={setLeft}
              />
            ))}
          </details>
        )}
      </div>
    </BattleOrderDialog>
  );
}

/** The order's button and its line in the orders menu; none without a run. */
export function StrafeOrder({
  context: { session, grid, attackerId },
  disabled,
}: {
  readonly context: IAttackComposerContext;
  readonly disabled: boolean;
}): React.ReactElement | null {
  const battle = useMemo(
    () => session && grid && attackerId && { session, grid, attackerId },
    [session, grid, attackerId],
  );
  const runs = useMemo(() => (battle ? worthwhileRuns(battle) : []), [battle]);
  if (!battle || runs.length === 0) return null;
  return (
    <BoardOrder
      id="strafe"
      label="Strafe"
      disabled={disabled}
      dialog={(onClose) => (
        <StrafeDialog battle={battle} runs={runs} onClose={onClose} />
      )}
    />
  );
}
