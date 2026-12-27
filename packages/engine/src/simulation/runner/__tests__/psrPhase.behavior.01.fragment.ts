import {
  GameEventType,
  type IGameEvent,
  type IPSRResolvedPayload,
  PSRTrigger,
} from '@/types/gameplay';
import {
  createKickedPSR,
  createDamagePSR,
  createRubblePSR,
} from '@/utils/gameplay/pilotingSkillRolls';
import { UNIT_QUIRK_IDS } from '@/utils/gameplay/quirkModifiers';

import { runPSRPhase } from '../phases/postCombat';
import {
  fixedRandom,
  makeUnit,
  makeState,
} from './psrPhase.behavior.test-helpers';

describe('runPSRPhase behavior', () => {
  it('emits PSRResolved with reasonCode and clears passed pending PSRs', () => {
    const unit = makeUnit({
      pendingPSRs: [createDamagePSR('player-1')],
    });
    const state = makeState(unit);
    const events: IGameEvent[] = [];

    const next = runPSRPhase({
      state,
      events,
      gameId: state.gameId,
      random: fixedRandom(0.99),
    });

    const resolved = events.find((e) => e.type === GameEventType.PSRResolved);
    expect(resolved?.payload).toMatchObject({
      unitId: 'player-1',
      passed: true,
      reasonCode: PSRTrigger.PhaseDamage20Plus,
    });
    expect(next.units['player-1'].pendingPSRs).toEqual([]);
    expect(next.units['player-1'].prone).toBe(false);
    expect(events.some((event) => event.type === GameEventType.UnitFell)).toBe(
      false,
    );
  });

  it.each<{
    name: string;
    unit: Parameters<typeof makeUnit>[0];
    expected: Partial<IPSRResolvedPayload>[];
  }>([
    {
      name: 'uses the unit piloting skill when calculating pending PSR target numbers',
      unit: { piloting: 3, pendingPSRs: [createDamagePSR('player-1')] },
      expected: [{ targetNumber: 4, reasonCode: PSRTrigger.PhaseDamage20Plus }],
    },
    {
      name: 'does not apply Stable to non-kick/push runner PSR target numbers',
      unit: {
        unitQuirks: [UNIT_QUIRK_IDS.STABLE],
        pendingPSRs: [createDamagePSR('player-1')],
      },
      expected: [
        {
          targetNumber: 6,
          modifiers: 1,
          reasonCode: PSRTrigger.PhaseDamage20Plus,
        },
      ],
    },
    {
      name: 'applies source-backed Stable relief to runner kick PSR target numbers',
      unit: {
        unitQuirks: [UNIT_QUIRK_IDS.STABLE],
        pendingPSRs: [createKickedPSR('player-1')],
      },
      expected: [
        { targetNumber: 4, modifiers: -1, reasonCode: PSRTrigger.Kicked },
      ],
    },
    {
      name: 'applies Easy Pilot to source-backed terrain and phase-damage PSRs when piloting is worse than 3',
      unit: {
        unitQuirks: [UNIT_QUIRK_IDS.EASY_TO_PILOT],
        pendingPSRs: [createRubblePSR('player-1'), createDamagePSR('player-1')],
      },
      expected: [
        {
          targetNumber: 4,
          modifiers: -1,
          reasonCode: PSRTrigger.EnteringRubble,
        },
        {
          targetNumber: 5,
          modifiers: 0,
          reasonCode: PSRTrigger.PhaseDamage20Plus,
        },
      ],
    },
    {
      name: 'does not apply Easy Pilot when base piloting is 3 or better',
      unit: {
        piloting: 3,
        unitQuirks: [UNIT_QUIRK_IDS.EASY_TO_PILOT],
        pendingPSRs: [createRubblePSR('player-1'), createDamagePSR('player-1')],
      },
      expected: [
        {
          targetNumber: 3,
          modifiers: 0,
          reasonCode: PSRTrigger.EnteringRubble,
        },
        {
          targetNumber: 4,
          modifiers: 1,
          reasonCode: PSRTrigger.PhaseDamage20Plus,
        },
      ],
    },
    {
      name: 'applies the Cramped Cockpit PSR penalty in runner resolution',
      unit: {
        unitQuirks: [UNIT_QUIRK_IDS.CRAMPED_COCKPIT],
        pendingPSRs: [createDamagePSR('player-1')],
      },
      expected: [
        {
          targetNumber: 7,
          modifiers: 2,
          reasonCode: PSRTrigger.PhaseDamage20Plus,
        },
      ],
    },
    {
      name: 'suppresses Cramped Cockpit PSR penalties for Small Pilot in runner resolution',
      unit: {
        abilities: ['small_pilot'],
        unitQuirks: [UNIT_QUIRK_IDS.CRAMPED_COCKPIT],
        pendingPSRs: [createDamagePSR('player-1')],
      },
      expected: [
        {
          targetNumber: 6,
          modifiers: 1,
          reasonCode: PSRTrigger.PhaseDamage20Plus,
        },
      ],
    },
  ])('$name', ({ unit, expected }) => {
    const state = makeState(makeUnit(unit));
    const events: IGameEvent[] = [];

    runPSRPhase({
      state,
      events,
      gameId: state.gameId,
      random: fixedRandom(0.99),
    });

    const resolved = events
      .filter((e) => e.type === GameEventType.PSRResolved)
      .map((e) => e.payload as IPSRResolvedPayload);
    expect(resolved).toMatchObject(
      expected.map((payload) => ({
        unitId: 'player-1',
        passed: true,
        ...payload,
      })),
    );
  });
});
