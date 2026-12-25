/**
 * Seating a reserve pilot between operations, after a settled battle and
 * before the next deployment, across a real restart and refused proposals.
 */
import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';

import { executeSoloCampaignCommand } from '@/lib/campaign/authority/campaignCommandPipeline';
import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { saveSoloProgress } from '@/lib/campaign/authority/soloProgress';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import {
  createSoloPilot,
  defaults,
  restart,
  withSoloDatabase,
} from '@/lib/campaign/battle/__tests__/soloFixture';
import {
  freshAccess,
  operationSettings,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import {
  commitSoloAction,
  loadSoloBattle,
} from '@/lib/campaign/battle/soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '@/lib/campaign/battle/soloOperations';
import { applySoloBattle } from '@/lib/campaign/battle/soloSettlement';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { soloAssignmentSchema } from '@/types/campaign/SoloAssignment';
import { GameSide } from '@/types/gameplay';

import { assignSoloPilot } from '../soloAssignment';
import { recoverSoloCampaign } from '../soloRecovery';

withSoloDatabase();

type Access = ReturnType<typeof freshAccess>;

function enroll(mode: SoloMode, access: Access = freshAccess()) {
  enrollSoloWorkspace(access, twoUnitCompany(), mode);
  const desk = soloOperationDesk(access);
  // Wizard order: p1 (bravo), p2 (alpha), reserve.
  const [bravoPilot, alphaPilot, reserve] = desk.pilots.map((p) => p.pilotId);
  return { access, desk, bravoPilot, alphaPilot, reserve };
}

function assign(access: Access, unitId: string, pilotId: string) {
  const { head } = soloOperationDesk(access);
  assignSoloPilot(access, {
    kind: 'AssignPilot',
    expected: head,
    unitId,
    pilotId,
  });
}

async function fight(access: Access, commandId: string) {
  const desk = soloOperationDesk(access);
  const review = prepareSoloOperation(access, {
    ...operationSettings,
    commandId,
    expected: desk.head,
    offerId: desk.offers[0].id,
    forceId: desk.forces[0].id,
  });
  const battle = await launchSoloOperation(access, review);
  return { review, battle };
}

function concedeAndApply(access: Access, matchId: string, events: number) {
  commitSoloAction(access, matchId, events, {
    kind: 'Concede',
    side: GameSide.Player,
  });
  return applySoloBattle(access, matchId);
}

it('accepts only the closed AssignPilot proposal', () => {
  const head = { kind: 'snapshot', version: 1 } as const;
  const valid = {
    kind: 'AssignPilot',
    expected: head,
    unitId: 'a',
    pilotId: 'b',
  };
  expect(soloAssignmentSchema.parse(valid)).toEqual(valid);
  for (const bad of [
    { ...valid, kind: 'Assign' },
    { ...valid, pilotName: 'Ace' },
    { ...valid, unitId: '../x' },
    { ...valid, expected: undefined },
  ])
    expect(soloAssignmentSchema.safeParse(bad).success).toBe(false);
});

describe.each(['snapshot', 'journal'] as const)('%s campaign', (mode) => {
  it('forgets a chosen force commander whose seat is given away', () => {
    const { access, alphaPilot, reserve } = enroll(mode);
    const chosen = () =>
      readSoloSource(soloDatabase(), access)
        .record.body.forces.filter(([, force]) =>
          force.unitIds.includes('alpha'),
        )
        .map(([, force]) => force.commanderId);
    const db = soloDatabase();
    db.transaction(() => {
      const source = readSoloSource(db, access);
      saveSoloProgress(db, access, source, {
        ...source.record.body,
        forces: source.record.body.forces.map(([id, force]) => [
          id,
          force.unitIds.includes('alpha')
            ? { ...force, commanderId: alphaPilot }
            : force,
        ]),
      });
    }).immediate();
    expect(chosen()).toEqual([alphaPilot]);

    assign(access, 'alpha', reserve);
    expect(chosen()).toEqual([undefined]);
  });

  it('seats a reserve after a settled battle, survives restart and deploys the new pilot next', async () => {
    const { access, alphaPilot, reserve, bravoPilot } = enroll(mode);
    const first = await fight(access, 'op-one');
    const firstReceipt = concedeAndApply(
      access,
      first.battle.session.id,
      first.battle.session.events.length,
    );
    const settled = soloOperationDesk(access);
    const vault = getPilotRepository();
    const careers = [alphaPilot, reserve, bravoPilot].map((id) =>
      vault.getById(id),
    );
    const history = loadSoloBattle(access, first.battle.session.id).session;
    const priorEntry = settled.pilots.find((p) => p.pilotId === alphaPilot)!;
    expect(priorEntry).toMatchObject({
      assignedUnitId: 'alpha',
      campaignMissions: 1,
    });

    assign(access, 'alpha', reserve);
    const seated = soloOperationDesk(access);
    expect(seated.head).not.toEqual(settled.head);
    const unit = (id: string) =>
      seated.units.find((u) => u.unit.unitId === id)!;
    expect(unit('alpha').unit.pilotId).toBe(reserve);
    expect(unit('alpha').status).not.toBe('blocked');
    expect(unit('bravo').unit.pilotId).toBe(bravoPilot);
    const pilot = (id: string) => seated.pilots.find((p) => p.pilotId === id)!;
    const { assignedUnitId: _released, ...unassigned } = priorEntry;
    expect(pilot(alphaPilot)).toEqual(unassigned);
    expect(pilot(reserve)).toEqual({
      ...settled.pilots.find((p) => p.pilotId === reserve),
      assignedUnitId: 'alpha',
    });
    expect(pilot(bravoPilot)).toEqual(
      settled.pilots.find((p) => p.pilotId === bravoPilot),
    );
    expect(seated.pilots).toHaveLength(3);
    expect(seated.missions).toEqual(settled.missions);
    expect(seated.receipts).toEqual(settled.receipts);
    expect(seated.transactions).toEqual(settled.transactions);
    expect(
      [alphaPilot, reserve, bravoPilot].map((id) => vault.getById(id)),
    ).toEqual(careers);

    restart();
    expect(soloOperationDesk(access)).toEqual(seated);
    // A retry after a lost reply is already satisfied and writes nothing.
    assignSoloPilot(access, {
      kind: 'AssignPilot',
      expected: settled.head,
      unitId: 'alpha',
      pilotId: reserve,
    });
    expect(soloOperationDesk(access)).toEqual(seated);
    // Past battles keep their pilots and receipts.
    expect(applySoloBattle(access, first.battle.session.id)).toEqual(
      firstReceipt,
    );
    expect(loadSoloBattle(access, first.battle.session.id).session).toEqual(
      history,
    );

    const second = await fight(access, 'op-two');
    const player = second.battle.session.units.find(
      (u) => u.side === GameSide.Player,
    )!;
    expect(player.pilotRef).toBe(reserve);
    expect(() => assign(access, 'alpha', alphaPilot)).toThrow(/pending/i);
    concedeAndApply(
      access,
      second.battle.session.id,
      second.battle.session.events.length,
    );
    restart();
    const after = soloOperationDesk(access);
    expect(
      after.pilots.map((p) => [
        p.pilotId,
        p.campaignMissions,
        p.assignedUnitId,
      ]),
    ).toEqual([
      [bravoPilot, 0, 'bravo'],
      [alphaPilot, 1, undefined],
      [reserve, 1, 'alpha'],
    ]);
    // The released pilot can return as a reserve once nothing is pending.
    assign(access, 'alpha', alphaPilot);
    expect(
      soloOperationDesk(access).pilots.map((p) => p.assignedUnitId),
    ).toEqual(['bravo', 'alpha', undefined]);
  });

  it('refuses stale, pending, duplicate, foreign and undeployable proposals without a write', async () => {
    const { access, desk, alphaPilot, reserve, bravoPilot } = enroll(mode);
    const other = enroll(mode, freshAccess('other-company'));
    const stranger = createSoloPilot('Stranger', 4);
    const propose = (
      fields: { unitId: string; pilotId: string },
      head = soloOperationDesk(access).head,
    ) =>
      assignSoloPilot(access, {
        kind: 'AssignPilot',
        expected: head,
        ...fields,
      });
    const unchanged = () => expect(soloOperationDesk(access)).toEqual(desk);

    expect(() => propose({ unitId: 'alpha', pilotId: bravoPilot })).toThrow(
      /reserve/i,
    );
    expect(() => propose({ unitId: 'alpha', pilotId: other.reserve })).toThrow(
      /roster/i,
    );
    expect(() => propose({ unitId: 'alpha', pilotId: stranger })).toThrow(
      /roster/i,
    );
    expect(() => propose({ unitId: 'charlie', pilotId: reserve })).toThrow(
      /roster/i,
    );
    expect(() =>
      assignSoloPilot(
        { ...access, credential: other.access.credential },
        {
          kind: 'AssignPilot',
          expected: desk.head,
          unitId: 'alpha',
          pilotId: reserve,
        },
      ),
    ).toThrow();
    expect(() =>
      propose({ unitId: 'alpha', pilotId: reserve, seat: 1 } as never),
    ).toThrow();
    unchanged();
    expect(soloOperationDesk(other.access).pilots).toEqual(other.desk.pilots);

    const db = soloDatabase();
    db.exec(
      mode === 'snapshot'
        ? "CREATE TEMP TRIGGER fail_assign BEFORE INSERT ON campaigns BEGIN SELECT RAISE(ABORT,'assignment interrupted'); END"
        : "CREATE TEMP TRIGGER fail_assign BEFORE INSERT ON event_journal_events BEGIN SELECT RAISE(ABORT,'assignment interrupted'); END",
    );
    expect(() => propose({ unitId: 'alpha', pilotId: reserve })).toThrow(
      /interrupted/,
    );
    db.exec('DROP TRIGGER fail_assign');
    unchanged();

    executeSoloCampaignCommand(access, {
      kind: 'SetHouseRules',
      expected: desk.head,
      commandId: 'rules',
      selection: defaults,
    });
    expect(() =>
      propose({ unitId: 'alpha', pilotId: reserve }, desk.head),
    ).toThrow(/changed/i);
    const ruled = soloOperationDesk(access);
    expect(ruled.pilots).toEqual(desk.pilots);

    const review = prepareSoloOperation(access, {
      ...operationSettings,
      commandId: 'pending',
      expected: ruled.head,
      offerId: ruled.offers[0].id,
      forceId: ruled.forces[0].id,
    });
    const staged = soloOperationDesk(access);
    expect(() => propose({ unitId: 'bravo', pilotId: reserve })).toThrow(
      /pending/i,
    );
    await launchSoloOperation(access, review);
    expect(() => propose({ unitId: 'bravo', pilotId: reserve })).toThrow(
      /pending/i,
    );
    expect(soloOperationDesk(access).pilots).toEqual(staged.pilots);
    expect(soloOperationDesk(access).units.map((u) => u.unit.pilotId)).toEqual([
      alphaPilot,
      bravoPilot,
    ]);
  });

  it('refuses a reserve whose vault career belongs to another campaign or is missing', () => {
    const { access, desk, reserve } = enroll(mode);
    const practice = desk.recovery!.find(
      (q) => q.pilotId === reserve && q.kind === 'practice',
    )!;
    expect(practice.blocked).toBeUndefined();
    const vault = getPilotRepository();
    const record = {
      matchId: 'elsewhere-match',
      campaignId: 'elsewhere',
      contractId: null,
      scenarioId: null,
      appliedOn: '3025-01-01',
      kills: 0,
      damageDealt: 0,
      damageReceived: 0,
      survived: true,
      result: 'draw',
    } as const;
    expect(vault.update(reserve, { battleRecords: [record] }).success).toBe(
      true,
    );
    expect(() => assign(access, 'alpha', reserve)).toThrow(/another campaign/i);
    const otherCareer = soloOperationDesk(access);
    expect(otherCareer.recovery?.some((q) => q.pilotId === reserve)).toBe(
      false,
    );
    expect(() =>
      recoverSoloCampaign(access, {
        kind: 'Recover',
        expected: desk.head,
        quoteId: practice.id,
      }),
    ).toThrow();
    expect(soloOperationDesk(access)).toEqual(otherCareer);
    expect(vault.getById(reserve)?.battleRecords).toEqual([record]);
    expect(vault.update(reserve, { battleRecords: [] }).success).toBe(true);
    expect(vault.delete(reserve).success).toBe(true);
    expect(() => assign(access, 'alpha', reserve)).toThrow(/missing/i);
    expect(soloOperationDesk(access).pilots).toEqual(desk.pilots);
    expect(soloOperationDesk(access).head).toEqual(desk.head);
  });

  it('refuses a reserve whose campaign status cannot deploy', () => {
    const { access, reserve } = enroll(mode);
    const db = soloDatabase();
    // The owner's own progress write, as a settlement recording a loss would.
    db.transaction(() => {
      const source = readSoloSource(db, access);
      const { body } = source.record;
      const roster = body.rosterProjection!;
      saveSoloProgress(db, access, source, {
        ...body,
        rosterProjection: {
          ...roster,
          pilots: roster.pilots.map((p) =>
            p.pilotId === reserve
              ? { ...p, status: CampaignPilotStatus.KIA }
              : p,
          ),
        },
      });
    }).immediate();
    restart();
    const before = soloOperationDesk(access);
    expect(() => assign(access, 'alpha', reserve)).toThrow(/cannot deploy/i);
    expect(soloOperationDesk(access)).toEqual(before);
    expect(readSoloSource(soloDatabase(), access).head).toEqual(before.head);
  });

  it('refuses a person of another trade, and leaves one already seated alone', async () => {
    const { access, alphaPilot, reserve } = enroll(mode);
    expect(soloOperationDesk(access).units.map((u) => u.crewRole)).toEqual([
      CampaignPersonnelRole.PILOT,
      CampaignPersonnelRole.PILOT,
    ]);
    const db = soloDatabase();
    db.transaction(() => {
      const source = readSoloSource(db, access);
      const { body } = source.record;
      const roster = body.rosterProjection!;
      saveSoloProgress(db, access, source, {
        ...body,
        rosterProjection: {
          ...roster,
          // An older save: a driver sits in the 'Mech already.
          pilots: roster.pilots.map((p) =>
            p.pilotId === reserve || p.pilotId === alphaPilot
              ? { ...p, primaryRole: CampaignPersonnelRole.VEHICLE_DRIVER }
              : p,
          ),
        },
      });
    }).immediate();
    restart();
    const before = soloOperationDesk(access);
    expect(() => assign(access, 'alpha', reserve)).toThrow(
      /'s trade is Vehicle Driver\. Atlas AS7-D needs the trade Pilot\.$/,
    );
    expect(soloOperationDesk(access)).toEqual(before);
    expect(before.units.find((u) => u.unit.unitId === 'alpha')).toMatchObject({
      unit: { pilotId: alphaPilot },
    });
    expect(
      (await fight(access, 'old-crew')).battle.session.units[0],
    ).toMatchObject({ pilotRef: alphaPilot });
  });

  it('lets the tank crew of an older save leave its seat and come back', () => {
    const access = freshAccess();
    const input = twoUnitCompany();
    enrollSoloWorkspace(
      access,
      {
        ...input,
        selectedUnits: [
          {
            id: 'alpha',
            unitRef: 'vehicles:scorpion-light-tank',
            name: 'Scorpion Light Tank',
            tonnage: 25,
          },
          input.selectedUnits[1],
        ],
      },
      mode,
    );
    const [, crew, relief] = soloOperationDesk(access).pilots.map(
      (p) => p.pilotId,
    );
    const db = soloDatabase();
    db.transaction(() => {
      const source = readSoloSource(db, access);
      const { body } = source.record;
      const roster = body.rosterProjection!;
      saveSoloProgress(db, access, source, {
        ...body,
        // The older shape: no trade with the limits, and everyone a "Pilot".
        unitMaxStates: Object.fromEntries(
          Object.entries(body.unitMaxStates!).map(([id, limits]) => {
            const { crewRole: _trade, ...older } = limits;
            return [id, older];
          }),
        ),
        rosterProjection: {
          ...roster,
          pilots: roster.pilots.map((p) => ({
            ...p,
            primaryRole:
              p.pilotId === relief
                ? CampaignPersonnelRole.VEHICLE_DRIVER
                : CampaignPersonnelRole.PILOT,
          })),
        },
      });
    }).immediate();
    restart();
    const roles = () =>
      soloOperationDesk(access).pilots.map((p) => p.primaryRole);
    const updated = ['Pilot', 'Vehicle Driver', 'Vehicle Driver'];
    expect(roles()).toEqual(updated);
    assign(access, 'alpha', relief);
    restart();
    expect(roles()).toEqual(updated);
    assign(access, 'alpha', crew);
    expect(
      soloOperationDesk(access).units.find((u) => u.unit.unitId === 'alpha'),
    ).toMatchObject({ unit: { pilotId: crew } });
  });

  it("takes a gunner into a small craft of an older save, but no 'Mech pilot", () => {
    const access = freshAccess();
    const input = twoUnitCompany();
    enrollSoloWorkspace(
      access,
      {
        ...input,
        selectedUnits: [
          {
            id: 'alpha',
            unitRef: 'aerospace:aquarius-escort',
            name: 'Aquarius Escort',
            tonnage: 200,
          },
          input.selectedUnits[1],
        ],
      },
      mode,
    );
    const [, flier, gunner] = soloOperationDesk(access).pilots.map(
      (p) => p.pilotId,
    );
    const rolesAs = (role: CampaignPersonnelRole) => {
      const db = soloDatabase();
      db.transaction(() => {
        const source = readSoloSource(db, access);
        const { body } = source.record;
        const roster = body.rosterProjection!;
        saveSoloProgress(db, access, source, {
          ...body,
          // The older shape: seats not kept with the limits.
          unitMaxStates: Object.fromEntries(
            Object.entries(body.unitMaxStates!).map(([id, limits]) => {
              const { vesselCrew: _seats, ...older } = limits;
              return [id, older];
            }),
          ),
          rosterProjection: {
            ...roster,
            pilots: roster.pilots.map((p) =>
              p.pilotId === gunner ? { ...p, primaryRole: role } : p,
            ),
          },
        });
      }).immediate();
    };
    const alpha = () =>
      soloOperationDesk(access).units.find((u) => u.unit.unitId === 'alpha');
    rolesAs(CampaignPersonnelRole.PILOT);
    restart();
    expect(alpha()).toMatchObject({
      vesselCrew: { pilots: 3, gunners: 2, crew: 0 },
    });
    expect(() => assign(access, 'alpha', gunner)).toThrow(
      /needs the trade Vessel Pilot or Vessel Gunner/,
    );
    rolesAs(CampaignPersonnelRole.VESSEL_GUNNER);
    assign(access, 'alpha', gunner);
    restart();
    expect(alpha()).toMatchObject({
      unit: { pilotId: flier, crewIds: [gunner] },
    });
  });

  it('lets the surviving pilot of a destroyed unit take over another one, and no other seated pilot', async () => {
    const { access, alphaPilot, bravoPilot, reserve } = enroll(mode);
    // Both keep the other's machine while it still runs.
    expect(() => assign(access, 'alpha', bravoPilot)).toThrow(/reserve/i);
    const db = soloDatabase();
    // The owner's own progress write, as a settlement recording the loss would.
    db.transaction(() => {
      const source = readSoloSource(db, access);
      const { body } = source.record;
      const roster = body.rosterProjection!;
      saveSoloProgress(db, access, source, {
        ...body,
        unitCombatStates: {
          ...body.unitCombatStates,
          bravo: { ...body.unitCombatStates.bravo, combatReady: false },
        },
        rosterProjection: {
          ...roster,
          units: roster.units.map((unit) =>
            unit.unitId === 'bravo'
              ? { ...unit, readiness: 'Destroyed' as const }
              : unit,
          ),
        },
      });
    }).immediate();
    restart();
    const lost = soloOperationDesk(access);
    expect(lost.units.map((row) => [row.unit.unitId, row.readiness])).toEqual([
      ['alpha', 'Ready'],
      ['bravo', 'Destroyed'],
    ]);

    // Nobody is seated in a wreck, and a pilot whose unit runs stays there.
    expect(() => assign(access, 'bravo', reserve)).toThrow(/destroyed/i);
    expect(() => assign(access, 'bravo', alphaPilot)).toThrow(/destroyed/i);
    expect(soloOperationDesk(access)).toEqual(lost);

    assign(access, 'alpha', bravoPilot);
    restart();
    const moved = soloOperationDesk(access);
    expect(
      moved.units.map((row) => [row.unit.unitId, row.unit.pilotId]),
    ).toEqual([
      ['alpha', bravoPilot],
      ['bravo', undefined],
    ]);
    expect(moved.pilots.map((p) => [p.pilotId, p.assignedUnitId])).toEqual([
      [bravoPilot, 'alpha'],
      [alphaPilot, undefined],
      [reserve, undefined],
    ]);
    const { battle } = await fight(access, 'op-after-loss');
    expect(
      battle.session.units.find((u) => u.side === GameSide.Player)!.pilotRef,
    ).toBe(bravoPilot);
  });
});
