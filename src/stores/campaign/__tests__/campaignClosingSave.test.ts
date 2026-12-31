/** The transition table in campaignSaveState.RULES.md, "Closing save". */
import {
  type ClosingSaveEvent,
  type ClosingSaveState,
  ClosingSaveTransitionError,
  type IClosingSave,
  isClosingSaveSent,
  nextClosingSave,
  noteClosingSave,
  unsettledClosingSave,
} from '../campaignClosingSave';

const closing = (campaignId: string, isOpen = () => true): IClosingSave => ({
  campaignId,
  baseVersion: 1,
  envelopeDigest: `digest of ${campaignId}`,
  isOpen,
});
const save = closing('first');
const later = closing('later');

const STATES: Record<ClosingSaveState['status'], ClosingSaveState> = {
  none: { status: 'none' },
  sent: { status: 'sent', save },
  outdated: { status: 'outdated', save },
  spent: { status: 'spent', save },
};
const EVENTS: Record<ClosingSaveEvent['type'], ClosingSaveEvent> = {
  sent: { type: 'sent', save: later },
  edited: { type: 'edited' },
  settled: { type: 'settled' },
  reset: { type: 'reset' },
};
type Row = [
  ClosingSaveEvent['type'],
  Record<ClosingSaveState['status'], ClosingSaveState | null>,
];
const newer: ClosingSaveState = { status: 'sent', save: later };
const { none, outdated, spent } = STATES;
const TABLE: Row[] = [
  ['sent', { none: newer, sent: null, outdated: newer, spent: null }],
  ['edited', { none, sent: outdated, outdated, spent: none }],
  ['settled', { none, sent: spent, outdated: none, spent }],
  ['reset', { none, sent: none, outdated: none, spent: none }],
];

describe.each(TABLE)('%s', (type, expected) => {
  it.each(Object.values(STATES))('from $status', (state) => {
    const next = expected[state.status];
    const step = () => nextClosingSave(state, EVENTS[type]);
    if (next) expect(step()).toEqual(next);
    else {
      expect(step).toThrow(ClosingSaveTransitionError);
      expect(step).toThrow(`from ${state.status} on ${type}`);
    }
  });
});

describe('the one the page holds', () => {
  beforeEach(() => noteClosingSave({ type: 'reset' }));

  it('keeps the evidence of an outdated one until it is settled', () => {
    noteClosingSave({ type: 'sent', save });
    expect(isClosingSaveSent()).toBe(true);
    noteClosingSave({ type: 'edited' });
    expect(isClosingSaveSent()).toBe(false);
    expect(unsettledClosingSave()).toBe(save);
    noteClosingSave({ type: 'settled' });
    expect(unsettledClosingSave()).toBeNull();
  });

  it('keeps the one it has when a second one is refused', () => {
    noteClosingSave({ type: 'sent', save });
    expect(() => noteClosingSave({ type: 'sent', save: later })).toThrow(
      ClosingSaveTransitionError,
    );
    expect(unsettledClosingSave()).toBe(save);
  });

  it('counts as none once its campaign is left', () => {
    let open = true;
    noteClosingSave({ type: 'sent', save: closing('left', () => open) });
    open = false;
    expect(isClosingSaveSent()).toBe(false);
    expect(unsettledClosingSave()).toBeNull();
    noteClosingSave({ type: 'sent', save: later });
    expect(unsettledClosingSave()).toBe(later);
  });
});
