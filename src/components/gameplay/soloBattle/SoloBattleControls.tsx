/**
 * Activation controls for the solo battle board. Each control proposes a
 * CampaignAction through `onAction`; legality is decided by the server.
 */
import React from 'react';

import type { IWeaponOption } from '@/lib/battle-session/soloBattleWeaponForecast';
import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';
import type { IMovementRangeHex, IUnitGameState } from '@/types/gameplay';
import type { IMovementCapability } from '@/types/gameplay/HexGridInterfaces';
import type { IShakeOffSwarmOffer } from '@/utils/gameplay/battlearmor/swarmShakeOff';
import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import { Button, Select } from '@/components/ui';
import { Facing, GamePhase, MovementType } from '@/types/gameplay';
import { plural } from '@/utils/formatting/plural';
import {
  canWalkBackwards,
  mayMoveBackward,
} from '@/utils/gameplay/movement/backwardMove';

import {
  AntiMekOrders,
  type IAntiMekOrdersProps,
} from '../AttackIntentComposer/AntiMekOrders';
import { FacingPicker } from '../FacingPicker';
import { FACING_LABELS } from '../FacingPicker.model';
import { backwardLabel } from '../movementTypeLabels';
import { PhysicalAttackEffect } from '../PhysicalAttackEffect';
import {
  attackTypeLabel,
  dealsNoDamage,
  needsNoRoll,
} from '../PhysicalAttackPanel.helpers';
import { RollText } from '../RollText';
import { ShakeOffSwarmOrder } from '../ShakeOffSwarmOrder';
import { SHOTS_LOCK_GUIDANCE } from '../turnSequence/turnPresentation';
import {
  ADVANCE_PHASE_ACTION,
  attackAction,
  hexKey,
  moveAction,
  movementModeOptions,
  physicalAction,
  type ITargetOption,
  type MoveOrderPreview,
  type SoloMovementType,
} from './soloBattleBoard.model';
import {
  actionRowClass,
  fieldsetClass,
  legendClass,
  optionClass,
  PassButton,
  RadioGroup,
} from './SoloBattleFormParts';
import { MoveConsequences } from './SoloMoveConsequences';

export interface IMovementControlsProps {
  readonly movement: IMovementCapability;
  readonly unit: IUnitGameState;
  readonly movementType: SoloMovementType;
  readonly backward: boolean;
  readonly onBackward: (backward: boolean) => void;
  readonly destinations: readonly IMovementRangeHex[];
  readonly chosen?: IMovementRangeHex;
  readonly facing: Facing;
  readonly busy: boolean;
  readonly onMovementType: (type: SoloMovementType) => void;
  readonly onDestination: (key: string | null) => void;
  readonly onFacing: (facing: Facing) => void;
  readonly onAction: (action: CampaignAction) => void;
  /** The whole order, final facing included, as the commit check prices it. */
  readonly order: MoveOrderPreview | null;
  /** Set when the unit is a swarmed vehicle that can shake the squad off. */
  readonly shakeOff?: IShakeOffSwarmOffer | null;
}

