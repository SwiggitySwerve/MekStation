/**
 * The controls of the weapon phase, the same at every size: turn and lock the
 * torso, choose an enemy, choose the weapons, fire. They leave the map live.
 * Only the attack intent owns the shots.
 */
import React, { useState } from 'react';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type {
  IAttackIntentState,
  IUnitGameState,
  WeaponFireMode,
} from '@/types/gameplay';
import type { AimedLocation } from '@/types/gameplay/CombatLocationTypes';

import { AppIcon } from '@/components/ui/AppIcon';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { fireModeLabel } from '@/utils/gameplay/weaponAttackBuilder';

import type { ILedgerModel } from './AttackIntentComposer.model';
import type {
  IAimControl,
  IResolverGroupLine,
  IWeaponPaletteRow,
} from './composer.types';

import { ArtilleryOrderButton } from '../ArtilleryOrderButton';
import { battleShooter, battleGunTargets } from '../compactBattle/battleAim';
import { BattleOutlet, useBattleSurface } from '../compactBattle/BattleSurface';
import { MapMenuOrders, type IMapMenuItem } from '../compactBattle/MapMenu';
import { shortUnitLabels } from '../TacticalTurnRail/TacticalTurnRail.labels';
import { AntiMekOrders, type IAntiMekOrdersProps } from './AntiMekOrders';
import { FacingStep } from './FacingStep';
import styles from './ShootingControls.module.css';
import { ShotDetails } from './ShotDetails';
import { ShotTotal } from './ShotTotal';
import {
  TorsoControl,
  TurretControls,
  type ITorsoControlProps,
  type ITurretControls,
} from './TorsoControl';
import { useWeaponMenu } from './useWeaponMenu';
import { MapReserve, WeaponWheel } from './WeaponWheel';

interface IShootingControlsProps extends ITorsoControlProps, ITurretControls {
  readonly context: IAttackComposerContext;
  readonly unit: IUnitGameState;
  readonly intent: IAttackIntentState;
  readonly aim: IAimControl | null;
  readonly rows: readonly IWeaponPaletteRow[];
  readonly ledger: ILedgerModel;
  readonly groups: readonly IResolverGroupLine[];
  readonly onMode: (id: string, mode: WeaponFireMode) => void;
  readonly onFire: () => void;
  readonly onHold: () => void;
  readonly onAntiMek: IAntiMekOrdersProps['onOrder'];
  readonly fireEnabled: boolean;
  readonly fireHint: string | null;
  readonly refusal: string | null;
  /** Over the map, or in the flow of a panel that holds it. */
  readonly floating: boolean;
  /** Orders of a flying unit. */
  readonly airOrders: React.ReactNode;
}

