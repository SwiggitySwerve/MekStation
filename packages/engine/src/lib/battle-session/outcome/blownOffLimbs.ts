/**
 * What was left of each limb a battle blew off whole. MegaMek 48fcb2f64 keeps
 * the armor and structure of such a limb (Entity.java:13871-13892), so the
 * workshop can put it back on. Its state in the battle has none, as for a limb
 * shot to nothing, so the log is asked.
 */
import {
  GameEventType,
  type IDamageAppliedPayload,
  type IGameSession,
  type IGmCorrectionAppliedPayload,
  type ILocationDestroyedPayload,
} from '@/types/gameplay/GameSessionInterfaces';
import { leavesLimb } from '@/utils/gameplay/gameState/improvisedClubs';

interface IPoints {
  readonly armor: number;
  readonly structure: number;
}

/** Each unit's limbs that were blown off and are not back, by location. */
export function blownOffLimbs({
  events,
  units,
}: Pick<IGameSession, 'events' | 'units'>): ReadonlyMap<
  string,
  ReadonlyMap<string, IPoints>
> {
  const held = new Map(
    units.map((unit) => {
      const armor = unit.campaignCondition?.armor ?? unit.armorByLocation ?? {};
      const structure =
        unit.campaignCondition?.structure ?? unit.structureByLocation ?? {};
      return [
        unit.id,
        new Map<string, IPoints>(
          Object.entries(structure).map(([location, points]) => [
            location,
            { armor: armor[location] ?? 0, structure: points },
          ]),
        ),
      ];
    }),
  );
  const off = new Map<string, Map<string, IPoints>>();
  /** The location has these points now, so it is on the unit or destroyed. */
  const set = (unitId: string, location: string, points: IPoints): void => {
    held.get(unitId)?.set(location, points);
    off.get(unitId)?.delete(location);
  };
  for (const { type, payload } of events) {
    if (type === GameEventType.DamageApplied) {
      const hit = payload as IDamageAppliedPayload;
      // The loss itself follows as an event that says how the location went.
      if (!hit.locationDestroyed)
        set(hit.unitId, hit.location, {
          armor: hit.armorRemaining,
          structure: hit.structureRemaining,
        });
    } else if (type === GameEventType.GmCorrectionApplied) {
      const correction = payload as IGmCorrectionAppliedPayload;
      const changes =
        correction.family === 'damage'
          ? [correction]
          : correction.family === 'attack'
            ? (correction.changes ?? [])
            : [];
      if ('unitId' in correction)
        for (const { location, ...points } of changes)
          set(correction.unitId, location, points);
    } else if (type === GameEventType.LocationDestroyed) {
      const loss = payload as ILocationDestroyedPayload;
      const limb = leavesLimb(loss) && (loss.cascadedTo ?? loss.location);
      const left = limb && held.get(loss.unitId)?.get(limb);
      if (limb && left && left.structure > 0) {
        const limbs = off.get(loss.unitId) ?? new Map<string, IPoints>();
        off.set(loss.unitId, limbs.set(limb, left));
      }
      for (const gone of [loss.location, limb])
        if (gone) held.get(loss.unitId)?.delete(gone);
    }
  }
  return off;
}
