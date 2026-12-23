import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IGameSession,
} from '@/types/gameplay';

/**
 * @spec openspec/specs/encounter-system/spec.md
 * @spec openspec/specs/game-engine-orchestration/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { executeSoloCampaignCommand } from '@/lib/campaign/authority/campaignCommandPipeline';
import { readSoloRules } from '@/lib/campaign/authority/soloCampaign';
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { EncounterStatus, VictoryConditionType } from '@/types/encounter';
import { GameEventType, GameSide, GameStatus } from '@/types/gameplay';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import {
  chooseCampaignAction,
  playCampaignBattle,
} from '../campaignAutomation';
import { campaignOutcome, resolveCampaignAction } from '../campaignBattle';
import {
  previewSoloEncounter,
  launchSoloEncounter,
  loadSoloBattle,
  commitSoloAction,
  stepSoloOpponent,
  simulateSoloBattle,
} from '../soloEncounter';
import {
  setupSolo,
  defaults,
  flags,
  restart,
  withSoloDatabase,
} from './soloFixture';

withSoloDatabase();
const db = () => getSQLiteService().getDatabase();
const copy = <T>(input: T): T => JSON.parse(JSON.stringify(input));

function campaign(id: string) {
  const stored = readCampaign(id);
  if (stored.kind !== 'ok') throw new Error('unreadable fixture');
  return stored.record;
}

function shotOnTurn(session: IGameSession, attackerId: string, turn: number) {
  const fromPlayer = (type: GameEventType) =>
    session.events.find(
      (event) =>
        event.turn === turn &&
        event.type === type &&
        (event.payload as IAttackDeclaredPayload).attackerId === attackerId,
    );
  const declared = fromPlayer(GameEventType.AttackDeclared)
    ?.payload as IAttackDeclaredPayload;
  const resolved = fromPlayer(GameEventType.AttackResolved)
    ?.payload as IAttackResolvedPayload;
  expect(declared.attackerId).toBe(attackerId);
  expect(resolved.attackerId).toBe(attackerId);
  return { declared, resolved };
}

describe.each(['snapshot', 'journal'] as const)(
  '%s campaign against the AI',
  (mode) => {
    function arrange() {
      const setup = setupSolo(mode);
      const { access, selection } = setup;
      const preview = previewSoloEncounter(access, selection);
      const reset = () =>
        executeSoloCampaignCommand(access, {
          kind: 'SetHouseRules',
          expected: readSoloRules(access).head,
          commandId: 'back-to-defaults',
          selection: defaults,
        });
      return {
        ...setup,
        reset,
        preview,
        request: { ...preview.request, launchId: 'mission-attempt-1' },
      };
    }

    it('binds the actual match, pilot, unit condition, source rules, flags and seed, survives restart and completes from the same log', async () => {
      const {
        access,
        selection,
        preview,
        request,
        reset,
        pilotId,
        unitId,
        unitRef,
        newEncounter,
      } = arrange();
      const { campaignId } = access;
      const { encounterId, scenarioId, missionId, forceId } = selection;
      const wrong = { ...access, credential: '0'.repeat(64) };
      expect(preview.rules.changes).toMatchObject([
        { key: 'rangedPenaltyPerWound', defaultValue: 1, value: 0 },
      ]);
      expect(preview.optionalRules).toEqual(flags);
      const opened = await launchSoloEncounter(access, copy(request));
      const { session } = opened;
      const id = session.id;
      const player = session.units.find(
        (unit) => unit.side === GameSide.Player,
      )!;
      expect(session.currentState.units[player.id]).toMatchObject({
        armor: { head: 5 },
        pilotWounds: 2,
      });
      expect(player).toMatchObject({ unitRef, pilotRef: pilotId, gunnery: 2 });
      const config = {
        campaignId,
        contractId: missionId,
        scenarioId,
        encounterId,
        optionalRules: flags,
        seed: expect.any(Number),
        houseRules: {
          baseId: 'mekstation',
          baseVersion: 1,
          sourceRevision: 1,
          values: { rangedPenaltyPerWound: 0, hullDownCover: 'replace' },
        },
      };
      expect(session.events[0]).toMatchObject({
        type: GameEventType.GameCreated,
        payload: {
          replayFidelityVersion: 4,
          turnSequence: 'alternating',
          config,
        },
      });
      expect(session.config).toMatchObject(config);
      expect(getEncounterService().getEncounter(encounterId)).toMatchObject({
        status: EncounterStatus.Launched,
        gameSessionId: id,
      });
      expect(JSON.stringify(opened)).not.toContain(access.credential);
      expect(() => loadSoloBattle(wrong, id)).toThrow(/owner/);
      expect(() =>
        commitSoloAction(access, id, session.events.length, {
          kind: 'Concede',
          side: 'opponent',
        }),
      ).toThrow(/opponent|player/i);
      expect(() =>
        commitSoloAction(access, id, session.events.length, {
          kind: 'AdvancePhase',
          houseRules: defaults,
        }),
      ).toThrow();
      expect(loadSoloBattle(access, id)).toEqual(opened);

      let live = opened;
      while (
        live.session.currentState.turn < 2 &&
        live.session.currentState.status === GameStatus.Active
      ) {
        const active = campaignActivation(live.session);
        const action = chooseCampaignAction(live);
        const count = live.session.events.length;
        const expected = resolveCampaignAction(live, action);
        if (pendingInitiativeWinner(live.session) === GameSide.Opponent) {
          expect(() => commitSoloAction(access, id, count, action)).toThrow(
            'Only the initiative winner can choose the order',
          );
          live = stepSoloOpponent(access, id, count);
        } else if (
          active &&
          live.session.currentState.units[active].side === GameSide.Opponent
        ) {
          expect(() => commitSoloAction(access, id, count, action)).toThrow(
            /opponent|player/i,
          );
          live = stepSoloOpponent(access, id, count);
        } else {
          expect(() => stepSoloOpponent(access, id, count)).toThrow(
            /opponent/i,
          );
          live = commitSoloAction(access, id, count, action);
        }
        expect(live).toEqual(expected);
        expect(() => commitSoloAction(access, id, count, action)).toThrow(
          /stale/i,
        );
        if (live.commands.length > 30) throw new Error('Turn stalled');
      }
      expect(live.session.currentState.turn).toBe(2);
      const future = playCampaignBattle(live);
      reset();
      restart();
      expect(loadSoloBattle(access, id)).toEqual(live);
      expect(await launchSoloEncounter(access, request)).toEqual(live);
      await expect(launchSoloEncounter(wrong, request)).rejects.toThrow(
        /owner/,
      );
      await expect(
        launchSoloEncounter(access, {
          ...request,
          rulesDigest: '0'.repeat(64),
        }),
      ).rejects.toThrow(/reused/);
      const recordBefore = campaign(campaignId);
      const final = simulateSoloBattle(access, id, live.session.events.length);
      expect(final).toEqual(future);
      expect(campaignOutcome(final)).toMatchObject({
        campaignId,
        encounterId,
        forceId,
        combat: { contractId: missionId, scenarioId, matchId: id },
        roster: [
          {
            unitId: player.id,
            rosterUnitId: unitId,
            unitRef,
            pilotRef: pilotId,
          },
        ],
      });
      expect(getEncounterService().getEncounter(encounterId)).toMatchObject({
        status: EncounterStatus.Completed,
        gameSessionId: id,
      });
      expect(campaign(campaignId)).toEqual(recordBefore);
      expect(loadSoloBattle(access, id)).toEqual(final);
      expect(await launchSoloEncounter(access, request)).toEqual(final);
      const next = previewSoloEncounter(access, newEncounter());
      expect(next.rules.changes).toEqual([]);
      const second = await launchSoloEncounter(access, {
        ...next.request,
        launchId: 'next',
      });
      expect(second.session.config.houseRules).toMatchObject({
        sourceRevision: 2,
        values: { rangedPenaltyPerWound: 1 },
      });
      expect(second.session.id).not.toBe(id);
      const reloaded = loadSoloBattle(access, id);
      expect(reloaded.session.config).toMatchObject(config);
      // The first two player volleys exercise both sides of the wound penalty.
      // The initiative choice is its own command in the alternating sequence,
      // so the seeded movement and first shot differ from six-phase battles.
      const volleys = [
        { turn: 2, roll: 9, target: 7, woundedHit: true },
        { turn: 6, roll: 7, target: 6, woundedHit: false },
      ];
      let replay = second;
      for (const command of final.commands) {
        replay = resolveCampaignAction(replay, command.action);
        if (
          replay.session.events.some(
            (event) =>
              event.turn === volleys[1].turn &&
              event.type === GameEventType.AttackResolved &&
              (event.payload as IAttackResolvedPayload).attackerId ===
                player.id,
          )
        )
          break;
      }
      for (const { turn, roll, target, woundedHit } of volleys) {
        const changed = shotOnTurn(reloaded.session, player.id, turn);
        const inherited = shotOnTurn(replay.session, player.id, turn);
        expect(changed.declared.modifiers).not.toContainEqual(
          expect.objectContaining({ name: 'Pilot Wounds' }),
        );
        expect(inherited.declared.modifiers).toContainEqual(
          expect.objectContaining({ name: 'Pilot Wounds', value: 2 }),
        );
        expect(changed.declared.toHitNumber).toBe(target);
        expect(inherited.declared.toHitNumber).toBe(target + 2);
        expect(changed.resolved).toMatchObject({
          roll,
          toHitNumber: target,
          hit: true,
        });
        expect(inherited.resolved).toMatchObject({
          weaponId: changed.resolved.weaponId,
          roll,
          toHitNumber: target + 2,
          hit: woundedHit,
        });
      }
    }, 60000);

    it('rechecks the selection after asynchronous preparation and never links a stale or patched request', async () => {
      const { access, selection, request, reset } = arrange();
      const service = getEncounterService();
      const { encounterId } = selection;
      for (const patch of [
        { houseRules: defaults },
        { rangedPenaltyPerWound: 1 },
      ]) {
        expect(
          service.updateEncounter(encounterId, patch as never).success,
        ).toBe(false);
        await expect(
          launchSoloEncounter(access, { ...request, ...patch }),
        ).rejects.toThrow();
      }
      expect(
        service.updateEncounter(encounterId, {
          optionalRules: ['hull_down_cover=stack'],
        }).success,
      ).toBe(false);
      const pending = launchSoloEncounter(access, request);
      reset();
      await expect(pending).rejects.toThrow(/rules.*review/i);
      expect(service.getEncounter(encounterId)?.status).toBe(
        EncounterStatus.Ready,
      );
      const refreshed = previewSoloEncounter(access, selection);
      expect(refreshed.request.rulesDigest).not.toEqual(request.rulesDigest);
      const race = { ...refreshed.request, launchId: request.launchId };
      const [one, two] = await Promise.all([
        launchSoloEncounter(access, race),
        launchSoloEncounter(access, race),
      ]);
      expect(one).toEqual(two);
      expect(
        db().prepare('SELECT COUNT(*) AS n FROM solo_battles').get(),
      ).toEqual({ n: 1 });
    });

    it('maintains independent rules, roster, scenario and campaign checks', async () => {
      const { access, selection, request, playerForceId, opponentId } =
        arrange();
      const record = campaign(access.campaignId);
      expect(
        saveCampaign(
          { ...record, body: { ...record.body, name: 'Unrelated rename' } },
          record.version,
        ).kind,
      ).toBe('ok');
      const refreshed = previewSoloEncounter(access, selection);
      expect(refreshed.request.rulesDigest).toBe(request.rulesDigest);
      if (mode === 'snapshot')
        await expect(launchSoloEncounter(access, request)).rejects.toThrow(
          /campaign.*changed/i,
        );
      const service = getEncounterService();
      service.updateEncounter(selection.encounterId, {
        optionalRules: ['terrain:clear'],
      });
      await expect(
        launchSoloEncounter(access, {
          ...refreshed.request,
          launchId: 'flags',
        }),
      ).rejects.toThrow(/scenario/i);
      const force = getForceRepository().getForceById(playerForceId)!;
      getForceRepository().updateAssignment(force.assignments[0].id, {
        pilotId: opponentId,
      });
      expect(() => previewSoloEncounter(access, selection)).toThrow(/pilot/i);
      expect(service.getEncounter(selection.encounterId)?.status).toBe(
        EncounterStatus.Ready,
      );
    });

    it('rolls back a failed link and a failed terminal write, and rejects a forged completion or restart', async () => {
      const { access, selection, request } = arrange();
      const service = getEncounterService();
      const { encounterId } = selection;
      function refuse(status: EncounterStatus) {
        db().exec(
          `CREATE TRIGGER fail_transition BEFORE UPDATE OF status ON encounters WHEN NEW.status='${status}' BEGIN SELECT RAISE(ABORT,'failed transition'); END`,
        );
      }
      refuse(EncounterStatus.Launched);
      await expect(launchSoloEncounter(access, request)).rejects.toThrow(
        /transition|link/i,
      );
      db().exec('DROP TRIGGER fail_transition');
      const battle = await launchSoloEncounter(access, request);
      const { id, events } = battle.session;
      const concede = { kind: 'Concede', side: 'player' };
      const forged = resolveCampaignAction(battle, concede);
      expect(
        service.completeEncounter(encounterId, id, forged.session.events)
          .success,
      ).toBe(false);
      const fake = events.map((event) => ({ ...event, gameId: 'different' }));
      expect(
        service.linkGameSession(encounterId, 'different', fake, {
          restart: true,
        }).success,
      ).toBe(false);
      refuse(EncounterStatus.Completed);
      expect(() =>
        commitSoloAction(access, id, events.length, concede),
      ).toThrow(/transition|complet/i);
      expect(loadSoloBattle(access, id)).toEqual(battle);
      db().exec('DROP TRIGGER fail_transition');
      expect(commitSoloAction(access, id, events.length, concede)).toEqual(
        forged,
      );
      expect(forged.session.currentState.result?.winner).toBe(
        GameSide.Opponent,
      );
      expect(service.getEncounter(encounterId)?.status).toBe(
        EncounterStatus.Completed,
      );
    });
  },
);

it('respects an elimination scenario with no round limit', async () => {
  const { access, selection } = setupSolo('snapshot');
  getEncounterService().updateEncounter(selection.encounterId, {
    victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
  });
  const { request } = previewSoloEncounter(access, selection);
  const battle = await launchSoloEncounter(access, {
    ...request,
    launchId: 'eliminate',
  });
  expect(battle.session.config.turnLimit).toBe(0);
  const end = simulateSoloBattle(
    access,
    battle.session.id,
    battle.session.events.length,
  );
  expect(end.session.currentState.status).toBe(GameStatus.Completed);
  expect(end.session.currentState.result?.winner).toBe(GameSide.Player);
}, 60000);
