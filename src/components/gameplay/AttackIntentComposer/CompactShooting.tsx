/**
 * Keep the map live while composing a volley. The temporary selection before
 * the first target is UI state. Once aimed, only the attack intent owns shots.
 */
import React, { useEffect, useRef, useState } from 'react';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type { Facing } from '@/types/gameplay';
import type {
  IAttackIntentState,
  IUnitGameState,
  WeaponFireMode,
} from '@/types/gameplay';
import type { AimedLocation } from '@/types/gameplay/CombatLocationTypes';
import type { VehicleTurret } from '@/utils/gameplay/vehicleTurretLifecycle';

import { AppIcon } from '@/components/ui/AppIcon';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { fireModeLabel } from '@/utils/gameplay/weaponAttackBuilder';

import type {
  ILedgerModel,
  ITurretControl,
} from './AttackIntentComposer.model';
import type {
  IAimControl,
  IResolverGroupLine,
  IWeaponPaletteRow,
} from './composer.types';
import type { TwistControlProps } from './TwistControl';

import { ArtilleryOrderButton } from '../ArtilleryOrderButton';
import { useBattleSurface } from '../compactBattle/BattleSurface';
import { MapMenuOrders, type IMapMenuItem } from '../compactBattle/MapMenu';
import { shortUnitLabels } from '../TacticalTurnRail/TacticalTurnRail.labels';
import { AimControl, WeaponAimControl, WeaponCallControl } from './AimControl';
import { AntiMekOrders, type IAntiMekOrdersProps } from './AntiMekOrders';
import styles from './CompactShooting.module.css';
import { nextMount, weaponStamp } from './compactShotFlow';
import { CompactShotStats, CompactVolleyLedger } from './CompactShotStats';
import { CompactTorsoControl } from './CompactTorsoControl';
import { WeaponWheel } from './WeaponWheel';

interface ICompactShootingProps extends TwistControlProps {
  /** Set for a vehicle, whose turrets replace the torso control. */
  readonly turrets?: readonly ITurretControl[];
  readonly onSetTurret: (twist: Facing | null, turret: VehicleTurret) => void;
  readonly context: IAttackComposerContext;
  readonly unit: IUnitGameState;
  readonly intent: IAttackIntentState;
  readonly aim: IAimControl | null;
  readonly rows: readonly IWeaponPaletteRow[];
  readonly ledger: ILedgerModel;
  readonly groups: readonly IResolverGroupLine[];
  readonly onToggle: (id: string) => void;
  readonly onMode: (id: string, mode: WeaponFireMode) => void;
  readonly onFire: () => void;
  readonly onHold: () => void;
  readonly onAntiMek: IAntiMekOrdersProps['onOrder'];
  readonly fireEnabled: boolean;
  readonly fireHint: string | null;
  readonly refusal: string | null;
}

/** A deliberate tap on the closed mount pins it for a group shot. The
 * wheel contributes one replaceable choice. Apply either only when the
 * store accepts a visible target, using its fresh legality and forecasts. */
function useStagedMounts(
  target: string | null,
  rows: readonly IWeaponPaletteRow[],
  onToggle: (id: string) => void,
) {
  const clearFocus = useGameplaySelector((s) => s.focusAttackTarget);
  const [pinned, pin] = useState<readonly string[]>([]);
  const [armed, arm] = useState<string | null>(null);
  const waiting = React.useMemo(
    () => (armed && !pinned.includes(armed) ? [...pinned, armed] : pinned),
    [pinned, armed],
  );
  const applied = useRef<readonly string[] | null>(null);
  useEffect(() => {
    if (!target || !waiting.length || applied.current === waiting) return;
    applied.current = waiting;
    pin([]);
    arm(null);
    for (const id of waiting) {
      const row = rows.find((r) => r.weaponId === id);
      if (
        row &&
        !row.toggleDisabled &&
        row.assignedTargetId !== target &&
        (row.assignedTargetId ||
          (row.preview && row.preview.hitProbability > 0))
      )
        onToggle(id);
    }
  }, [waiting, target, rows, onToggle]);
  const toggle = (id: string) => {
    if (target) onToggle(id);
    else {
      arm(null);
      pin(
        waiting.includes(id)
          ? waiting.filter((old) => old !== id)
          : [...waiting, id],
      );
    }
  };
  const aim = (id: string) => {
    // A new wheel pick is an invitation to tap any enemy, including the
    // last one. Clearing only working focus keeps all assigned shots intact.
    clearFocus(null);
    arm(id);
  };
  return { waiting, toggle, aim };
}