/** Each assigned gun's other fire modes, for the orders menu. */
function fireModeItems(
  rows: readonly IWeaponPaletteRow[],
  onMode: IShootingControlsProps['onMode'],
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

export function ShootingControls({
  context,
  unit,
  intent,
  aim,
  rows,
  ledger,
  groups,
  options,
  turret,
  onSetTwist,
  turrets,
  onSetTurret,
  onMode,
  fireEnabled,
  fireHint,
  refusal,
  onFire,
  onHold,
  onAntiMek,
  floating,
  airOrders,
}: IShootingControlsProps): React.ReactElement {
  const surface = useBattleSurface();
  const shooting = surface?.shooting;
  const gated = surface?.commandGate?.available === false;
  const setAimedLocation = useGameplaySelector((s) => s.setAimedLocation);
  const focusTarget = useGameplaySelector((s) => s.focusAttackTarget);
  const source = shooting?.context ?? context;
  const shooter = React.useMemo(
    () => battleShooter(source.attackerId, source),
    [source],
  );
  const visible = new Set(shooter?.targets.map((t) => t.unitId));
  if (shooter) visible.add(shooter.id);
  const names = shortUnitLabels(
    context.session?.units.filter((u) => !shooter || visible.has(u.id)) ?? [],
    'pill',
  );
  const numbers = shooting?.targetNumbers;
  const focused = intent.focusedTargetId;
  const target = focused && (!shooter || visible.has(focused)) ? focused : null;
  const step = shooting?.facingStep;
  // The live surface also owns the map preview. Without a map the last local
  // choice stays selected.
  const [local, setLocal] = useState<string>();
  const selectedId =
    shooting?.weaponId ?? local ?? intent.assignments.at(-1)?.weaponId;
  const selected = rows.find((r) => r.weaponId === selectedId) ?? rows[0];
  const select = shooting?.chooseWeapon ?? setLocal;
  const choices =
    shooting?.choices ??
    (shooter && selected
      ? battleGunTargets(shooter, intent, selected.weaponId)
      : undefined);
  const menu = useWeaponMenu({
    shooter,
    target,
    rows,
    sharedReach: shooting?.reach,
    shown: { weaponId: selected?.weaponId, choices },
    waiting: !!step?.pending,
    onFill: select,
  });

  const allKnown = groups.every((g) => names.has(g.targetId));
  const hint = allKnown
    ? fireHint
    : 'Target no longer visible. Undo that order.';
  let nextStep: string | undefined;
  if (!gated && !refusal && intent.assignments.length === 0) {
    if (!target && menu.enemies.length) nextStep = 'Pick a target';
    if (menu.enemies.some((enemy) => enemy.id === target && enemy.reach > 0))
      nextStep = 'Add a weapon';
  }
  const quad = unit.isQuad ?? false;
  const phone = surface?.phone;

  const directions = turrets ? (
    <TurretControls unit={unit} turrets={turrets} onSetTurret={onSetTurret} />
  ) : (
    <TorsoControl
      unit={unit}
      options={options}
      turret={turret}
      onSetTwist={onSetTwist}
    />
  );
  const details = (
    <ShotDetails
      rows={rows}
      selected={selected}
      status={context.weapons.find((w) => w.id === selected?.weaponId)}
      target={target}
      choices={choices}
      aim={aim}
      quad={quad}
      onSelect={select}
      onMode={onMode}
    >
      <ArtilleryOrderButton
        context={context}
        targetId={target}
        className={styles.button}
      />
      <AntiMekOrders
        optionsByTargetId={context.antiMekOptionsByTargetId}
        targetName={(id) => names.get(id) ?? id}
        disabled={gated}
        onOrder={onAntiMek}
        buttonClassName={styles.button}
      />
    </ShotDetails>
  );
  const editFacing = step && !step.pending && (
    <button
      type="button"
      className={styles.button}
      title="Edit facing"
      aria-label="Edit facing"
      disabled={gated}
      onClick={() => {
        surface?.dismissPanel?.();
        step.edit();
      }}
    >
      <AppIcon name="lock" className="size-5" />
    </button>
  );

  const reserve = <MapReserve weapons={context.weapons} />;
  const composer = (
    <div
      role="group"
      aria-label="Attack intent composer"
      data-testid="attack-intent-composer"
      className={floating ? styles.shooting : styles.docked}
      hidden={floating && !!surface?.panel}
    >
      {airOrders}
      {surface?.showPanel ? (
        !step?.pending && (
          <BattleOutlet into="shotDetails">{details}</BattleOutlet>
        )
      ) : (
        <div className={styles.left}>{details}</div>
      )}
      <div className={styles.side}>
        {step?.pending ? (
          <FacingStep
            step={step}
            intent={intent}
            onClear={menu.restart}
            onHold={onHold}
            disabled={gated}
            torso={!turrets && !turret}
            reserve={reserve}
          >
            {directions}
          </FacingStep>
        ) : (
          <>
            {phone && <BattleOutlet into="tools">{editFacing}</BattleOutlet>}
            <MapMenuOrders items={fireModeItems(rows, onMode)} />
            {aim && (
              <MapMenuOrders
                about={aim.targetId}
                items={aimItems(aim, setAimedLocation)}
              />
            )}
            {(refusal || !allKnown) && (
              <span className={styles.notice} role="alert">
                <AppIcon name="warning" size="inline" />
                {refusal ?? hint}
              </span>
            )}
            <WeaponWheel
              menu={menu}
              target={target}
              primary={groups.find((g) => g.isPrimary)?.targetId}
              numbers={numbers}
              names={names}
              weapons={context.weapons}
              selectedId={selected?.weaponId}
              quad={quad}
              onEnemy={shooting?.selectTarget ?? focusTarget}
              onBack={() => focusTarget(null)}
              onSelect={select}
              onPreview={shooting?.previewWeapon}
              onBrowse={shooting?.browseTarget}
              look={
                surface?.showPanel && (
                  <button
                    type="button"
                    className={styles.button}
                    aria-label="Shot details"
                    title="Shot details"
                    data-testid="shot-details"
                    aria-controls="compact-battle-panel"
                    onClick={(event) =>
                      surface.showPanel?.('volley', event.currentTarget)
                    }
                  >
                    <AppIcon name="info" />
                  </button>
                )
              }
            />
            <div className={styles.bottom}>
              {!step && directions}
              <ShotTotal
                ledger={ledger}
                groups={groups}
                names={names}
                canFire={fireEnabled && allKnown}
                hint={hint}
                nextStep={nextStep}
                holdDisabled={gated}
                undo={menu.undo}
                onFire={onFire}
                onHold={onHold}
              >
                {!phone && editFacing}
              </ShotTotal>
            </div>
          </>
        )}
      </div>
    </div>
  );
  return (
    <>
      {composer}
      {floating && (phone || surface?.panel) && (
        // The camera keeps the units clear of what can stand here: these
        // controls while a panel replaces them, and on a phone the panel with
        // the shot's details, before it opens.
        <div className={styles.shooting} aria-hidden="true">
          <div className={styles.side}>
            {surface?.panel && (
              <div className={styles.facingStep}>{reserve}</div>
            )}
            {phone && (
              <span className={styles.detailsReserve} data-map-fit-inset />
            )}
          </div>
        </div>
      )}
    </>
  );
}