export function MovementControls(
  props: IMovementControlsProps,
): React.ReactElement {
  const { movement, unit, destinations, chosen, facing, order, busy } = props;
  const mode = movementModeOptions(movement).find(
    (option) => option.type === props.movementType,
  );
  const facingLabel = FACING_LABELS[facing];
  return (
    <div className="flex flex-col gap-4">
      <RadioGroup
        label="Movement Mode"
        value={props.movementType}
        onChange={props.onMovementType}
        options={movementModeOptions(movement).map((mode) => ({
          value: mode.type,
          disabled: mode.mp <= 0,
          label: (
            <span className="flex w-full justify-between gap-2">
              <span>{mode.label}</span>
              <span className="text-text-theme-secondary">{mode.mp} MP</span>
            </span>
          ),
        }))}
      />
      {mayMoveBackward(movement, props.movementType) &&
        canWalkBackwards(movement) && (
          <label className={optionClass}>
            <input
              type="checkbox"
              checked={props.backward}
              onChange={(event) => props.onBackward(event.target.checked)}
              className="accent-accent h-4 w-4 shrink-0"
            />
            {backwardLabel(props.movementType)}
          </label>
        )}
      <div className={fieldsetClass}>
        <Select
          label="Destination"
          variant="compact"
          value={chosen ? hexKey(chosen.hex) : ''}
          onChange={(event) => props.onDestination(event.target.value || null)}
        >
          <option value="">
            {destinations.length
              ? 'Choose a hex or click the map'
              : 'No reachable hex'}
          </option>
          {destinations.map((hex) => (
            <option key={hexKey(hex.hex)} value={hexKey(hex.hex)}>
              {`Hex ${hex.hex.q}, ${hex.hex.r} · ${hex.mpCost} MP${
                hex.heatGenerated ? ` · +${hex.heatGenerated} heat` : ''
              }`}
            </option>
          ))}
        </Select>
        {chosen && (
          <p className="text-text-theme-secondary text-xs">
            {chosen.path
              ? `${plural(chosen.path.length - 1, 'hex', 'hexes')} along path · `
              : ''}
            {order && order.kind !== 'refused'
              ? `${order.mpCost} of ${mode?.mp ?? 0} MP with final facing ${facingLabel}`
              : `${chosen.mpCost} of ${mode?.mp ?? 0} MP`}
          </p>
        )}
      </div>
      <div className={fieldsetClass}>
        <span className={legendClass}>Final Facing</span>
        <FacingPicker selected={facing} onSelect={props.onFacing} />
      </div>
      {order?.kind === 'accepted' && mode && (
        <MoveConsequences
          mode={props.movementType}
          budgetMp={mode.mp}
          mpCost={order.mpCost}
          forecast={order.forecast}
        />
      )}
      {order && order.kind !== 'accepted' && (
        <p role="status" className="text-text-theme-secondary text-sm">
          {order.kind === 'insufficientMp'
            ? `With final facing ${facingLabel} this order costs ${order.mpCost} MP, more than ${mode?.label ?? 'this mode'} allows. Choose another facing or a closer hex.`
            : (order.details ??
              'This order is not legal from your view of the board. Choose another hex or facing.')}
        </p>
      )}
      <ShakeOffSwarmOrder
        offer={props.shakeOff ?? null}
        disabled={busy}
        onOrder={() =>
          props.onAction(
            moveAction(
              unit.id,
              chosen?.hex ?? unit.position,
              chosen ? facing : unit.facing,
              MovementType.Run,
              false,
              true,
            ),
          )
        }
      />
      <div className={actionRowClass}>
        <Button
          variant="primary"
          size="sm"
          disabled={busy || !chosen || order?.kind !== 'accepted'}
          onClick={() =>
            chosen &&
            props.onAction(
              moveAction(
                unit.id,
                chosen.hex,
                facing,
                props.movementType,
                props.backward,
              ),
            )
          }
        >
          Move Unit
        </Button>
        <PassButton unitId={unit.id} busy={busy} onAction={props.onAction} />
      </div>
    </div>
  );
}

export interface IWeaponControlsProps {
  readonly unitId: string;
  readonly targets: readonly ITargetOption[];
  readonly targetId: string | null;
  readonly weapons: readonly IWeaponOption[];
  readonly weaponIds: readonly string[];
  readonly busy: boolean;
  readonly onTarget: (unitId: string) => void;
  readonly onToggleWeapon: (weaponId: string) => void;
  readonly onAction: (action: CampaignAction) => void;
}

