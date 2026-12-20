/**
 * One real wound, workshop order and course through the next settlement.
 * Only the campaign start date and market seed are fixed. No injected
 * wounds, repair tickets, pilot XP, supplies or purchases.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/personnel-progression/spec.md
 */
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
import {
  freshAccess,
  operationSettings,
  enrollSeededCompany,
} from './soloOperationsFixture';

it('treats real battle wounds and trains the same pilot before the next paid mission in both stores', async () => {
  await expectSameCustomPlay(async (mode) => {
    const designId = saveBulwark();
    const access = freshAccess();
    enrollSeededCompany(access, mode, customCompany(designId), {
      currentDate: '2026-01-01T00:00:00.000Z',
      rngSeed: 1,
    });
    const read = () => soloOperationDesk(access);
    const deploy = (commandId: string, opponentRef: string) => {
      const current = read();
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
    };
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
      expect(after.balance).toBe(before.balance - quote!.cost);
      expect(after.currentDate).toBe(quote!.endsOn);
      expect(after.transactions).toHaveLength(before.transactions.length + 1);
      return quote!;
    };
    const first = await deploy('field-care', 'atlas-as7-d');
    const matchId = first.session.id;
    const final = simulateSoloBattle(
      access,
      matchId,
      first.session.events.length,
    );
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
      days: 7,
      cost: 7000,
    });
    expect(pilot().xp).toBe(8);
    order('train', (q) => q.training?.skill === 'Piloting');
    expect(pilot()).toMatchObject({ xp: 0, campaignXpEarned: 8 });
    const second = await deploy('after-field-care', 'locust-lct-1v');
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
    expect(pilot().campaignXpEarned - pilot().xp).toBe(8);
    const settled = read();
    expect(loadSoloBattle(access, matchId)).toEqual(final);
    expect(applySoloBattle(access, matchId)).toEqual(receipt);
    expect(read()).toEqual(settled);
    return { battle: final, designId };
  });
}, 60000);
