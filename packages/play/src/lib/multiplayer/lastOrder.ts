/**
 * The last order this tab gave in a match and what became of it. The tab keeps
 * it over a reload, so the player can be told, and an order nobody answered is
 * sent again with its own id: the server then answers for it instead of
 * carrying it out twice (`matchIntentIdentity.ts`).
 */
import {
  IntentSchema,
  type IIntent,
  type IIntentPayload,
} from '@/types/multiplayer/Protocol';

export type OrderAnswer =
  | { readonly result: 'accepted' }
  | {
      readonly result: 'refused';
      readonly code?: string;
      readonly reason?: string;
    }
  /** The server has no word of it, and the battle has gone on since. */
  | { readonly result: 'missed' }
  /** The battle was taken back since. */
  | { readonly result: 'undone' };

export interface ILastOrder {
  readonly order: IIntent;
  /** Absent while nobody has answered. */
  readonly answer?: OrderAnswer;
}

export interface ILastOrderStore {
  read(): ILastOrder | null;
  write(last: ILastOrder | null): void;
}

/** The orders of a battle. What is done in the lobby is none. */
const ORDER_NAMES: Partial<Record<IIntentPayload['kind'], string>> = {
  Move: 'Move',
  Stand: 'Stand Up',
  GoProne: 'Go Prone',
  ChangeAltitude: 'Change Altitude',
  ActivateMovementEnhancement: 'Movement Boost',
  TorsoTwist: 'Torso Twist',
  ClearTurretJam: 'Clear Turret Jam',
  ClearWeaponJam: 'Clear Weapon Jam',
  SwitchStealthArmor: 'Switch Stealth Armor',
  SwitchEquipment: 'Switch Equipment',
  UnitOrder: 'Unit Order',
  Fly: 'Fly',
  ChooseC3Network: 'C3 Network',
  ChooseArrivalHex: 'Arrival Hex',
  Attack: 'Weapon Attack',
  HexAttack: 'Attack on a Hex',
  Strafe: 'Strafe',
  Bomb: 'Bomb',
  Physical: 'Physical Attack',
  RequestSpot: 'Spot',
  AdvancePhase: 'End Phase',
  Pass: 'Pass',
  Concede: 'Concede',
  GmCorrection: 'Correction',
  DeclareResult: 'Declare Result',
  Eject: 'Eject',
  Withdraw: 'Withdraw',
  RevealUnit: 'Reveal Unit',
};

/** The order in words, without its unit; undefined for what is no order. */
export const orderName = ({ kind }: IIntentPayload): string | undefined =>
  ORDER_NAMES[kind];

const RESULTS: readonly unknown[] = [
  'accepted',
  'refused',
  'missed',
  'undone',
] satisfies readonly OrderAnswer['result'][];

function parse(text: string | null): ILastOrder | null {
  if (!text) return null;
  const { order, answer } = JSON.parse(text) as Partial<ILastOrder>;
  const parsed = IntentSchema.safeParse(order);
  if (!parsed.success) return null;
  return {
    order: parsed.data,
    ...(answer && RESULTS.includes(answer.result) ? { answer } : {}),
  };
}

/** The record of one player in one match, in this tab. */
export function lastOrderStore(
  matchId: string,
  playerId: string,
): ILastOrderStore {
  const key = `mekstation.last-order.v1:${JSON.stringify([matchId, playerId])}`;
  return {
    read() {
      try {
        return parse(window.sessionStorage.getItem(key));
      } catch {
        return null;
      }
    },
    write(last) {
      try {
        if (last) window.sessionStorage.setItem(key, JSON.stringify(last));
        else window.sessionStorage.removeItem(key);
      } catch {
        // Without storage the order is forgotten with the page.
      }
    },
  };
}