export function WeaponControls(
  props: IWeaponControlsProps & {
    readonly declaring?: boolean;
    readonly antiMekOptions?: IAntiMekOrdersProps['optionsByTargetId'];
  },
): React.ReactElement {
  const { targets, targetId, weapons, weaponIds, busy } = props;
  const legal = weaponIds.filter((id) =>
    weapons.some((weapon) => weapon.id === id && weapon.available),
  );
  const heat = weapons
    .filter((weapon) => legal.includes(weapon.id))
    .reduce((sum, weapon) => sum + weapon.heat, 0);
  return (
    <div className="flex flex-col gap-4">
      {targets.length ? (
        <RadioGroup
          label="Target"
          value={targetId}
          onChange={props.onTarget}
          options={targets.map((target) => ({
            value: target.unitId,
            label: (
              <span className="flex w-full justify-between gap-2">
                <span>{target.name}</span>
                <span className="text-text-theme-secondary">
                  {plural(target.distance, 'hex', 'hexes')}
                </span>
              </span>
            ),
          }))}
        />
      ) : (
        <p className="text-text-theme-secondary text-sm">No enemy in sight.</p>
      )}
      <fieldset className={fieldsetClass}>
        <legend className={legendClass}>Weapons</legend>
        {weapons.length === 0 && (
          <p className="text-text-theme-secondary text-sm">No weapons.</p>
        )}
        {weapons.map((weapon) => (
          <label key={weapon.id} className={optionClass}>
            <input
              type="checkbox"
              checked={weapon.available && weaponIds.includes(weapon.id)}
              disabled={!weapon.available}
              onChange={() => props.onToggleWeapon(weapon.id)}
              className="accent-accent h-4 w-4 shrink-0"
            />
            <span className="flex w-full flex-wrap justify-between gap-x-2">
              <span>{weapon.name}</span>
              <span className="text-text-theme-secondary text-xs">
                {weapon.note}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-2 empty:hidden">
        <AntiMekOrders
          optionsByTargetId={props.antiMekOptions}
          targetName={(id) =>
            targets.find((target) => target.unitId === id)?.name ?? id
          }
          disabled={busy}
          onOrder={(target, attackType) =>
            props.onAction({
              kind: 'Physical',
              attackerId: props.unitId,
              targetId: target,
              attackType,
            })
          }
          buttonClassName={optionClass}
        />
      </div>
      {legal.length > 0 && (
        <p className="text-text-theme-secondary text-xs" aria-live="polite">
          {plural(legal.length, 'weapon')} · +{heat} heat
        </p>
      )}
      <div className={actionRowClass}>
        <Button
          variant="primary"
          size="sm"
          disabled={busy || !targetId || legal.length === 0}
          onClick={() =>
            targetId &&
            props.onAction(attackAction(props.unitId, targetId, legal))
          }
        >
          {props.declaring ? 'Declare shots' : 'Fire Weapons'}
        </Button>
        <PassButton
          unitId={props.unitId}
          busy={busy}
          onAction={props.onAction}
        />
      </div>
    </div>
  );
}

function physicalOptionKey(option: IPhysicalAttackOption): string {
  return option.limb
    ? `${option.attackType}:${option.limb}`
    : option.attackType;
}

/** The roll of one blow and what a hit does. */
function PhysicalFigures({
  option,
}: {
  readonly option: IPhysicalAttackOption;
}): React.ReactElement {
  return (
    <>
      <RollText
        text={
          option.toHit.automaticHit
            ? 'Automatic hit'
            : `TN ${option.toHit.finalToHit}`
        }
      />{' '}
      {!dealsNoDamage(option.attackType) && option.damage.targetDamage > 0 && (
        <>
          · <RollText text={`${option.damage.targetDamage} dmg`} />
        </>
      )}
      <PhysicalAttackEffect attackType={option.attackType} separator="· " />
      {option.damage.damageOnSpikes !== undefined &&
        ` (${option.damage.damageOnSpikes} on spikes)`}
    </>
  );
}

export interface IPhysicalControlsProps {
  readonly unitId: string;
  readonly targets: readonly ITargetOption[];
  readonly targetId: string | null;
  readonly options: readonly IPhysicalAttackOption[];
  readonly optionKey: string | null;
  readonly busy: boolean;
  readonly onTarget: (unitId: string) => void;
  readonly onOption: (key: string) => void;
  readonly onAction: (action: CampaignAction) => void;
}

export function PhysicalControls(
  props: IPhysicalControlsProps,
): React.ReactElement {
  const { targets, targetId, options, optionKey, busy } = props;
  const chosen = options.find(
    (option) => physicalOptionKey(option) === optionKey,
  );
  return (
    <div className="flex flex-col gap-4">
      {targets.length ? (
        <RadioGroup
          label="Physical Target"
          value={targetId}
          onChange={props.onTarget}
          options={targets.map((target) => ({
            value: target.unitId,
            label: target.name,
          }))}
        />
      ) : (
        <p className="text-text-theme-secondary text-sm">
          No enemy is within reach for a physical attack.
        </p>
      )}
      {targetId && (
        <RadioGroup
          label="Physical Attack"
          value={optionKey}
          onChange={props.onOption}
          options={options.map((option) => ({
            value: physicalOptionKey(option),
            label: (
              <span className="flex w-full flex-wrap justify-between gap-x-2">
                <span>{attackTypeLabel(option.attackType, option.limb)}</span>
                {!needsNoRoll(option.attackType, option.toHit.finalToHit) && (
                  <span className="text-text-theme-secondary text-xs">
                    {(option.arms ?? [option]).map((blow, index) => (
                      <React.Fragment key={physicalOptionKey(blow)}>
                        {index > 0 && ' + '}
                        <PhysicalFigures option={blow} />
                      </React.Fragment>
                    ))}
                  </span>
                )}
              </span>
            ),
          }))}
        />
      )}
      <div className={actionRowClass}>
        <Button
          variant="primary"
          size="sm"
          disabled={busy || !targetId || !chosen}
          onClick={() =>
            targetId &&
            chosen &&
            props.onAction(physicalAction(props.unitId, targetId, chosen))
          }
        >
          Declare Physical Attack
        </Button>
        <PassButton
          unitId={props.unitId}
          busy={busy}
          onAction={props.onAction}
        />
      </div>
    </div>
  );
}

/**
 * When the enemy's choices become visible. Legacy turns seal every
 * declaration until its phase closes. A version-4 move is public once its
 * unit locks, firing orders once every shooting unit locks (they then
 * resolve together), and physical attacks when their window closes.
 */
export function opponentRevealGuidance(sequencedPhase?: GamePhase): string {
  switch (sequencedPhase) {
    case GamePhase.Movement:
      return 'Each enemy move shows on the map as soon as that unit locks.';
    case GamePhase.WeaponAttack:
      return `Enemy firing orders show once every shooting unit locks. ${SHOTS_LOCK_GUIDANCE}`;
    case GamePhase.PhysicalAttack:
      return 'Enemy physical attacks stay sealed until this phase ends.';
    default:
      return 'Moves and physical attacks stay sealed until their phase ends; weapon attacks stay sealed until all attacks are revealed.';
  }
}

export function OpponentControls({
  busy,
  onOpponent,
  sequencedPhase,
}: {
  readonly busy: boolean;
  readonly onOpponent: () => void;
  /** The phase of a version-4 sequenced turn; omit for legacy turns. */
  readonly sequencedPhase?: GamePhase;
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-text-theme-secondary text-sm">
        The enemy commander decides this activation.{' '}
        {opponentRevealGuidance(sequencedPhase)}
      </p>
      <div className={actionRowClass}>
        <Button
          variant="primary"
          size="sm"
          disabled={busy}
          onClick={onOpponent}
        >
          Resolve Enemy Activation
        </Button>
      </div>
    </div>
  );
}

export function AdvanceControls({
  busy,
  detail,
  label,
  onAction,
}: {
  readonly busy: boolean;
  readonly detail?: string;
  readonly label?: string;
  readonly onAction: (action: CampaignAction) => void;
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-3">
      {detail && <p className="text-text-theme-secondary text-sm">{detail}</p>}
      <div className={actionRowClass}>
        <Button
          variant="primary"
          size="sm"
          disabled={busy}
          onClick={() => onAction(ADVANCE_PHASE_ACTION)}
        >
          {label ?? 'Advance Phase'}
        </Button>
      </div>
    </div>
  );
}
