/** The whole step table of a guest's connection, refused steps included. */
import {
  nextGuestDeliveryPhase,
  type GuestDeliveryEvent,
  type GuestDeliveryPhase,
} from '../campaignGuestViewReceiver';

const EVENTS: readonly GuestDeliveryEvent[] = [
  'refusal',
  'beat',
  'served',
  'view',
  'installed',
  'settled',
];

// One column per event above; a phase that stays is a step not taken.
const TABLE: Record<GuestDeliveryPhase, readonly GuestDeliveryPhase[]> = {
  joining: [
    'refused',
    'unconfirmed',
    'unconfirmed',
    'owed',
    'joining',
    'joining',
  ],
  refused: ['refused', 'refused', 'unconfirmed', 'owed', 'refused', 'refused'],
  unconfirmed: [
    'unconfirmed',
    'unconfirmed',
    'unconfirmed',
    'owed',
    'unconfirmed',
    'unconfirmed',
  ],
  owed: ['owed', 'owed', 'owed', 'owed', 'owed', 'current'],
  current: [
    'current',
    'current',
    'current',
    'installing',
    'current',
    'current',
  ],
  installing: [
    'installing',
    'installing',
    'installing',
    'installing',
    'current',
    'current',
  ],
};

it.each(Object.entries(TABLE))('steps from %s', (phase, next) => {
  expect(
    EVENTS.map((event) =>
      nextGuestDeliveryPhase(phase as GuestDeliveryPhase, event),
    ),
  ).toEqual(next);
});
