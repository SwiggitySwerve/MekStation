import { GameEventType, type IGameEvent } from '@/types/gameplay';

export interface IKeyMoment {
  readonly id: string;
  /** Place of the event in the recording. */
  readonly index: number;
  readonly sequence: number;
  readonly type: GameEventType;
  readonly color: string;
  readonly label: string;
}

const CRITICAL_HIT = { color: 'text-orange-500', label: 'Critical Hit' };

/**
 * Mark colour and name of each key-moment event type. The legacy and
 * resolved critical-hit events share one mark.
 */
const MARKS: Partial<
  Record<GameEventType, { readonly color: string; readonly label: string }>
> = {
  [GameEventType.UnitDestroyed]: {
    color: 'text-red-500',
    label: 'Unit Destroyed',
  },
  [GameEventType.CriticalHit]: CRITICAL_HIT,
  [GameEventType.CriticalHitResolved]: CRITICAL_HIT,
  [GameEventType.AmmoExplosion]: {
    color: 'text-purple-500',
    label: 'Ammo Explosion',
  },
  [GameEventType.PilotHit]: { color: 'text-yellow-500', label: 'Pilot Hit' },
  [GameEventType.UnitFell]: {
    color: 'text-tactical-text-muted',
    label: 'Unit Fell',
  },
};

/** Kills, critical hits, ammunition explosions, pilot hits and falls, in order. */
export function keyMoments(
  events: readonly IGameEvent[],
): readonly IKeyMoment[] {
  return events.flatMap((event, index) => {
    const mark = MARKS[event.type];
    if (!mark) return [];
    return {
      id: event.id,
      index,
      sequence: event.sequence,
      type: event.type,
      color: mark.color,
      label: `${mark.label} — Turn ${event.turn}`,
    };
  });
}
