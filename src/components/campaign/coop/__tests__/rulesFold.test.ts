/** When the battle rules open and fold by themselves, and when they do not. */
import {
  INITIAL_RULES_FOLD,
  nextRulesFold,
  type IRulesFold,
  type RulesPhase,
} from '../rulesFold';

const fold = (
  phase: RulesPhase,
  open: boolean,
  offerId: string | null = 'a',
): IRulesFold => ({ phase, open, offerId });
const read = (
  phase: RulesPhase,
  offerId: string | null = 'a',
  drafting = false,
) => ({ kind: 'read', phase, offerId, drafting }) as const;

describe('nextRulesFold', () => {
  it.each<[string, IRulesFold, ReturnType<typeof read>, boolean]>([
    ['first read, reviewed', INITIAL_RULES_FOLD, read('settled'), false],
    ['first read, not reviewed', INITIAL_RULES_FOLD, read('review'), true],
    ['first read failed', INITIAL_RULES_FOLD, read('error', null), true],
    ['reviewed just now', fold('review', true), read('settled'), false],
    ['changed rules', fold('settled', false), read('review', 'b'), true],
    [
      'a second change, closed',
      fold('review', false),
      read('review', 'b'),
      true,
    ],
    ['a failure while folded', fold('settled', false), read('error'), true],
    // An editor may be open in there.
    ['recovered', fold('error', true), read('settled'), true],
    // Only an answer to the offer in view folds it.
    [
      'answered while a draft is open',
      fold('review', true),
      read('settled', 'a', true),
      true,
    ],
    [
      'an offer saved in place of the one in view',
      fold('review', true),
      read('settled', 'b'),
      true,
    ],
    ['recovered, closed', fold('error', false), read('settled'), false],
    [
      'new reviewed rules, open',
      fold('settled', true),
      read('settled', 'b'),
      true,
    ],
  ])('%s', (_, from, event, open) => {
    expect(nextRulesFold(from, event)).toEqual({
      phase: event.phase,
      offerId: event.offerId,
      open,
    });
  });

  it('leaves the player’s choice alone while the same rules are read again', () => {
    for (const phase of ['review', 'settled', 'error'] as const)
      for (const open of [true, false]) {
        const chosen = nextRulesFold(fold(phase, !open), {
          kind: 'toggled',
          open,
        });
        expect(chosen).toEqual(fold(phase, open));
        expect(nextRulesFold(chosen, read(phase))).toBe(chosen);
      }
  });
});
