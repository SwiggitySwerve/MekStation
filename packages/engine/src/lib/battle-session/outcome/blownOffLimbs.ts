/**
 * What was left of each limb or head a battle blew off whole. MegaMek
 * 48fcb2f64 keeps its armor and structure (Entity.java:13871-13892), so the
 * workshop can put it back on. Its state in the battle has none, as for a limb
 * shot to nothing, so the log is asked.
 *
 * The battle hits every slot of the limb as it comes off, which puts what was
 * mounted there out of use. MegaMek only marks it missing
 * (Entity.java:13871-13892), so an outcome does not name those hits.
 */
import {
  GameEventType,
  type ICriticalHitResolvedPayload,
  type IDamageAppliedPayload,
  type IGameSession,
  type IGmCorrectionAppliedPayload,
  type ILocationDestroyedPayload,
} from '@/types/gameplay/GameSessionInterfaces';
import { takenOffWhole } from '@/utils/gameplay/gameState/improvisedClubs';

interface IPoints {
  readonly armor: number;
  readonly structure: number;
}

export interface IBlownOffLimb extends IPoints {
  /** The events that hit its slots as it came off. */
  readonly slotHits: readonly number[];
}

/** Each unit's limbs that were blown off and are not back, by location. */
export function blownOffLimbs({
  events,
  units,
}: Pick<IGameSession, 'events' | 'units'>): ReadonlyMap<
  string,
  ReadonlyMap<string, IBlownOffLimb>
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
  const off = new Map<string, Map<string, IBlownOffLimb>>();
  /** The slots hit since the unit last took damage. */
  const hits = new Map<
    string,
    { location: string; sequence: number; missing?: boolean }[]
  >();
  /** The location has these points now, so it is on the unit or destroyed. */
  const set = (unitId: string, location: string, points: IPoints): void => {
    held.get(unitId)?.set(location, points);
    off.get(unitId)?.delete(location);
  };
  for (const { type, payload, sequence } of events) {
    if (type === GameEventType.CriticalHitResolved) {
      const { unitId, location, missing } =
        payload as ICriticalHitResolvedPayload;
      hits.set(unitId, [
        ...(hits.get(unitId) ?? []),
        { location, sequence, missing },
      ]);
    } else if (type === GameEventType.DamageApplied) {
      const hit = payload as IDamageAppliedPayload;
      if (!hit.locationDestroyed) hits.delete(hit.unitId);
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
      const limb = takenOffWhole(loss);
      const left = limb && held.get(loss.unitId)?.get(limb);
      if (limb && left && left.structure > 0) {
        const limbs = off.get(loss.unitId) ?? new Map<string, IBlownOffLimb>();
        // An arm that goes with its side torso has none of its slots hit.
        const inLimb = (
          loss.blownOff ? (hits.get(loss.unitId) ?? []) : []
        ).filter(({ location }) => location === limb);
        // The log marks the slots that went with the limb as missing. One from
        // before 25 December 2026 does not, so there every hit counts as one.
        const gone = inLimb.filter(({ missing }) => missing);
        const slotHits = (gone.length > 0 ? gone : inLimb).map(
          ({ sequence: at }) => at,
        );
        off.set(loss.unitId, limbs.set(limb, { ...left, slotHits }));
      }
      for (const gone of [loss.location, limb])
        if (gone) held.get(loss.unitId)?.delete(gone);
    }
  }
  return off;
}
