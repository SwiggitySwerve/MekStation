/**
 * A Tripod or QuadVee without an explicit roster extracts its native blank
 * roster, from one default (MM 48fcb2f64 TripodMek.java:115-117 and
 * QuadVee.java:164-166; MML 62bf193 PrintMek.java:343-348 picks the single,
 * dual or triple Warrior Data panel by slot count, named or not).
 */

import { RecordSheetService } from '@/services/printing/RecordSheetService';
import { RecordSheetDataSchema } from '@/types/printing';

import { bareMechConfig } from './bareMechConfig.test-helpers';

const unit = bareMechConfig({ tonnage: 60 });
const service = new RecordSheetService();
const roles = (configuration: string, tonnage: number) => {
  const data = service.extractData({ ...unit, configuration, tonnage });
  return data.unitType === 'mech'
    ? {
        crewType: data.crew?.crewType,
        roles: data.crew?.slots.map((slot) => slot.role),
        assigned: data.crew?.slots.some((slot) => slot.pilot),
      }
    : undefined;
};

describe('seat-less Tripod native roster (TripodMek.java:115-117, Mek.java:7167)', () => {
  // isSuperHeavy() is weight > 100, so exactly 100 tons is an ordinary tripod.
  it.each([
    [20, 'TRIPOD', ['Pilot', 'Gunner']],
    [100, 'TRIPOD', ['Pilot', 'Gunner']],
    [101, 'SUPERHEAVY_TRIPOD', ['Pilot', 'Gunner', 'Tech Officer']],
    [105, 'SUPERHEAVY_TRIPOD', ['Pilot', 'Gunner', 'Tech Officer']],
    [125, 'SUPERHEAVY_TRIPOD', ['Pilot', 'Gunner', 'Tech Officer']],
  ])(
    '%s tons gets %s with every seat unassigned',
    (tonnage, crewType, seats) => {
      expect(roles('Tripod', tonnage)).toEqual({
        crewType,
        roles: seats,
        assigned: false,
      });
    },
  );

  it('is a valid payload and keeps the tripod mech type', () => {
    const data = service.extractData(unit);
    expect(RecordSheetDataSchema.safeParse(data).success).toBe(true);
    expect(data).toMatchObject({ mechType: 'tripod' });
  });
});

describe('one native default for Tripod and QuadVee', () => {
  it('gives a command console its two seats, except on a LAM', () => {
    const crew = (configuration: string) =>
      service.extractData({
        ...unit,
        configuration,
        cockpitType: 'Command Console',
      });
    expect(crew('Biped')).toMatchObject({
      crew: {
        crewType: 'COMMAND_CONSOLE',
        slots: [{ role: 'Pilot' }, { role: 'Commander' }],
      },
    });
    expect(crew('LAM')).not.toHaveProperty('crew');
  });

  it.each(['Biped', 'Quad', 'LAM'])(
    'infers no roster for %s',
    (configuration) => {
      expect(
        service.extractData({ ...unit, configuration }),
      ).not.toHaveProperty('crew');
    },
  );
});
