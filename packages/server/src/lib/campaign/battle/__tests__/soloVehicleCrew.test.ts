/**
 * A Solo battle of a unit with named crew aboard: it is fought with the fit
 * crew's skills, and the settlement credits each of them as well.
 */
import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { saveSoloProgress } from '@/lib/campaign/authority/soloProgress';
import { mechCrewOf } from '@/lib/campaign/personnel/knownSeats';
import { crewOf } from '@/lib/campaign/personnel/pilotSeats';
import { toughnessScore } from '@/lib/campaign/personnel/toughness';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { GameSide } from '@/types/gameplay';

import {
  launchSoloEncounter,
  previewSoloEncounter,
  simulateSoloBattle,
} from '../soloEncounter';
import { applySoloBattle } from '../soloSettlement';
import { createSoloPilot, setupSolo, withSoloDatabase } from './soloFixture';

withSoloDatabase();

it('fights with the crew and credits each of them once', async () => {
  // The crew is read off the record, whatever the design: the fixture's
  // 'Mech stands in for a vehicle.
  const { access, selection, pilotId, unitId } = setupSolo('snapshot');
  const mate = createSoloPilot('Mate', 6);
  const db = soloDatabase();
  db.transaction(() => {
    const source = readSoloSource(db, access);
    const { body } = source.record;
    const roster = body.rosterProjection!;
    const [driver] = roster.pilots;
    // The driver has a Toughness score of 1, so the search is for a seed.
    const options = { ...body.options, useToughness: true };
    let rngSeed = 0;
    while (toughnessScore({ ...body, options, rngSeed }, pilotId) !== 1)
      rngSeed += 1;
    saveSoloProgress(db, access, source, {
      ...body,
      options,
      rngSeed,
      rosterProjection: {
        ...roster,
        units: roster.units.map((unit) => ({ ...unit, crewIds: [mate] })),
        pilots: [
          driver!,
          {
            ...driver!,
            pilotId: mate,
            pilotName: 'Mate',
            wounds: 0,
            unitRef: undefined,
          },
        ],
      },
    });
  }).immediate();

  const opened = await launchSoloEncounter(access, {
    ...previewSoloEncounter(access, selection).request,
    launchId: 'crewed',
  });
  // Gunnery 2 and 6 average to 4; the driver alone would shoot at 2.
  expect(
    opened.session.units.find((unit) => unit.side === GameSide.Player),
  ).toMatchObject({
    pilotRef: pilotId,
    gunnery: 4,
    piloting: 4,
    pilotToughness: 1,
  });
  const { id } = opened.session;
  simulateSoloBattle(access, id, opened.session.events.length);
  const receipt = applySoloBattle(access, id);
  expect(receipt.pilotIds).toEqual([pilotId]);
  expect(receipt.crewIds).toEqual([mate]);
  const roster = readSoloSource(db, access).record.body.rosterProjection!;
  const member = roster.pilots.find((p) => p.pilotId === mate)!;
  expect(member.campaignMissions).toBe(1);
  // The match's own id rolls a wreck's casualties, and the enemy may take the
  // living prisoner or win them over: all of those give up the seat.
  const { KIA, MIA, Deserted } = CampaignPilotStatus;
  const gone = [KIA, MIA, Deserted].includes(member.status);
  expect(member.assignedUnitId).toBe(gone ? undefined : unitId);
  // Otherwise aboard: as crew, or as driver if the driver is gone.
  expect(crewOf(roster.units[0]!).includes(mate)).toBe(!gone);
  expect(getPilotRepository().getById(mate)!.battleRecords).toHaveLength(1);
  expect(applySoloBattle(access, id)).toEqual(receipt);
  expect(getPilotRepository().getById(mate)!.battleRecords).toHaveLength(1);
});

const { PILOT, VEHICLE_DRIVER } = CampaignPersonnelRole;

