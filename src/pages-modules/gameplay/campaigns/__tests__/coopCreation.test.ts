import {
  type CoopCreation,
  type CoopCreationEvent,
  nextCoopCreation,
  NO_COOP_CREATION,
} from '../coopCreation';

const problem = { message: 'No answer', needsIdentity: false };
const cleanup = async () => undefined;

const STATES: Record<string, CoopCreation> = {
  closed: NO_COOP_CREATION,
  form: { step: 'idle', open: true },
  'form with error': { step: 'idle', open: true, problem },
  creating: { step: 'creating', open: true },
  owed: { step: 'cleanup-owed', open: true, problem, cleanup },
  'owed on page': { step: 'cleanup-owed', open: false, problem, cleanup },
  cleaning: { step: 'cleaning', open: true, problem, cleanup },
  'cleaning on page': { step: 'cleaning', open: false, problem, cleanup },
  created: { step: 'created', open: true, problem, campaignId: 'c1' },
  'created on page': {
    step: 'created',
    open: false,
    problem,
    campaignId: 'c1',
  },
};
/** Of a later failure. A cleanup that fails again keeps the first reason. */
const later = { message: 'Failed to fetch', needsIdentity: false };
const EVENTS: Record<string, CoopCreationEvent> = {
  open: { type: 'open' },
  close: { type: 'close' },
  submit: { type: 'submit' },
  settled: { type: 'settled' },
  failed: { type: 'failed', problem },
  'failed, cleanup owed': { type: 'failed', problem, cleanup },
  'failed, room exists': { type: 'failed', problem, campaignId: 'c1' },
};
/** Every transition there is. Whatever is not named here changes nothing. */
const ALLOWED: Record<string, Record<string, string>> = {
  closed: { open: 'form' },
  form: { close: 'closed', submit: 'creating' },
  'form with error': { close: 'closed', submit: 'creating' },
  creating: {
    settled: 'form',
    failed: 'form with error',
    'failed, cleanup owed': 'owed',
    'failed, room exists': 'created',
  },
  owed: { close: 'owed on page', submit: 'cleaning' },
  'owed on page': { submit: 'cleaning on page' },
  cleaning: {
    settled: 'form with error',
    failed: 'owed',
    'failed, cleanup owed': 'owed',
    'failed, room exists': 'owed',
  },
  'cleaning on page': {
    settled: 'closed',
    failed: 'owed on page',
    'failed, cleanup owed': 'owed on page',
    'failed, room exists': 'owed on page',
  },
  created: { close: 'created on page' },
  'created on page': {},
};

it.each(
  Object.keys(STATES).flatMap((from) =>
    Object.keys(EVENTS).map((event) => [from, event] as const),
  ),
)('%s: %s', (from, event) => {
  const next = nextCoopCreation(STATES[from], EVENTS[event]);
  const to = ALLOWED[from][event];
  if (to) expect(next).toEqual(STATES[to]);
  else expect(next).toBe(STATES[from]);
});

it.each(['cleaning', 'cleaning on page'])(
  '%s: a second failure keeps why the campaign was not created',
  (from) => {
    const next = nextCoopCreation(STATES[from], {
      type: 'failed',
      problem: later,
    });
    expect(next).toEqual(STATES[from === 'cleaning' ? 'owed' : 'owed on page']);
  },
);
