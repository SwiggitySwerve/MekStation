/**
 * Coolant pods. A pod is ammunition no weapon takes: a bin with one round that
 * the Heat Phase of a 'Mech or fighter spends for one more point of cooling
 * from each working heat sink, single or double, one pod a turn (MegaMek
 * 48fcb2f64a1b HeatResolver.java:525-564, :1089-1128). It is used by itself
 * when the unit would stay too hot, unless its player orders otherwise
 * (AmmoType.java:15426), so the computer needs no order of its own.
 */
import type {
  IAmmoSlotState,
  IEquipmentOrder,
  IUnitGameState,
} from '@/types/gameplay';

import { atmRound, isCoolantPodBin, isInfernoBin } from './ammoTracking/state';
import { tracksHeat } from './damage/plasmaCannon';

/**
 * When a pod is used: `dump` this turn, `safe` when too much heat would be
 * left, `efficient` when none of its cooling is wasted, `off` never.
 */
export type CoolantPodMode = 'dump' | 'safe' | 'efficient' | 'off';

const ORDER_PREFIX = 'coolant-pod:';
const MODES: readonly CoolantPodMode[] = ['dump', 'safe', 'efficient', 'off'];

/** More heat than this left over uses a pod in `safe` mode. */
const SAFE_HEAT = 13;
/** The same for a unit that carries infernos. */
const SAFE_HEAT_WITH_INFERNOS = 9;

type Bins = Pick<IUnitGameState, 'ammoState'>;
type PodCarrier = Bins & Pick<IUnitGameState, 'destroyedLocations'>;

/** The order's `weaponId` that sets the unit's coolant pods to a mode. */
export function coolantPodOrderId(mode: CoolantPodMode): string {
  return `${ORDER_PREFIX}${mode}`;
}

/** The mode an order's `weaponId` names, if it is for coolant pods. */
export function coolantPodOrder(
  weaponId: string | undefined,
): CoolantPodMode | undefined {
  return MODES.find((mode) => coolantPodOrderId(mode) === weaponId);
}

/** The full pods; one is lost with its location. */
function usablePods({
  ammoState,
  destroyedLocations,
}: PodCarrier): readonly IAmmoSlotState[] {
  return Object.values(ammoState ?? {}).filter(
    (bin) =>
      isCoolantPodBin(bin) &&
      bin.remainingRounds > 0 &&
      !destroyedLocations.includes(bin.location),
  );
}

/** The unit after the order: `dump` is for its next pod only, the rest for all. */
export function withCoolantPodMode<T extends PodCarrier>(
  unit: T,
  mode: CoolantPodMode,
): T {
  const pods = usablePods(unit);
  const ordered = mode === 'dump' ? pods.slice(0, 1) : pods;
  return {
    ...unit,
    ammoState: {
      ...unit.ammoState,
      ...Object.fromEntries(
        ordered.map(({ coolant: _, ...pod }) => [
          pod.binId,
          mode === 'safe' ? pod : { ...pod, coolant: mode },
        ]),
      ),
    },
  };
}

/** Whether heat would set infernos of the unit off (Entity.java:11122-11147). */
function carriesInfernos({ ammoState }: Bins): boolean {
  return Object.values(ammoState ?? {}).some(
    (bin) =>
      bin.remainingRounds > 0 && (isInfernoBin(bin) || atmRound(bin) === 'iiw'),
  );
}

/**
 * The pod the Heat Phase spends and what it cools, or undefined.
 * `heatLeft` is the heat above what the unit sinks without it.
 */
export function coolantPodUse(
  unit: PodCarrier & Pick<IUnitGameState, 'combatState' | 'unitType'>,
  heatLeft: number,
  workingSinks: number,
): { readonly pod: IAmmoSlotState; readonly cooling: number } | undefined {
  if (!tracksHeat(unit)) return undefined;
  const cooling = Math.max(0, workingSinks);
  const pod = usablePods(unit).find(({ coolant = 'safe' }) => {
    switch (coolant) {
      case 'dump':
        return true;
      case 'safe':
        return (
          heatLeft >
          (carriesInfernos(unit) ? SAFE_HEAT_WITH_INFERNOS : SAFE_HEAT)
        );
      case 'efficient':
        return heatLeft >= cooling;
      default:
        return false;
    }
  });
  return pod && { pod, cooling };
}

const ORDER_TEXT: Readonly<
  Record<CoolantPodMode, Pick<IEquipmentOrder, 'label' | 'detail'>>
> = {
  dump: {
    label: 'Use Coolant Pod Now',
    detail:
      'Cools one more heat for each working heat sink this turn. The pod is spent.',
  },
  safe: {
    label: 'Coolant Pod When Too Hot',
    detail:
      'Uses a pod by itself when 14 heat or more would be left, 10 with infernos aboard.',
  },
  efficient: {
    label: 'Coolant Pod Only in Full',
    detail: 'Uses a pod by itself when none of its cooling is wasted.',
  },
  off: { label: 'Keep Coolant Pods', detail: 'No pod is used.' },
};

/** The modes the unit's next pod is not in. */
export function coolantPodOrders(
  unit: IUnitGameState,
): readonly IEquipmentOrder[] {
  const [next] = usablePods(unit);
  if (!next || !tracksHeat(unit)) return [];
  return MODES.filter((mode) => mode !== (next.coolant ?? 'safe')).map(
    (mode) => ({
      weaponId: coolantPodOrderId(mode),
      on: true,
      ...ORDER_TEXT[mode],
    }),
  );
}
