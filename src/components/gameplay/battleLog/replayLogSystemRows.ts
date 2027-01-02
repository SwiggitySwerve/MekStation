import type { AppIconName } from '@/components/ui/AppIcon';
import type {
  IBlueShieldCheckedPayload,
  IArrivalHexChosenPayload,
  ITunnelExitChosenPayload,
  IUnitCameUpPayload,
  IUnitWentBelowPayload,
  IC3NetworkChosenPayload,
  ICoolingFlawCheckedPayload,
  IDesignatorMarkerAppliedPayload,
  IEmpMinefieldEffectAppliedPayload,
  IEquipmentSwitchedPayload,
  IGameEvent,
  IArtilleryFiredPayload,
  IHexAttackDeclaredPayload,
  BombingKind,
  HexTargetKind,
  StructureKind,
  IHexAttackResolvedPayload,
  IHexCoordinate,
  IMinefieldChangedPayload,
  IRadicalHeatSinksCheckedPayload,
  ISearchlightCheckedPayload,
  IGhostTargetRolledPayload,
  IStealthArmorSwitchedPayload,
  IUnitOrderGivenPayload,
  IUnitShockedPayload,
  IWeaponJamChangedPayload,
  UnitOrder,
} from '@/types/gameplay';

import {
  isCompleteSentence,
  shockName,
  shockOutcome,
} from '@/components/gameplay/EventLogDisplay.conditionText';
import { rollComparison } from '@/components/gameplay/rollReadout';
import {
  clearedInTheOpen,
  isMinefieldFound,
} from '@/lib/battle-session/hiddenMinefields';
import { GameEventType } from '@/types/gameplay';
import {
  ammoDumpOrderBin,
  CREW_SWAP_ORDER_ID,
  RADICAL_HEAT_SINKS_ORDER_ID,
  shieldOrder,
  vibrobladeOrderArm,
} from '@/types/gameplay/GameSessionStatusEvents';
import { plural } from '@/utils/formatting/plural';
import { BOMBS, isBombing } from '@/utils/gameplay/aerospace/bombs';
import { isAmmoFeedOrder } from '@/utils/gameplay/ammoFeedOrder';
import { ARM_FLIP_ORDER_ID } from '@/utils/gameplay/armFlip';
import { stalkedBy } from '@/utils/gameplay/bloodStalker';
import { isStrikeId } from '@/utils/gameplay/buildingStrikeOrder';
import {
  coolantPodOrder,
  type CoolantPodMode,
} from '@/utils/gameplay/coolantPods';
import { isMountOrder } from '@/utils/gameplay/directionalTorsoMounts';
import {
  ghostTargetOrder,
  ghostTargetSwitch,
} from '@/utils/gameplay/ghostTargetState';
import {
  lightUpTargetOf,
  litByUntoldOrder,
  SEARCHLIGHT_ORDER_ID,
} from '@/utils/gameplay/searchlights';

import type { IReplayLogRow, IReplayLogUnit } from './replayLogRows';

import { roundLabel } from './roundLabel';

/** What a unit aims at a hex. */
function aimedNoun({
  targetKind,
  weaponAttacks,
}: IHexAttackDeclaredPayload): string {
  if (isBombing(targetKind) || targetKind === 'micro-bomb') return 'bomb';
  return weaponAttacks.some(({ weaponId }) => isStrikeId(weaponId))
    ? 'attack'
    : 'weapon';
}

type SystemRow = Pick<
  IReplayLogRow,
  'icon' | 'sign' | 'actor' | 'text' | 'target' | 'roll' | 'result' | 'muted'
>;

const NEXT_ROUND = 'next round';

const ORDER_ROWS: Readonly<
  Record<UnitOrder, Pick<SystemRow, 'sign' | 'text' | 'result'>>
