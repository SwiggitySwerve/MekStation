/**
 * The copy of a friend's campaign: the record as their door gives it to a
 * guest, stored as it came. It is not signed, so it is only ever shown.
 */

import { z } from 'zod';

import type { IAwayCampaign } from '@/lib/multiplayer/awayCampaign';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';

const text = z.string();
const count = z.number().catch(0);

/** The parts of a record that are shown; the rest is stored unread. */
export const campaignRecordSchema = z.looseObject({
  campaignId: text,
  body: z.looseObject({
    name: text,
    factionId: text.catch(''),
    currentDate: text,
    finances: z.looseObject({ balance: count }).catch({ balance: 0 }),
    missions: z
      .array(z.tuple([text, z.looseObject({ name: text, status: text })]))
      .catch([]),
    unitCombatStates: z.record(text, z.looseObject({})).catch({}),
    unitMaxStates: z.record(text, z.looseObject({})).catch({}),
    rosterProjection: z
      .looseObject({
        units: z.array(
          z.looseObject({
            unitId: text,
            unitName: text,
            pilotId: text.optional(),
            readiness: text.catch(''),
          }),
        ),
        pilots: z.array(
          z.looseObject({
            pilotId: text,
            pilotName: text,
            status: text,
            campaignKills: count,
            campaignMissions: count,
            xp: count,
          }),
        ),
      })
      .catch({ units: [], pilots: [] }),
  }),
});

export type ICampaignRecord = z.infer<typeof campaignRecordSchema>;

/** From the damage itself, since the roster's own word for it can lag. */
function conditionOf(
  body: ICampaignRecord['body'],
  unitId: string,
  saved: string,
): string {
  const state: unknown = body.unitCombatStates[unitId];
  const max: unknown = body.unitMaxStates[unitId];
  if (!state) return saved;
  try {
    return deriveRosterReadiness(
      state as IUnitCombatState,
      max as IUnitMaxState | undefined,
    );
  } catch {
    return saved;
  }
}

/** The shown facts of a stored copy; null when it cannot be read. */
export function readCampaignCopy(
  json: string,
  keptAt: string,
): IAwayCampaign | null {
  const parsed = campaignRecordSchema.safeParse(JSON.parse(json));
  if (!parsed.success) return null;
  const { body } = parsed.data;
  const { units, pilots } = body.rosterProjection;
  const names = new Map(pilots.map((one) => [one.pilotId, one.pilotName]));
  return {
    name: body.name,
    factionId: body.factionId,
    currentDate: body.currentDate,
    keptAt,
    balance: body.finances.balance,
    units: units.map((unit) => ({
      id: unit.unitId,
      name: unit.unitName,
      pilot: names.get(unit.pilotId ?? '') ?? null,
      condition: conditionOf(body, unit.unitId, unit.readiness),
    })),
    people: pilots.map((person) => ({
      id: person.pilotId,
      name: person.pilotName,
      status: person.status,
      kills: person.campaignKills,
      missions: person.campaignMissions,
      xp: person.xp,
    })),
    missions: body.missions.map(([id, { name, status }]) => ({
      id,
      name,
      status,
    })),
  };
}
