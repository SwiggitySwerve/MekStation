import { render, screen } from '@testing-library/react';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { recordEvent } from '@/engine/__tests__/recordEvent';
import { INITIAL_ATTACK_INTENT_STATE } from '@/lib/battle-session/planning/attackIntent';
import { GamePhase } from '@/types/gameplay';
import { createHeatGeneratedEvent } from '@/utils/gameplay/gameEvents';
import { heatToCome } from '@/utils/gameplay/heatToCome';

import { recordSheetHeatDissipation } from '../../recordSheetLiveFacts';
import { buildLedgerModel } from '../AttackIntentComposer.model';
import { ShotTotal } from '../ShotTotal';

/** 13 double heat sinks and one coolant pod. */
const PENETRATOR = 'battlemechs/6-dark-age/experimental/Penetrator PTR-8D';

/** The composer's forecast for a unit at `heat`, and its heat once the turn is over. */
function forecastAndHeat(heat: number) {
  const battle = catalogBattle(PENETRATOR, 6);
  battle.nextWeaponPhase();
  recordEvent(battle.session, (game, sequence) =>
    createHeatGeneratedEvent(
      game.id,
      sequence,
      game.currentState.turn,
      GamePhase.WeaponAttack,
      'attacker',
      heat - game.currentState.units.attacker.heat,
      'external',
      heat,
    ),
  );
  const session = battle.session.getSession();
  const unit = session.currentState.units.attacker;
  const listed = session.units.find(({ id }) => id === 'attacker')!;
  const context: IAttackComposerContext = {
    active: true,
    attackerId: 'attacker',
    unit,
    weapons: [],
    session,
    grid: null,
    gunnery: 4,
    heatDissipation: recordSheetHeatDissipation(listed.heatSinks, listed, unit),
    movementHeat: heatToCome(session, 'attacker'),
  };
  const forecast = buildLedgerModel(INITIAL_ATTACK_INTENT_STATE, context);
  battle.load(Array(12).fill(6));
  battle.nextWeaponPhase();
  return {
    forecast,
    after: battle.session.getSession().currentState.units.attacker.heat,
  };
}

describe('the heat forecast of a unit with a coolant pod', () => {
  it('is the heat after the Heat Phase, with 13 and with 14 left', () => {
    const kept = forecastAndHeat(39);
    expect(kept.after).toBe(13);
    expect(kept.forecast.projectedHeat).toBe(13);
    expect(kept.forecast.coolantPod).toBeUndefined();

    const used = forecastAndHeat(40);
    expect(used.after).toBe(1);
    expect(used.forecast.projectedHeat).toBe(1);
    expect(used.forecast.coolantPod).toBe(13);
    expect(used.forecast.chips.map(({ state }) => state)).toEqual([
      'safe',
      'safe',
    ]);
  });

  it('says that a pod is used', () => {
    const { forecast } = forecastAndHeat(40);
    render(
      <ShotTotal
        ledger={forecast}
        names={new Map()}
        groups={[]}
        canFire={false}
        hint={null}
        holdDisabled={false}
        onFire={jest.fn()}
        onHold={jest.fn()}
      />,
    );
    expect(screen.getByTestId('volley-commit-heat')).toHaveTextContent('(−13)');
    expect(screen.getByTestId('volley-commit-heat')).toHaveAttribute(
      'title',
      expect.stringContaining('left at the end of the round 1'),
    );
    expect(screen.getByTestId('volley-commit-heat')).toHaveAccessibleName(
      'Weapon heat +0, end heat 1, a coolant pod cools 13',
    );
  });
});