> = {
  ecm: { sign: 'sensors', text: 'ECM', result: NEXT_ROUND },
  eccm: { sign: 'sensors', text: 'ECCM', result: NEXT_ROUND },
  'ecm-eccm': { sign: 'sensors', text: 'ECM & ECCM', result: NEXT_ROUND },
  'ecm-off': { sign: 'sensors', text: 'ECM off', result: NEXT_ROUND },
  'ghost-targets': {
    sign: 'sensors',
    text: 'Ghost Targets',
    result: NEXT_ROUND,
  },
  'ecm-ghost': {
    sign: 'sensors',
    text: 'ECM & Ghost Targets',
    result: NEXT_ROUND,
  },
  'eccm-ghost': {
    sign: 'sensors',
    text: 'ECCM & Ghost Targets',
    result: NEXT_ROUND,
  },
  'target-long': { sign: 'range', text: 'Long range', result: NEXT_ROUND },
  'target-short': { sign: 'range', text: 'Short range', result: NEXT_ROUND },
  'shut-down': { sign: 'power', text: 'Shut down' },
  'start-up': { sign: 'power', text: 'Started up' },
  dodge: { sign: 'shield', text: 'Dodging', result: 'TN +2' },
  'clear-jam': { text: 'Jam: clearing' },
  detonate: { sign: 'ammo-explosion', text: 'Implants detonate' },
  'detonate-half': {
    sign: 'ammo-explosion',
    text: 'Half the implants detonate',
  },
  'lay-charges': { sign: 'mine', text: 'Laying charges' },
  'set-charges': { sign: 'mine', text: 'Charges set' },
  'detonate-charges': {
    sign: 'ammo-explosion',
    text: 'Charges',
    result: 'end of round',
  },
  'lay-mines': { sign: 'mine', text: 'Laid mines', result: 'no fire' },
  'lay-mines-after-move': {
    sign: 'mine',
    text: 'Mines after move',
    result: 'order changed',
  },
};

const EMP_RESULT: Readonly<
  Record<IEmpMinefieldEffectAppliedPayload['effect'], string>
> = {
  none: 'no effect',
  interference: 'systems disrupted',
  shutdown: 'shut down',
};

const passed = (ok: boolean): Pick<SystemRow, 'result' | 'muted'> => ({
  result: ok ? 'Passed' : 'Failed',
  muted: ok,
});

const rolled = (roll: number, target?: number): string =>
  rollComparison(roll, target).trim();

const GHOST_TARGET_LOST = {
  immune: 'Probe Sees Through It',
  capped: 'Has Three Already',
  suppressed: 'Suppressed by ECM',
  lapsed: 'Out of Reach',
} as const;

function hexShotResult(p: IHexAttackResolvedPayload): string {
  if ((isBombing(p.targetKind) || p.targetKind === 'micro-bomb') && !p.hit)
    return p.landed ? `Fell at ${p.landed.q},${p.landed.r}` : 'Off the Map';
  if (!p.hit) return missText(p);
  if (p.weaponId === BOMBS.inferno.weaponId) return '5 Infernos';
  if (p.weaponId === BOMBS.thunder.weaponId || p.round === 'fascam')
    return 'Mines Laid';
  if (p.round === 'smoke') return 'Smoke Laid';
  if (p.round === 'flechette') return 'Flechettes';
  const { ignitionNumber, ignitionRoll } = p;
  const lit =
    ignitionNumber !== undefined &&
    (ignitionRoll ?? ignitionNumber) >= ignitionNumber;
  if (p.targetKind === 'ignite') return lit ? 'Lit' : 'No Fire';
  return `Damage ${p.damage}${lit ? ', Lit' : ''}`;
}

/** The ground a shot was aimed at, with its hex. */
const GROUND_NAME = {
  woods: 'Woods',
  ice: 'Ice',
  building: 'Building',
  bridge: 'Bridge',
  'fuel-tank': 'Fuel Tank',
  ignite: 'Hex',
  artillery: 'Hex',
  'micro-bomb': 'Hex',
  'dive-bomb': 'Hex',
  'altitude-bomb': 'Hex',
};
const ground = (
  kind: HexTargetKind | StructureKind | BombingKind,
  hex: IHexCoordinate,
) => ({
  name: `${GROUND_NAME[kind]} ${hex.q},${hex.r}`,
});

/** An artillery shell that misses still lands somewhere. */
function missText({
  targetKind,
  landed,
  homing,
}: IHexAttackResolvedPayload): string {
  if (homing) return homing.targetId ? 'Miss' : 'No TAG';
  if (landed) return `Landed ${landed.q},${landed.r}`;
  return targetKind === 'artillery' ? 'Off the Map' : 'Miss';
}

const COOLANT_POD_RESULT: Readonly<Record<CoolantPodMode, string>> = {
  dump: 'Now',
  safe: 'When Too Hot',
  efficient: 'Only in Full',
  off: 'Kept',
};

