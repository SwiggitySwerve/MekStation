/** A tab remembers unanswered orders and the last answer for each audience.
 * Recovery asks about their ids. It never repeats their instructions. */
import { z } from 'zod';

import {
  IntentSchema,
  OrderResultSchema,
  type IIntent,
  type IIntentPayload,
} from '@/types/multiplayer/Protocol';

import { isPrivateVote } from './privateVote';
import { isLobbySetup, MATCH_INTENT_KINDS } from './server/matchIntentKinds';

const orderAnswerSchema = z.object({
  result: OrderResultSchema,
  code: z.string().optional(),
  reason: z.string().optional(),
});

export type OrderAnswer = Readonly<z.infer<typeof orderAnswerSchema>>;

export interface ILastOrder {
  readonly order: IIntent;
  /** Absent while nobody has answered. */
  readonly answer?: OrderAnswer;
}

export interface ILastOrderStore {
  read(): readonly ILastOrder[];
  write(orders: readonly ILastOrder[]): void;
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
  EnterTunnel: 'Enter Tunnel',
  Attack: 'Weapon Attack',
  HexAttack: 'Attack on a Hex',
  Strafe: 'Strafe',
  Bomb: 'Bomb',
  Physical: 'Physical Attack',
  RequestSpot: 'Spot',
  AdvancePhase: 'End Phase',
  Pass: 'Pass',
  Concede: 'Concede',
  DeclineConcede: 'Decline Concession',
  GmCorrection: 'Correction',
  DeclareResult: 'Declare Result',
  Eject: 'Eject',
  Withdraw: 'Withdraw',
  RevealUnit: 'Reveal Unit',
  TakeOver: 'Take Over',
  MarkSeatAi: 'Hand Over to Computer',
  MarkAway: 'Check Attendance',
  EndAway: 'Return to Battle',
  ForfeitMatch: 'Forfeit Match',
  RewindRequest: 'Request Rewind',
};

/** The order in words, without its unit; undefined for what is no order. */
export const orderName = ({ kind }: IIntentPayload): string | undefined =>
  isLobbySetup(kind) ? undefined : (ORDER_NAMES[kind] ?? 'Battle Order');

const savedOrder = z.object({
  order: IntentSchema,
  answer: orderAnswerSchema.optional(),
});

/** The record of one player in one match, in this tab. */
export function lastOrderStore(
  matchId: string,
  playerId: string,
): ILastOrderStore {
  const key = `mekstation.last-order.v1:${JSON.stringify([matchId, playerId])}`;
  return {
    read() {
      try {
        const value: unknown = JSON.parse(
          window.sessionStorage.getItem(key) ?? '[]',
        );
        return (Array.isArray(value) ? value : [value]).flatMap((entry) => {
          const parsed = savedOrder.safeParse(entry);
          if (!parsed.success) return [];
          const { order } = parsed.data;
          return order.matchId === matchId &&
            order.playerId === playerId &&
            order.intentId &&
            !isLobbySetup(order.intent.kind)
            ? [parsed.data]
            : [];
        });
      } catch {
        return [];
      }
    },
    write(orders) {
      try {
        if (orders.length)
          window.sessionStorage.setItem(key, JSON.stringify(orders));
        else window.sessionStorage.removeItem(key);
      } catch {
        // The live page can still recover a connection without tab storage.
      }
    },
  };
}

/** Ordinary receipts are shared. A vote belongs only to its issuing side. */
function receiptSide({ intent }: IIntent): string | undefined {
  return isPrivateVote(intent) ? intent.side : undefined;
}

/** Keep outstanding orders and recovered notices until they are resolved.
 * A private vote must never displace another board's receipt on reload. */
export class OrderHistory {
  private orders: readonly ILastOrder[];
  private readonly recovering = new Set<string>();
  private readonly reported = new Set<string>();
  private readonly awaiting = new Set<string>();
  private retried = false;

  orderFor(id: string): IIntent | undefined {
    return this.orders.find(({ order }) => order.intentId === id)?.order;
  }

  /** One read-only retry. A missing reply must not block the next notice. */
  onHeartbeat(expire: (id: string) => void): string[] {
    const ids = [...this.awaiting];
    if (!this.retried) {
      this.retried = true;
      return ids;
    }
    for (const id of ids) expire(id);
    return [];
  }

