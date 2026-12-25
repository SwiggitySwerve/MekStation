import {
  BayType,
  type ITransportBay,
} from '@/types/unit/CapitalShipInterfaces';
import { itemAt } from '@/utils/indexed';

export interface ITransportBayTypeRule {
  readonly tokens: readonly string[];
  readonly type: BayType;
}

/**
 * The first rule with a token inside the transporter name gives the bay type;
 * a name no rule matches is cargo. MegaMek writes `mekbay` and reads the older
 * `mechbay` too (BLKFile.java:1612-1616).
 */
export const DEFAULT_CAPITAL_TRANSPORT_BAY_RULES: readonly ITransportBayTypeRule[] =
  [
    // BayType has no ProtoMek member, and `protomekbay` contains `mekbay`.
    { tokens: ['protomek'], type: BayType.CARGO },
    { tokens: ['mech', 'mekbay'], type: BayType.MECH },
    { tokens: ['vehicle'], type: BayType.VEHICLE },
    { tokens: ['infantry', 'troopspace'], type: BayType.INFANTRY },
    { tokens: ['battlearmor'], type: BayType.BATTLE_ARMOR },
    { tokens: ['fighter', 'asf'], type: BayType.FIGHTER },
    { tokens: ['smallcraft'], type: BayType.SMALL_CRAFT },
    // Both names contain `cargo`. Insulated and refrigerated bays have no member.
    { tokens: ['liquidcargo'], type: BayType.LIQUID_CARGO },
    { tokens: ['livestock'], type: BayType.LIVESTOCK },
    { tokens: ['cargo'], type: BayType.CARGO },
  ];

export function parseCapitalTransporterString(
  transporter: string,
  bayNumber: number,
  rules: readonly ITransportBayTypeRule[] = DEFAULT_CAPITAL_TRANSPORT_BAY_RULES,
): ITransportBay | null {
  const parts = transporter.toLowerCase().split(':');
  if (parts.length < 2) return null;

  const typeStr = itemAt(parts, 0);
  const rawCapacity = itemAt(parts, 1);
  const rawDoors = parts[2];
  const type =
    rules.find((rule) => rule.tokens.some((token) => typeStr.includes(token)))
      ?.type ?? BayType.CARGO;

  return {
    type,
    capacity: parseFloat(rawCapacity) || 0,
    doors: rawDoors !== undefined ? parseInt(rawDoors, 10) : 1,
    bayNumber,
  };
}
