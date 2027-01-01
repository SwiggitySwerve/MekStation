import type {
  IAMSInterceptionPayload,
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
  IAttackLockedPayload,
  IAttackResolvedPayload,
  IGameEvent,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

type DeclaredWeaponResolutionStatus = 'pending' | 'resolved' | 'rejected';

export interface IDeclaredWeaponLifecycleSlot {
  readonly slotIndex: number;
  readonly weaponId: string;
  readonly occurrenceIndex: number;
  readonly hasWeaponData: boolean;
  readonly status: DeclaredWeaponResolutionStatus;
  readonly resolvedHeat?: number;
}

export interface IDeclaredAttackLifecycle {
  readonly declarationEvent: IGameEvent;
  readonly attackerId: string;
  readonly targetId: string;
  readonly slots: readonly IDeclaredWeaponLifecycleSlot[];
  readonly wholeAttackRejected: boolean;
}

type MutableSlot = Omit<
  IDeclaredWeaponLifecycleSlot,
  'status' | 'resolvedHeat'
> & {
  status: DeclaredWeaponResolutionStatus;
  resolvedHeat?: number;
};

type MutableDeclaration = Omit<
  IDeclaredAttackLifecycle,
  'slots' | 'wholeAttackRejected'
> & {
  readonly slots: MutableSlot[];
  wholeAttackRejected: boolean;
};

export function appendUniqueId(
  record: Record<string, string[]>,
  unitId: string,
  weaponId: string,
): void {
  if (!unitId || !weaponId) return;
  const list = record[unitId] ?? (record[unitId] = []);
  if (!list.includes(weaponId)) list.push(weaponId);
}

function isResolutionWeaponRejection(
  p: IAttackInvalidPayload,
  locked: boolean,
): boolean {
  if (typeof p.weaponId !== 'string' || p.weaponId.length === 0) return false;
  if (p.reason === 'OutOfAmmo') return true;
  // Declaration commands are blocked after AttackLocked, so these after lock can
  // only be resolution-stage rejections.
  return (
    locked &&
    (p.reason === 'WeaponDestroyed' ||
      p.reason === 'WeaponJammed' ||
      p.reason === 'NoLineOfSight')
  );
}

function createMutableDeclarationLifecycle(
  declarationEvent: IGameEvent,
): MutableDeclaration {
  // Hidden information can cut which weapons they were: no slots then.
  const payload = declarationEvent.payload as Omit<
    IAttackDeclaredPayload,
    'weapons'
  > &
    Partial<Pick<IAttackDeclaredPayload, 'weapons'>>;
  const dataIds = new Set(
    (payload.weaponAttacks ?? []).map((entry) => entry.weaponId),
  );
  const counts = new Map<string, number>();
  const slots: MutableSlot[] = (payload.weapons ?? []).map(
    (weaponId, slotIndex) => {
      const occurrenceIndex = counts.get(weaponId) ?? 0;
      counts.set(weaponId, occurrenceIndex + 1);
      return {
        slotIndex,
        weaponId,
        occurrenceIndex,
        hasWeaponData: dataIds.has(weaponId),
        status: 'pending',
      };
    },
  );
  return {
    declarationEvent,
    attackerId: payload.attackerId,
    targetId: payload.targetId,
    slots,
    wholeAttackRejected: false,
  };
}

function buildOrderedTurnEvents(
  events: readonly IGameEvent[],
  turn: number,
  synthetic?: IGameEvent,
): readonly IGameEvent[] {
  const turnEvents = events.filter((event) => event.turn === turn);
  if (
    !synthetic ||
    synthetic.turn !== turn ||
    turnEvents.some((c) => c === synthetic || c.id === synthetic.id)
  ) {
    return turnEvents;
  }
  const idx = turnEvents.findIndex((c) => c.sequence >= synthetic.sequence);
  return idx === -1
    ? [...turnEvents, synthetic]
    : [...turnEvents.slice(0, idx), synthetic, ...turnEvents.slice(idx)];
}

function findPendingSlot(
  declarations: readonly MutableDeclaration[],
  attackerId: string,
  targetId: string,
  weaponId: string,
): MutableSlot | undefined {
  let fallback: MutableSlot | undefined;
  for (const decl of declarations) {
    if (decl.attackerId !== attackerId || decl.targetId !== targetId) continue;
    for (const slot of decl.slots) {
      if (slot.status !== 'pending' || slot.weaponId !== weaponId) continue;
      if (slot.hasWeaponData) return slot;
      if (fallback === undefined) fallback = slot;
    }
  }
  return fallback;
}

function rejectWholeAttack(
  declarations: readonly MutableDeclaration[],
  p: IAttackInvalidPayload,
): void {
  const target = declarations.find(
    (d) =>
      d.attackerId === p.attackerId &&
      d.targetId === p.targetId &&
      (d.slots.some((s) => s.status === 'pending') ||
        (d.slots.length === 0 && !d.wholeAttackRejected)),
  );
  if (!target) return;
  target.wholeAttackRejected = true;
  for (const slot of target.slots) {
    if (slot.status === 'pending') slot.status = 'rejected';
  }
}

export function scanTurnAttackLifecycle(
  events: readonly IGameEvent[],
  turn: number,
  syntheticDeclaration?: IGameEvent,
): {
  readonly declarations: readonly IDeclaredAttackLifecycle[];
  readonly amsWeaponIdsByUnit: Readonly<Record<string, readonly string[]>>;
} {
  const ordered = buildOrderedTurnEvents(events, turn, syntheticDeclaration);
  const declarations: MutableDeclaration[] = [];
  const locked = new Set<string>();
  const amsWeaponIdsByUnit: Record<string, string[]> = Object.create(null);

  for (const event of ordered) {
    if (event.type === GameEventType.AttackLocked) {
      const p = event.payload as IAttackLockedPayload;
      locked.add(p.unitId ?? event.actorId);
    } else if (event.type === GameEventType.AttackDeclared) {
      declarations.push(createMutableDeclarationLifecycle(event));
    } else if (event.type === GameEventType.AttackResolved) {
      const p = event.payload as IAttackResolvedPayload;
      const slot = findPendingSlot(
        declarations,
        p.attackerId,
        p.targetId,
        p.weaponId,
      );
      if (slot) {
        slot.status = 'resolved';
        if (typeof p.heat === 'number' && Number.isFinite(p.heat)) {
          slot.resolvedHeat = p.heat;
        }
      }
    } else if (event.type === GameEventType.AMSInterception) {
      const p = event.payload as IAMSInterceptionPayload;
      if (typeof p.defenderId === 'string' && typeof p.amsWeaponId === 'string')
        appendUniqueId(amsWeaponIdsByUnit, p.defenderId, p.amsWeaponId);
    } else if (event.type === GameEventType.AttackInvalid) {
      const p = event.payload as IAttackInvalidPayload;
      // Resolution-time SameHex omits weaponId; declaration-time stamps weaponIds[0].
      if (p.reason === 'SameHex' && p.weaponId === undefined) {
        rejectWholeAttack(declarations, p);
      } else if (isResolutionWeaponRejection(p, locked.has(p.attackerId))) {
        const slot = findPendingSlot(
          declarations,
          p.attackerId,
          p.targetId,
          p.weaponId!,
        );
        if (slot) slot.status = 'rejected';
      }
    }
  }

  return { declarations, amsWeaponIdsByUnit };
}