  constructor(private readonly store?: ILastOrderStore) {
    this.orders = store?.read() ?? [];
    for (const { order } of this.orders)
      if (order.intentId) this.recovering.add(order.intentId);
  }

  remember(order: IIntent): boolean {
    if (
      this.orders.some(
        (item) =>
          !item.answer &&
          item.order.expectedHead?.streamGeneration ===
            order.expectedHead?.streamGeneration &&
          item.order.expectedHead?.deliveryCursor ===
            order.expectedHead?.deliveryCursor &&
          JSON.stringify(item.order.intent) === JSON.stringify(order.intent),
      )
    )
      return false;
    const side = receiptSide(order);
    this.orders = [
      ...this.orders.filter(
        (item) =>
          !item.answer ||
          this.recovering.has(item.order.intentId!) ||
          receiptSide(item.order) !== side,
      ),
      { order },
    ];
    this.store?.write(this.orders);
    return true;
  }

  /** An old generation may still contain this order. Only the host can tell. */
  recover(
    changed: boolean,
    tell: (item: ILastOrder) => void,
    generation?: string,
  ): string[] {
    this.retried = false;
    const ask: string[] = [];
    for (const item of this.orders) {
      const id = item.order.intentId!;
      if (changed || !item.answer) this.recovering.add(id);
      if (!this.recovering.has(id)) continue;
      if (changed) this.reported.delete(id);
      if (this.reported.has(id)) continue;
      // A simultaneous End Phase can be acknowledged without a second
      // receipt. Only a different history can invalidate that acknowledgement.
      if (
        item.answer?.result === 'accepted' &&
        item.order.intent.kind === 'AdvancePhase' &&
        item.order.intent.from &&
        (generation === undefined
          ? !changed
          : generation === item.order.expectedHead?.streamGeneration)
      )
        continue;
      if (
        !item.answer ||
        item.answer.result === 'accepted' ||
        item.answer.result === 'unconfirmed'
      ) {
        this.awaiting.add(id);
        ask.push(id);
      }
    }
    this.reportReady(tell);
    return ask;
  }

  answer(
    id: string,
    answer: OrderAnswer,
    tell: (item: ILastOrder) => void,
  ): void {
    const found = this.orders.find((item) => item.order.intentId === id);
    if (!found) return;
    // Votes and other non-engine decisions may persist without a command
    // receipt. Absence is not proof that they were missed.
    const { kind } = found.order.intent;
    if (
      answer.result === 'missed' &&
      (kind === 'Concede' || MATCH_INTENT_KINDS[kind].route !== 'engine')
    )
      answer = { result: 'unconfirmed' };
    // A timeout releases the queue. A later definitive reply corrects
    // that notice once, unless the player has already dismissed it.
    if (
      found.answer?.result === 'unconfirmed' &&
      answer.result !== 'unconfirmed'
    )
      this.reported.delete(id);
    else if (this.reported.has(id) || (found.answer && !this.awaiting.has(id)))
      return;
    this.awaiting.delete(id);
    const answered = { order: found.order, answer };
    this.orders = this.orders.map((item) => (item === found ? answered : item));
    this.store?.write(this.orders);
    this.reportReady(tell);
  }

  /** A locally saved refusal can be ready before an earlier answer arrives. */
  private reportReady(tell: (item: ILastOrder) => void): void {
    // Waiting for a private answer must not delay somebody else's notices.
    const waiting = new Set<string>();
    for (const item of this.orders) {
      const id = item.order.intentId!;
      if (!this.recovering.has(id) || this.reported.has(id)) continue;
      const side = receiptSide(item.order);
      if (side && waiting.has(side)) continue;
      if (this.awaiting.has(id) || !item.answer) {
        if (!side) break;
        waiting.add(side);
        continue;
      }
      this.reported.add(id);
      tell(item);
    }
  }

  dismiss(id: string): void {
    this.orders = this.orders.filter((item) => item.order.intentId !== id);
    this.reported.delete(id);
    this.awaiting.delete(id);
    this.recovering.delete(id);
    this.store?.write(this.orders);
  }
}