/** One turret's dial at a time: two would cover the tank on a phone. */
function CompactTurrets({
  unit,
  turrets,
  onSetTurret,
}: Pick<ICompactShootingProps, 'unit' | 'onSetTurret'> & {
  readonly turrets: readonly ITurretControl[];
}): React.ReactElement {
  const [chosen, setChosen] = useState<VehicleTurret>();
  const shown = turrets.find(({ turret }) => turret === chosen) ?? turrets[0];
  return (
    <div className={styles.turrets} data-map-fit-inset>
      {turrets.length > 1 && (
        <div className={styles.turretChoice} role="group" aria-label="Turret">
          {turrets.map(({ turret, label, testId }) => (
            <button
              key={turret}
              type="button"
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
        <CompactTorsoControl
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

/** Each assigned gun's other fire modes, for the orders menu. */
function fireModeItems(
  rows: readonly IWeaponPaletteRow[],
  onMode: ICompactShootingProps['onMode'],
): readonly IMapMenuItem[] {
  return rows
    .filter((row) => row.assignedTargetId)
    .flatMap(({ weaponId, weaponName, mode, fireModes }) =>
      fireModes
        .filter((other) => other !== mode)
        .map((other) => ({
          id: `fire-mode.${weaponId}.${other}`,
          label: weaponName,
          detail: fireModeLabel(other, weaponId, weaponName, fireModes),
          run: () => onMode(weaponId, other),
        })),
    );
}

/** The focused target's other aim choices, for the orders menu. */
function aimItems(
  { targetId, chosen, options }: IAimControl,
  onAim: (targetId: string, location: AimedLocation | null) => void,
): readonly IMapMenuItem[] {
  return [
    ...(chosen
      ? [{ id: 'aim.none', label: 'No Aim', run: () => onAim(targetId, null) }]
      : []),
    ...options
      .filter(({ location }) => location !== chosen)
      .map(({ location, label }) => ({
        id: `aim.${location}`,
        label: `Aim: ${label}`,
        run: () => onAim(targetId, location),
      })),
  ];
}

export function CompactShooting(
  props: ICompactShootingProps,
): React.ReactElement {
  const {
    context,
    unit,
    intent,
    aim: aimControl,
    rows,
    groups,
    ledger,
    options,
    turret,
    onSetTwist,
    turrets,
    onSetTurret,
    onToggle,
    onMode,
    fireEnabled,
    fireHint,
    refusal,
    onFire,
    onHold,
    onAntiMek,
  } = props;
  const surface = useBattleSurface();
  const gated = surface?.commandGate?.available === false;
  const shooting = surface?.shooting;
  const undo = useGameplaySelector((s) => s.undoLastWeapon);
  const setAimedLocation = useGameplaySelector((s) => s.setAimedLocation);
  const visible = new Set(shooting?.targets.map((t) => t.unitId));
  if (shooting) visible.add(shooting.id);
  const names = shortUnitLabels(
    context.session?.units.filter((u) => !shooting || visible.has(u.id)) ?? [],
    'pill',
  );
  const focused = intent.focusedTargetId;
  const target =
    focused && (!shooting || visible.has(focused)) ? focused : null;
  const { waiting, toggle, aim } = useStagedMounts(target, rows, onToggle);
  const last = intent.assignments.at(-1);
  // The live surface also owns the map preview. A standalone composer has
  // no map, so keep its last local pick while a blocked shot is inspected.
  const [localMount, setLocalMount] = useState<string | undefined>();
  const selectedId =
    shooting?.weaponId ?? localMount ?? waiting.at(-1) ?? last?.weaponId;
  const selected = rows.find((r) => r.weaponId === selectedId) ?? rows[0];
  // Each tap goes to the next mode: a Rotary autocannon has six.
  const modes = selected?.fireModes ?? [];
  const nextMode =
    selected && modes[(modes.indexOf(selected.mode) + 1) % modes.length];
  const modeLabel =
    selected &&
    fireModeLabel(selected.mode, selected.weaponId, selected.weaponName, modes);

  const status = context.weapons.find((w) => w.id === selected?.weaponId);
  const quad = unit.isQuad ?? false;
  const next = target ? nextMount(rows, last?.weaponId) : undefined;
  const upcoming = next && weaponStamp(next, rows, quad);
  const allKnown = groups.every((g) => names.has(g.targetId));
  const canFire = fireEnabled && allKnown;
  const disabledReason = !allKnown
    ? 'Target no longer visible. Undo that shot.'
    : fireHint;
  const pick = (id: string) => {
    if (shooting) shooting.chooseWeapon(id);
    else setLocalMount(id);
  };
  const choose = (id: string) => {
    pick(id);
    toggle(id);
  };

  const covered = !!surface?.panel;
  return (
    <div
      role="group"
      aria-label="Attack intent composer"
      data-testid="attack-intent-composer"
      className={styles.shooting}
      hidden={covered}
    >
      <MapMenuOrders items={fireModeItems(rows, onMode)} />
      {aimControl && (
        <MapMenuOrders
          about={aimControl.targetId}
          items={aimItems(aimControl, setAimedLocation)}
        />
      )}
      <CompactShotStats
        shooting={shooting}
        targetId={target}
        names={names}
        selected={selected}
        status={status}
        rows={rows}
        quad={quad}
        staged={waiting.length}
      />
      <WeaponWheel
        key={covered ? 'hidden' : 'visible'}
        onPreview={shooting?.previewWeapon}
        rows={rows}
        weapons={context.weapons}
        selected={selected}
        target={target}
        staleTarget={!!focused && !target}
        numbers={shooting?.targetNumbers}
        names={names}
        waiting={waiting}
        quad={quad}
        onQuick={choose}
        onAim={(id) => {
          pick(id);
          aim(id);
        }}
      />
      <CompactVolleyLedger
        ledger={ledger}
        groups={groups}
        names={names}
        numbers={shooting?.targetNumbers}
      />

      {turrets ? (
        <CompactTurrets
          unit={unit}
          turrets={turrets}
          onSetTurret={onSetTurret}
        />
      ) : turret ? (
        <div className={styles.turrets} data-map-fit-inset>
          <CompactTorsoControl
            unit={unit}
            options={options}
            turret={turret}
            onSetTwist={onSetTwist}
          />
        </div>
      ) : (
        <CompactTorsoControl
          unit={unit}
          options={options}
          onSetTwist={onSetTwist}
        />
      )}
      <div className={styles.queue} data-map-fit-inset>
        <ArtilleryOrderButton context={context} targetId={target} />
        <AntiMekOrders
          optionsByTargetId={context.antiMekOptionsByTargetId}
          targetName={(id) => names.get(id) ?? id}
          disabled={gated}
          onOrder={onAntiMek}
        />
        {aimControl && <AimControl aim={aimControl} />}
        {selected && <WeaponAimControl row={selected} prefix="This Shot" />}
        {selected && <WeaponCallControl row={selected} />}
        {selected && nextMode && selected.assignedTargetId && (
          <button
            type="button"
            data-testid={'weapon-mode-' + selected.weaponId}
            aria-label={selected.weaponName + ' fire mode · ' + modeLabel}
            aria-pressed={selected.mode !== modes[0]}
            onClick={() => onMode(selected.weaponId, nextMode)}
          >
            {modeLabel}
          </button>
        )}
        {next && upcoming && (
          <button
            type="button"
            data-testid="compact-add-shot"
            aria-label={'Add ' + upcoming.label}
            data-weapon-id={next.weaponId}
            onClick={() => choose(next.weaponId)}
          >
            <span>+ {upcoming.name}</span>
            <strong>{next.preview?.hitProbability}%</strong>
          </button>
        )}
      </div>
      <div
        className={styles.commit}
        role="group"
        aria-label="Volley resolver"
        data-map-fit-inset
      >
        {last ? (
          <button
            type="button"
            aria-label="Undo last shot"
            title="Undo last shot"
            onClick={() => {
              pick(last.weaponId);
              undo();
            }}
          >
            <AppIcon name="undo" />
          </button>
        ) : (
          <button
            type="button"
            aria-label="Hold Fire"
            title="Hold Fire"
            data-testid="volley-hold-fire-button"
            disabled={gated}
            aria-describedby={gated ? 'volley-fire-hint' : undefined}
            onClick={onHold}
          >
            <AppIcon name="pause" />
          </button>
        )}
        <button
          type="button"
          className={styles.fire}
          data-testid="volley-fire-button"
          aria-label="Fire"
          data-primary-action="true"
          disabled={!canFire}
          aria-describedby={!canFire ? 'volley-fire-hint' : undefined}
          onClick={onFire}
        >
          Fire{last ? ' ' + intent.assignments.length : ''}
        </button>
      </div>
      {disabledReason && (
        <span
          className="sr-only"
          id="volley-fire-hint"
          data-testid="volley-fire-hint"
        >
          {disabledReason}
        </span>
      )}
      {(refusal || !allKnown) && (
        <span className={styles.notice} role="alert">
          <AppIcon name="warning" size="inline" />
          {refusal ?? disabledReason}
        </span>
      )}
    </div>
  );
}
