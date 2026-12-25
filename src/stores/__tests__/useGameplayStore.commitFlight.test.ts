/**
 * The store's flight order against a real engine session: what a flight
 * records, what a refusal keeps, and when the draft is dropped.
 */
import {
  fighterOf,
  flightBattle,
  loadIntoStore,
} from '@/components/gameplay/FlightOrders/__tests__/flightBattle.test-helpers';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameEventType } from '@/types/gameplay';

const store = () => useGameplayStore.getState();
const moves = () =>
  store().session!.events.filter(
    ({ type }) => type === GameEventType.MovementDeclared,
  );
const draft = { velocity: 1, altitude: 4, turns: [] };

beforeEach(() => {
  useAnimationQueue.getState().reset();
  loadIntoStore(flightBattle());
  store().setFlightOrders({ unitId: 'fighter', orders: draft });
});

it('flies, animates the path and clears the selection and draft', () => {
  store().commitFlight('fighter', draft);

  expect(moves()).toHaveLength(1);
  expect(fighterOf(store().session!).position).toEqual({ q: 0, r: -8 });
  expect(store().flightOrders).toBeNull();
  expect(store().ui.selectedUnitId).toBeNull();
  const [animation] = useAnimationQueue.getState().active;
  expect(animation).toMatchObject({ unitId: 'fighter', kind: 'movement' });
});

it('keeps the draft and the selection when the engine refuses', () => {
  store().commitFlight('fighter', { velocity: 1, altitude: 10, turns: [] });

  expect(moves()).toHaveLength(0);
  expect(store().flightOrders?.orders).toEqual(draft);
  expect(store().ui.selectedUnitId).toBe('fighter');
  expect(useAnimationQueue.getState().active).toHaveLength(0);
});

it('flies straight on when it passes', () => {
  loadIntoStore(flightBattle({ currentVelocity: 1 }));

  store().commitFlight('fighter', null);

  expect(fighterOf(store().session!).position).toEqual({ q: 0, r: -8 });
  expect(store().ui.selectedUnitId).toBeNull();
});

it('drops the draft when another unit is selected', () => {
  store().selectUnit('atlas');
  expect(store().flightOrders).toBeNull();
});

it('does not let "lock movement" leave an aircraft standing', () => {
  const before = store().session;
  store().handleAction('lock');
  expect(store().session).toBe(before);
});
