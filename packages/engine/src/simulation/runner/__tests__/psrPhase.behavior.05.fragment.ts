import {
  GameEventType,
  type IPilotHitPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { createDamagePSR } from '@/utils/gameplay/pilotingSkillRolls';

import { runPSRPhase } from '../phases/postCombat';
import {
  fixedRandom,
  makeUnit,
  makeState,
} from './psrPhase.behavior.test-helpers';

describe('runPSRPhase behavior', () => {
  it('applies consciousness SPAs after PSR fall pilot damage', () => {
    const unit = makeUnit({
      abilities: ['pain-resistance'],
      pendingPSRs: [createDamagePSR('player-1')],
    });
    const state = makeState(unit);
    const events: IGameEvent[] = [];

    const next = runPSRPhase({
      state,
      events,
      gameId: state.gameId,
      random: fixedRandom(0.2),
    });

    const pilotHit = events.find((e) => e.type === GameEventType.PilotHit);
    expect(pilotHit?.payload as IPilotHitPayload).toMatchObject({
      unitId: 'player-1',
      wounds: 1,
      totalWounds: 1,
      source: 'fall',
      consciousnessCheckRequired: true,
      consciousnessCheckPassed: true,
    });
    expect(next.units['player-1']).toMatchObject({
      prone: true,
      pilotWounds: 1,
      pilotConscious: true,
      destroyed: false,
    });
  });
});
