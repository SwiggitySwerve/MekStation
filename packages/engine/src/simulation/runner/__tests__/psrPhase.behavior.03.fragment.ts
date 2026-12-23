import {
  GameEventType,
  type IPilotHitPayload,
  type IGameEvent,
  PSRTrigger,
} from '@/types/gameplay';
import { createDamagePSR } from '@/utils/gameplay/pilotingSkillRolls';

import { runPSRPhase } from '../phases/postCombat';
import {
  fixedRandom,
  makeUnit,
  makeState,
} from './psrPhase.behavior.test-helpers';

describe('runPSRPhase behavior', () => {
  it('turns a failed pending PSR into a fall, pilot wound, and pilot-death destruction', () => {
    const unit = makeUnit({
      pilotWounds: 5,
      pendingPSRs: [createDamagePSR('player-1')],
    });
    const state = makeState(unit);
    const events: IGameEvent[] = [];

    const next = runPSRPhase({
      state,
      events,
      gameId: state.gameId,
      random: fixedRandom(0),
    });

    const resolved = events.find((e) => e.type === GameEventType.PSRResolved);
    const fell = events.find((e) => e.type === GameEventType.UnitFell);
    const pilotHit = events.find((e) => e.type === GameEventType.PilotHit);
    const destroyed = events.find(
      (e) => e.type === GameEventType.UnitDestroyed,
    );

    expect(resolved?.payload).toMatchObject({
      unitId: 'player-1',
      passed: false,
      reasonCode: PSRTrigger.PhaseDamage20Plus,
    });
    expect(fell?.payload).toMatchObject({
      unitId: 'player-1',
      pilotDamage: 1,
      reasonCode: PSRTrigger.PhaseDamage20Plus,
    });
    expect(pilotHit?.payload as IPilotHitPayload).toMatchObject({
      unitId: 'player-1',
      wounds: 1,
      totalWounds: 6,
      source: 'fall',
      // The sixth wound kills outright, so there is no consciousness roll.
      consciousnessCheckRequired: false,
      consciousnessCheckPassed: false,
    });
    expect(destroyed?.payload).toMatchObject({
      unitId: 'player-1',
      cause: 'pilot_death',
    });
    expect(next.units['player-1']).toMatchObject({
      prone: true,
      pilotWounds: 6,
      pilotConscious: false,
      destroyed: true,
      pendingPSRs: [],
    });
  });
});