/** An order that switches one device; the other equipment orders keep their sentence. */
function switchedRow(
  order: IEquipmentSwitchedPayload,
  unit: (id: unknown) => IReplayLogUnit | undefined,
  actor?: IReplayLogUnit,
): SystemRow | undefined {
  const { weaponId, on } = order;
  const row = (device: string, result?: string): SystemRow => ({
    icon: 'status',
    sign: 'equipment',
    actor,
    text: `${device} ${on ? 'on' : 'off'}`,
    result,
  });
  const lit = litByUntoldOrder(order);
  if (lit) {
    const [first, ...others] = lit.map(unit);
    return {
      icon: 'status',
      sign: 'searchlight',
      actor: actor ?? { name: 'Unseen unit' },
      text: 'Searchlight',
      target: first,
      ...(others.length > 0
        ? { result: `+ ${others.map((other) => other?.name).join(', ')}` }
        : {}),
    };
  }
  if (weaponId === undefined) return row('Blue Shield', NEXT_ROUND);
  if (weaponId === SEARCHLIGHT_ORDER_ID)
    return { ...row('Searchlight'), sign: 'searchlight' };
  const litId = lightUpTargetOf(weaponId);
  if (litId !== undefined)
    return {
      icon: 'status',
      sign: 'searchlight',
      actor,
      text: 'Searchlight',
      target: unit(litId),
    };
  const ghost = ghostTargetOrder(weaponId);
  if (ghost)
    return {
      icon: 'status',
      sign: 'sensors',
      actor,
      text: ghost.targetId || ghost.secret ? 'Ghost target' : 'No ghost target',
      ...(ghost.secret ? { result: 'Chosen' } : {}),
      ...(ghost.targetId ? { target: unit(ghost.targetId) } : {}),
    };
  if (ghostTargetSwitch(weaponId) !== undefined)
    return row('Ghost Targets', NEXT_ROUND);
  if (weaponId === CREW_SWAP_ORDER_ID)
    return {
      icon: 'status',
      sign: 'swap',
      actor,
      text: on ? 'Crew seats' : 'Crew seats stay',
      ...(on ? { result: NEXT_ROUND } : {}),
    };
  if (weaponId === RADICAL_HEAT_SINKS_ORDER_ID)
    return row('Radical heat sinks');
  const coolant = coolantPodOrder(weaponId);
  if (coolant)
    return {
      icon: 'heat',
      actor,
      text: 'Coolant pod',
      result: COOLANT_POD_RESULT[coolant],
    };
  return vibrobladeOrderArm(weaponId) ? row('Vibroblade') : undefined;
}

/** The icon of an equipment order that is told as a sentence. */
export function equipmentOrderSign({
  type,
  payload,
}: IGameEvent): AppIconName | undefined {
  if (type !== GameEventType.EquipmentSwitched) return undefined;
  const { weaponId } = (payload ?? {}) as Partial<IEquipmentSwitchedPayload>;
  if (!weaponId) return undefined;
  if (isMountOrder(weaponId) || weaponId === ARM_FLIP_ORDER_ID)
    return 'rotate-right';
  if (stalkedBy(weaponId) !== undefined) return 'eye';
  if (isAmmoFeedOrder(weaponId)) return 'swap';
  if (shieldOrder(weaponId)) return 'shield';
  return ammoDumpOrderBin(weaponId) === undefined ? 'power' : 'trash';
}

/** What a marker is called on a row that shows the sensor icon. */
function markerText(p: IDesignatorMarkerAppliedPayload): string {
  if (p.marker === 'tag') return 'TAG';
  if (p.marker === 'narc') return 'Narc pod';
  const pod = p.podType ?? 'homing';
  return `iNarc ${pod === 'ecm' ? 'ECM' : pod} pod`;
}