it.each([
  [true, VEHICLE_DRIVER, 6, 7],
  [false, VEHICLE_DRIVER, 2, 4],
  // Saved before the trade was kept: the design, a 'Mech, has it.
  [true, undefined, 6, 7],
  [false, undefined, 2, 4],
])(
  'fights with the skills of the unit’s trade only with the option (%s, saved trade %s)',
  async (useTradeSkills, crewRole, gunnery, piloting) => {
    const { access, selection, unitId } = setupSolo('snapshot');
    const db = soloDatabase();
    db.transaction(() => {
      const source = readSoloSource(db, access);
      const { body } = source.record;
      const roster = body.rosterProjection!;
      saveSoloProgress(db, access, source, {
        ...body,
        options: { ...body.options, useTradeSkills },
        unitMaxStates: {
          [unitId]: {
            unitId,
            // Seats are remembered by the limits, so not those of a later test.
            maxArmorPerLocation: { HEAD: 9 },
            maxStructurePerLocation: {},
            maxAmmoPerBin: {},
            ...(crewRole && { crewRole }),
          },
        },
        rosterProjection: {
          ...roster,
          pilots: roster.pilots.map((pilot) => ({
            ...pilot,
            primaryRole: crewRole ? PILOT : VEHICLE_DRIVER,
            secondaryRole: crewRole ?? PILOT,
            tradeSkills: crewRole
              ? { 'Gunnery/Vehicle': 6, 'Piloting/Ground': 7 }
              : ({ 'Gunnery/Mek': 6, 'Piloting/Mek': 7 } as Record<
                  string,
                  number
                >),
          })),
        },
      });
    }).immediate();

    const opened = await launchSoloEncounter(access, {
      ...previewSoloEncounter(access, selection).request,
      launchId: 'trade',
    });
    expect(
      opened.session.units.find((unit) => unit.side === GameSide.Player),
    ).toMatchObject({ gunnery, piloting });
  },
);

it.each([
  [true, CampaignPersonnelRole.PILOT],
  [true, undefined],
  [false, CampaignPersonnelRole.PILOT],
])(
  "fights a Tripod with its seats' own skills only when somebody is named (%s, saved trade %s)",
  async (named, crewRole) => {
    const { access, selection, unitId } = setupSolo(
      'snapshot',
      undefined,
      'ares-ars-v1-zeus',
    );
    const gunner = createSoloPilot('Mate', 6);
    const db = soloDatabase();
    db.transaction(() => {
      const source = readSoloSource(db, access);
      const { body } = source.record;
      const roster = body.rosterProjection!;
      const [pilot] = roster.pilots;
      saveSoloProgress(db, access, source, {
        ...body,
        unitMaxStates: {
          [unitId]: {
            unitId,
            maxArmorPerLocation: {},
            maxStructurePerLocation: {},
            maxAmmoPerBin: {},
            // Saved before the seats, or even the trade, were kept: the design
            // has them.
            ...(crewRole && { crewRole }),
          },
        },
        rosterProjection: {
          ...roster,
          units: roster.units.map((unit) => ({
            ...unit,
            ...(named && { crewIds: [gunner] }),
          })),
          pilots: [
            pilot!,
            { ...pilot!, pilotId: gunner, wounds: 0, unitRef: undefined },
          ],
        },
      });
    }).immediate();

    const opened = await launchSoloEncounter(access, {
      ...previewSoloEncounter(access, selection).request,
      launchId: 'tripod',
    });
    const unit = opened.session.units.find(
      ({ side }) => side === GameSide.Player,
    );
    const evelyn = { gunnery: 2, piloting: 4 };
    expect(unit).toMatchObject({ crewType: 'SUPERHEAVY_TRIPOD', piloting: 4 });
    expect(unit?.gunnery).toBe(named ? 6 : 2);
    expect(unit?.crewSkills).toEqual(
      named ? [evelyn, { gunnery: 6, piloting: 4 }, evelyn] : undefined,
    );
    const { id } = opened.session;
    simulateSoloBattle(access, id, opened.session.events.length);
    applySoloBattle(access, id);
    // The settlement needs the seats too, and does not write them.
    const { [unitId]: limits } = readSoloSource(db, access).record.body
      .unitMaxStates!;
    expect(limits).not.toHaveProperty('mechCrew');
    expect(mechCrewOf(limits)).toBe('SUPERHEAVY_TRIPOD');
  },
);
