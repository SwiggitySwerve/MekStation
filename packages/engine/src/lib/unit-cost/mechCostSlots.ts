import { parseCriticalSlotToken } from '@/services/units/unitLoaderService/criticalSlotToken';
import { pairedSlotTexts } from '@/utils/construction/superheavyAmmoPairs';

const COST_SLOTS = Symbol('costSlots');

/** The slots last read, and the `criticalSlots` they were read from. */
interface IReadSlots {
  from?: IMechCostUnit['criticalSlots'];
  slots?: readonly IMechCostSlot[];
}

/** The parts of a canonical BattleMech unit file that its price is made from. */
export interface IMechCostUnit {
  readonly tonnage: number;
  readonly techBase: string;
  readonly configuration?: string;
  readonly lamType?: string;
  readonly isOmni?: boolean;
  readonly componentTechBases?: { readonly chassis?: string };
  readonly engine?: { readonly type: string; readonly rating: number };
  readonly gyro?: { readonly type: string };
  readonly cockpit?: string;
  readonly structure?: {
    readonly type: string;
    readonly typeByLocation?: unknown;
    readonly locationTonnage?: unknown;
  };
  readonly armor?: {
    readonly type: string;
    /** Patchwork: MegaMek's armor type number of each location. */
    readonly typeByLocation?: Readonly<Record<string, number>>;
    readonly allocation?: Readonly<
      Record<string, number | { readonly front: number; readonly rear: number }>
    >;
  };
  readonly heatSinks?: { readonly type: string; readonly count: number };
  readonly movement?: { readonly walk: number; readonly jump?: number };
  readonly criticalSlots?: Readonly<
    Record<string, readonly (string | null)[] | undefined>
  >;
  /** Only the items located "Unallocated" are priced from this list. */
  readonly equipment?: readonly {
    readonly id: string;
    readonly location: string;
  }[];
  readonly quirks?: readonly string[];
  /** The head ejects whole; written only when true. */
  readonly fullHeadEjection?: boolean;
  /** Only on a copy made by `withCostSlots`; never in a file. */
  readonly [COST_SLOTS]?: IReadSlots;
}

/** One name in one critical slot; a shared superheavy slot holds two. */
export interface IMechCostSlot {
  readonly location: string;
  /** The name without its pod, turret, rear and armored marks. */
  readonly token: string;
  /** `token` in lower case with only letters and digits. */
  readonly key: string;
  readonly armored: boolean;
  readonly omniPod: boolean;
  /** Mounted in a turret, marked "(T)". */
  readonly turret: boolean;
  /** `:SIZE:` of a variable size item. */
  readonly size: number | undefined;
}

/** Every filled critical slot of the unit, location by location. */
export function mechCostSlots(unit: IMechCostUnit): readonly IMechCostSlot[] {
  const read = unit[COST_SLOTS];
  if (read?.slots && read.from === unit.criticalSlots) return read.slots;
  const slots = readSlots(unit);
  if (read) Object.assign(read, { from: unit.criticalSlots, slots });
  return slots;
}

function readSlots(unit: IMechCostUnit): readonly IMechCostSlot[] {
  return Object.entries(unit.criticalSlots ?? {}).flatMap(([location, cells]) =>
    (cells ?? []).flatMap((cell) =>
      (cell ? pairedSlotTexts(cell) : []).map((text) => {
        const parsed = parseCriticalSlotToken(text);
        const token = parsed.lookupToken;
        return {
          location,
          token,
          key: token.toLowerCase().replace(/[^a-z0-9]/g, ''),
          armored: parsed.isArmored,
          omniPod: parsed.isOmniPodMounted,
          turret: parsed.isTurretMounted,
          size: parsed.parameters.size?.value,
        };
      }),
    ),
  );
}

/**
 * A copy of the design that keeps its slots once `mechCostSlots` has read them,
 * for a caller that asks several questions about one design. Copies spread from
 * it share them, and one given other `criticalSlots` is read again. Do not
 * store it, or change its slots in place.
 */
export function withCostSlots<T extends object>(design: T): T {
  const read: IReadSlots = {};
  return { ...design, [COST_SLOTS]: read };
}

const SYSTEMS =
  /^(shoulder|upperarmactuator|lowerarmactuator|handactuator|hip|upperlegactuator|lowerlegactuator|footactuator|\w*engine|gyro|cockpit|sensors|lifesupport|landinggear|avionics|conversiongear)$/;

/** Actuators, engine, gyro, cockpit and the other fixed systems. */
export function isSystemSlot(slot: IMechCostSlot): boolean {
  return SYSTEMS.test(slot.key);
}