function buildRow(
  event: IGameEvent,
  unit: (id: unknown) => IReplayLogUnit | undefined,
): SystemRow | undefined {
  const actor = unit((event.payload as { unitId?: string }).unitId);
  switch (event.type) {
    // Only a detonation, a field the viewer's side found and one cleared in the
    // open are told. Anything else stays unspecific so the row cannot give a
    // hidden field away.
    case GameEventType.MinefieldChanged: {
      const p = event.payload as IMinefieldChangedPayload;
      const exploded =
        p.operation === 'detonate' || p.reason === 'movement_detonation';
      if (isMinefieldFound(p) && p.hex)
        return {
          icon: 'status',
          text: `Minefield: found ${p.hex.q},${p.hex.r}`,
        };
      if (clearedInTheOpen(p) && p.hex)
        return {
          icon: 'status',
          text: `Minefield: cleared ${p.hex.q},${p.hex.r}`,
        };
      return exploded && p.hex
        ? {
            icon: 'status',
            text: `Minefield exploded: ${p.hex.q},${p.hex.r}`,
          }
        : { icon: 'status', text: 'Minefield: changed' };
    }
    case GameEventType.EmpMinefieldEffectApplied: {
      const p = event.payload as IEmpMinefieldEffectAppliedPayload;
      return {
        icon: 'status',
        actor,
        text: 'Minefield: EMP',
        roll: rolled(p.modifiedRoll),
        result: EMP_RESULT[p.effect],
      };
    }
    case GameEventType.UnitShocked: {
      const p = event.payload as IUnitShockedPayload;
      return {
        icon: 'status',
        sign: 'shock',
        actor,
        text: shockName(p),
        roll: rolled(p.roll + (p.modifier ?? 0)),
        result: p.effect ? shockOutcome(p, ', rounds: ', '') : undefined,
      };
    }
    case GameEventType.WeaponJamChanged: {
      const p = event.payload as IWeaponJamChangedPayload;
      return {
        icon: 'status',
        actor,
        text: `Jam: ${p.weaponName}`,
        roll: rolled(p.roll, p.targetNumber),
        // The jam itself needs no outcome beside its icon.
        ...(p.jammed && p.targetNumber === undefined ? {} : passed(!p.jammed)),
      };
    }
    case GameEventType.HexAttackDeclared: {
      const p = event.payload as IHexAttackDeclaredPayload;
      return {
        icon: 'attack',
        actor: unit(p.attackerId),
        text: `Aimed ${plural(p.weaponAttacks.length, aimedNoun(p))}`,
        target: ground(p.targetKind, p.hex),
      };
    }
    case GameEventType.ArtilleryFired: {
      const p = event.payload as IArtilleryFiredPayload;
      return {
        icon: 'attack',
        sign: 'indirect-fire',
        actor: unit(p.attackerId),
        text: p.weaponName,
        result: `Lands ${roundLabel(p.landsTurn)}`,
      };
    }
    case GameEventType.HexAttackResolved: {
      const p = event.payload as IHexAttackResolvedPayload;
      return {
        icon: p.hit ? 'attack' : 'miss',
        actor: unit(p.attackerId),
        text: p.weaponName,
        target:
          unit((p.homing ?? p.flak)?.targetId) ?? ground(p.targetKind, p.hex),
        // A demolition charge explodes without a roll.
        ...(p.toHitNumber > 0 && { roll: rolled(p.roll, p.toHitNumber) }),
        result: hexShotResult(p),
        muted: !p.hit,
      };
    }
    case GameEventType.UnitOrderGiven: {
      const { order, troopers, charge } =
        event.payload as IUnitOrderGivenPayload;
      const row = ORDER_ROWS[order];
      return (
        row && {
          icon: 'status',
          actor,
          ...row,
          ...(troopers && { result: plural(troopers, 'trooper') }),
          ...(charge && {
            target: {
              name: `Hex ${charge.hex.q},${charge.hex.r}, ${charge.damage} damage`,
            },
          }),
        }
      );
    }
    case GameEventType.C3NetworkChosen: {
      const { peerId } = event.payload as IC3NetworkChosenPayload;
      return {
        icon: 'status',
        sign: peerId === null ? 'unlink' : 'link',
        actor,
        text: 'C3',
        target: unit(peerId),
      };
    }
    case GameEventType.UnitWentBelow: {
      const { entrance } = event.payload as Partial<IUnitWentBelowPayload>;
      if (!entrance) return undefined;
      return {
        icon: 'status',
        sign: 'tunnel-in',
        actor,
        text: `${entrance.q},${entrance.r}`,
      };
    }
    case GameEventType.TunnelExitChosen: {
      const { exit, due } = event.payload as Partial<ITunnelExitChosenPayload>;
      if (!exit) return undefined;
      return {
        icon: 'status',
        sign: 'location',
        actor,
        text: `Up at ${exit.q},${exit.r}`,
        result: `End of Round ${due}`,
      };
    }
    case GameEventType.UnitCameUp: {
      const { position } = event.payload as Partial<IUnitCameUpPayload>;
      if (!position) return undefined;
      return {
        icon: 'status',
        sign: 'tunnel-out',
        actor,
        text: `${position.q},${position.r}`,
      };
    }
    case GameEventType.ArrivalHexChosen: {
      const { hex, taken } = event.payload as Partial<IArrivalHexChosenPayload>;
      if (hex === undefined) return undefined;
      return {
        icon: 'status',
        sign: 'location',
        actor,
        text: hex ? `Arrives at ${hex.q},${hex.r}` : 'Arrives at its edge',
        ...(taken && { result: 'Chosen hex not free' }),
      };
    }
    case GameEventType.StealthArmorSwitched: {
      const { on } = event.payload as IStealthArmorSwitchedPayload;
      if (typeof on !== 'boolean') return undefined;
      return {
        icon: 'status',
        sign: 'equipment',
        actor,
        text: `Stealth armor ${on ? 'on' : 'off'}`,
        result: NEXT_ROUND,
      };
    }
    case GameEventType.EquipmentSwitched: {
      const order = event.payload as IEquipmentSwitchedPayload;
      return typeof order.on === 'boolean'
        ? switchedRow(order, unit, actor)
        : undefined;
    }
    // Only a coolant pod reaches this: a shot's row tells its own rounds.
    case GameEventType.AmmoConsumed:
      return { icon: 'heat', actor, text: 'Coolant pod', result: 'Used' };
    case GameEventType.DesignatorMarkerApplied: {
      const p = event.payload as IDesignatorMarkerAppliedPayload;
      if (!p.marker) return undefined;
      return {
        icon: 'status',
        sign: 'sensors',
        actor: unit(p.attackerId),
        text: markerText(p),
        target: unit(p.targetId),
        result: p.fromNextTurn ? NEXT_ROUND : undefined,
      };
    }
    case GameEventType.CoolingFlawChecked: {
      const p = event.payload as ICoolingFlawCheckedPayload;
      if (typeof p.active !== 'boolean') return undefined;
      return {
        icon: 'heat',
        actor,
        text: 'Flawed cooling',
        roll: rolled(p.roll),
        ...passed(!p.active),
      };
    }
    case GameEventType.RadicalHeatSinksChecked: {
      const p = event.payload as IRadicalHeatSinksCheckedPayload;
      if (typeof p.failed !== 'boolean') return undefined;
      return {
        icon: 'heat',
        actor,
        text: 'Radical heat sinks',
        roll: rolled(p.roll, p.targetNumber),
        ...passed(!p.failed),
      };
    }
    case GameEventType.SearchlightChecked: {
      const p = event.payload as ISearchlightCheckedPayload;
      if (typeof p.destroyed !== 'boolean') return undefined;
      return {
        icon: 'status',
        sign: 'searchlight',
        actor,
        text: 'Searchlight',
        roll: rolled(p.roll),
        ...passed(!p.destroyed),
      };
    }
    case GameEventType.GhostTargetRolled: {
      const p = event.payload as Partial<IGhostTargetRolledPayload>;
      if (!p.result) return undefined;
      const text = p.protects ? 'Ghost target protects' : 'Ghost target jams';
      return {
        icon: 'status',
        sign: 'sensors',
        actor: unit(p.unitId),
        text,
        target: unit(p.targetId),
        ...(p.roll === undefined
          ? {}
          : { roll: rolled(p.roll, p.targetNumber) }),
        ...(p.result === 'success' || p.result === 'failed'
          ? passed(p.result === 'success')
          : { result: GHOST_TARGET_LOST[p.result] }),
      };
    }
    case GameEventType.BlueShieldChecked: {
      const p = event.payload as IBlueShieldCheckedPayload;
      return {
        icon: 'status',
        sign: 'shield',
        actor,
        text: 'Blue Shield',
        ...(p.roll === undefined
          ? { result: `round ${p.turnsUsed}` }
          : {
              roll: rolled(p.roll, p.targetNumber),
              ...passed(!p.burnedOut),
            }),
      };
    }
    default:
      return undefined;
  }
}

/**
 * The short row of a minefield, a jam, a shot at a hex, an order to a unit or
 * a check of its equipment. Undefined for any other event, and for one a
 * viewer may not read in full: its label tells it then.
 */
export function systemRowParts(
  event: IGameEvent,
  unit: (id: unknown) => IReplayLogUnit | undefined,
): SystemRow | undefined {
  try {
    const row = buildRow(event, unit);
    return row &&
      [row.text, row.target?.name, row.result].every(
        (part) => part === undefined || isCompleteSentence(part),
      )
      ? row
      : undefined;
  } catch {
    // A missing nested field.
    return undefined;
  }
}
