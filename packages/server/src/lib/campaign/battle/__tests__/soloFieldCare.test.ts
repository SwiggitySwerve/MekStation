/**
 * One real wound, workshop order and course through the next settlement.
 * Only the campaign start date is fixed, and the seed is the first whose
 * battle wounds the pilot twice. No injected
 * wounds, repair tickets, pilot XP, supplies or purchases.
 */
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';
import type { ISoloRecoveryQuote } from '@/types/campaign/SoloRecovery';

import { recoverSoloCampaign } from '@/lib/campaign/authority/soloRecovery';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

import { campaignOutcome } from '../campaignBattle';
import { simulateSoloBattle, loadSoloBattle } from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import {
  customCompany,
  saveBulwark,
  restartWithLibrary,
  expectSameCustomPlay,
} from './soloCustomFixture';
import { findSoloBattle } from './soloFixture';
import {
  freshAccess,
  operationSettings,
  orderRows,
  enrollSeededCompany,
} from './soloOperationsFixture';

function deploy(
  access: ISoloCampaignAccess,
  commandId: string,
  opponentRef: string,
) {
  const current = soloOperationDesk(access);
  return launchSoloOperation(
    access,
    prepareSoloOperation(access, {
      ...operationSettings,
      opponentRef,
      turnLimit: 4,
      commandId,
      expected: current.head,
      offerId: current.offers[0].id,
      forceId: current.forces[0].id,
    }),
  );
}

it('treats real battle wounds and trains the same pilot before the next paid mission in both stores', async () => {
  await expectSameCustomPlay(async (mode) => {
    const { designId, access, first, final } = await findSoloBattle({
      needs: "two wounds for alpha's pilot in a 'Mech with no location lost",
      firstSeed: 102,
      seeds: 250,
      play: async (rngSeed) => {
        restartWithLibrary();
        const designId = saveBulwark();
        const access = freshAccess();
        enrollSeededCompany(access, mode, customCompany(designId), {
          currentDate: '2026-01-01T00:00:00.000Z',
          rngSeed,
        });
        const first = await deploy(access, 'field-care', 'hunchback-hbk-4g');
        const { id, events } = first.session;
        const final = simulateSoloBattle(access, id, events.length);
        return { designId, access, first, final };
      },
      fits: ({ final }) => {
        const { roster, combat } = campaignOutcome(final);
        const [alpha] = roster;
        return (
          // A kill would earn a second point of experience.
          combat.report.units.every(({ kills }) => kills === 0) &&
          alpha.pilotState.wounds === 2 &&
          !alpha.destroyed &&
          alpha.destroyedLocations.length === 0 &&
          alpha.destroyedComponents.length === 0
        );
      },
    });
    const read = () => soloOperationDesk(access);
    const machine = () => read().units.find((u) => u.unit.unitId === 'alpha')!;
    const pilotId = machine().unit.pilotId!;
    const pilot = () => read().pilots.find((p) => p.pilotId === pilotId)!;
    const order = (
      kind: ISoloRecoveryQuote['kind'],
      match: (q: ISoloRecoveryQuote) => boolean = () => true,
    ) => {
      const before = read();
      const quote = before.recovery!.find(
        (q) =>
          q.kind === kind &&
          !q.blocked &&
          (q.pilotId === pilotId || q.unitId === 'alpha') &&
          match(q),
      );
      expect(quote).toBeDefined();
      const command = {
        kind: 'Recover',
        expected: before.head,
        quoteId: quote!.id,
      };
      recoverSoloCampaign(access, command);
      restartWithLibrary();
      recoverSoloCampaign(access, command);
      const after = read();
      // Upkeep has cents, so the sum is compared to the cent.
      expect(after.balance).toBeCloseTo(
        before.balance - quote!.cost - quote!.upkeep,
        2,
      );
      expect(after.currentDate).toBe(quote!.endsOn);
      expect(orderRows(after.transactions)).toHaveLength(
        orderRows(before.transactions).length + 1,
      );
      return quote!;
    };
    const matchId = first.session.id;
    expect(campaignOutcome(final).roster[0]).toMatchObject({
      pilotRef: pilotId,
      pilotState: { wounds: 2, killed: false },
      destroyed: false,
    });
    const receipt = applySoloBattle(access, matchId);
    restartWithLibrary();
    expect(pilot()).toMatchObject({
      status: CampaignPilotStatus.Wounded,
      wounds: 2,
      xp: 1,
    });
    expect(machine().status).toBe('blocked');
    expect(
      read().recovery?.some((q) => q.pilotId === pilotId && q.kind === 'train'),
    ).toBe(false);
    expect(order('care')).toMatchObject({ days: 2, cost: 2000 });
    expect(pilot()).toMatchObject({
      status: CampaignPilotStatus.Active,
      wounds: 0,
    });
    const service = order('service');
    expect(service.stock.some((row) => row.buy > 0)).toBe(true);
    expect(read().repairs).toHaveLength(0);
    expect(machine().status).toBe('eligible');
    const initial = first.session.units.find((u) => u.pilotRef === pilotId)!;
    expect(order('practice', (q) => q.days > 1)).toMatchObject({
      days: 11,
      cost: 11000,
    });
    expect(pilot().xp).toBe(12);
    order('train', (q) => q.training?.skill === 'Piloting');
    expect(pilot()).toMatchObject({ xp: 0, campaignXpEarned: 12 });
    const second = await deploy(access, 'after-field-care', 'locust-lct-1v');
    const unit = second.session.units.find((u) => u.pilotRef === pilotId)!;
    expect(unit.unitRef).toBe(designId);
    expect(unit.piloting).toBe(initial.piloting - 1);
    expect(unit.gunnery).toBe(initial.gunnery);
    expect(unit.campaignCondition).toEqual(initial.campaignCondition);
    simulateSoloBattle(access, second.session.id, second.session.events.length);
    applySoloBattle(access, second.session.id);
    restartWithLibrary();
    expect(pilot().campaignMissions).toBe(2);
    expect(getPilotRepository().getById(pilotId)?.skills).toMatchObject({
      piloting: unit.piloting,
      gunnery: unit.gunnery,
    });
    expect(pilot().campaignXpEarned - pilot().xp).toBe(12);
    const settled = read();
    expect(loadSoloBattle(access, matchId)).toEqual(final);
    expect(applySoloBattle(access, matchId)).toEqual(receipt);
    expect(read()).toEqual(settled);
    return { battle: final, designId };
  });
}, 120000);
