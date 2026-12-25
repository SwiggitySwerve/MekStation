import type { IUnitGameState, IUnitRevealedPayload } from '@/types/gameplay';
import type { FogDetail, IFogContact } from '@/types/gameplay/FogView';

import { GameEventType, GameSide } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { buildVisibilityState } from '@/utils/gameplay/visibility';

import {
  contactsOf,
  knowledgeAfter,
  NO_KNOWLEDGE,
  type FogKnowledge,
  type SideKnowledge,
} from '../knowledge';
import { fogBattle, GRID } from './fogBattle.test-helpers';

const battle = deriveState('battle', fogBattle().slice(0, 5));

/** Hexes on the two sides of the ridge, out of each other's sight. */
const SOUTH = { q: -2, r: 5 };
const NORTH = { q: -2, r: -5 };
const NORTH_TOO = { q: 2, r: -5 };
const TOP = { q: -2, r: 1 };

type Placed = Partial<
  Pick<IUnitGameState, 'position' | 'destroyed' | 'combatState'>
> &
  Partial<Pick<IUnitGameState, 'hasRetreated' | 'facing'>>;

/** One blue unit and one red one, placed as given. */
function look(
  before: FogKnowledge,
  blue: Placed,
  red: Placed,
  type: GameEventType = GameEventType.MovementLocked,
  most?: FogDetail,
  payload?: IUnitRevealedPayload,
): FogKnowledge {
  const units = {
    'blue-1': { ...battle.units['blue-1'], ...blue },
    'red-1': { ...battle.units['red-1'], ...red },
  } as Record<string, IUnitGameState>;
  return knowledgeAfter(
    before,
    { ...fogBattle()[5], type, ...(payload ? { payload } : {}) } as never,
    buildVisibilityState({ ...battle, units }, { grid: GRID }),
    most,
  );
}

const seenByBlue = (knowledge: FogKnowledge): IFogContact | undefined =>
  contactsOf(knowledge, GameSide.Player)['red-1'];

describe('what a side knows of an enemy unit', () => {
  const met = look(NO_KNOWLEDGE, { position: TOP }, { position: NORTH });

  it('is nothing behind the ridge and a contact in sight', () => {
    const apart = look(NO_KNOWLEDGE, { position: SOUTH }, { position: NORTH });
    expect(seenByBlue(apart)).toBeUndefined();
    expect(seenByBlue(met)).toMatchObject({ detail: 'contact', seen: true });
  });

  it('grows with each phase in sight and is kept out of sight', () => {
    const phase = GameEventType.PhaseChanged;
    let known = look(met, { position: TOP }, { position: NORTH }, phase);
    expect(seenByBlue(known)?.detail).toBe('identified');
    known = look(known, { position: SOUTH }, { position: NORTH }, phase);
    known = look(known, { position: SOUTH }, { position: NORTH }, phase);
    expect(seenByBlue(known)).toMatchObject({
      detail: 'identified',
      seen: false,
    });
    known = look(known, { position: TOP }, { position: NORTH }, phase);
    expect(seenByBlue(known)?.detail).toBe('identified');
    known = look(known, { position: TOP }, { position: NORTH }, phase);
    expect(seenByBlue(known)?.detail).toBe('exact');
  });

  it.each(['contact', 'identified', 'exact'] as const)(
    'never grows past %s when the match stops there',
    (most) => {
      let known = met;
      for (let step = 0; step < 4; step += 1)
        known = look(
          known,
          { position: TOP },
          { position: NORTH },
          GameEventType.PhaseChanged,
          most,
        );
      expect(seenByBlue(known)?.detail).toBe(most);
    },
  );

  it('keeps the last seen place, whatever the unit does since', () => {
    const lost = look(met, { position: SOUTH }, { position: NORTH });
    const place = seenByBlue(met)?.lastKnown;
    expect(seenByBlue(lost)?.lastKnown).toEqual(place);
    const deeds: readonly Placed[] = [
      { position: NORTH_TOO },
      { position: NORTH, facing: 1 },
      { position: NORTH, destroyed: true },
      { position: NORTH, hasRetreated: true },
    ];
    for (const deed of deeds)
      expect(look(lost, { position: SOUTH }, deed)[GameSide.Player]).toEqual(
        lost[GameSide.Player],
      );
  });

  it('drops the old place once that hex is seen to be empty', () => {
    const lost = look(met, { position: SOUTH }, { position: NORTH });
    const gone = look(lost, { position: TOP }, { position: { q: 9, r: -12 } });
    expect(seenByBlue(gone)).toMatchObject({ seen: false });
    expect(seenByBlue(gone)).not.toHaveProperty('lastKnown');
  });

  it('learns of a wreck only by seeing it', () => {
    const lost = look(met, { position: SOUTH }, { position: NORTH });
    const wreck = { position: NORTH, destroyed: true };
    const unseen = look(lost, { position: SOUTH }, wreck);
    expect(seenByBlue(unseen)?.lastKnown).not.toHaveProperty('destroyed');
    const found = look(unseen, { position: TOP }, wreck);
    expect(seenByBlue(found)?.lastKnown).toMatchObject({ destroyed: true });
  });

  it('takes nothing from its own wreck or a unit that left the map', () => {
    for (const lost of [{ destroyed: true }, { hasRetreated: true }])
      expect(
        seenByBlue(
          look(NO_KNOWLEDGE, { position: TOP, ...lost }, { position: NORTH }),
        ),
      ).toBeUndefined();
  });

  it('neither sees an aircraft off the map nor sees through it', () => {
    const away = {
      combatState: { kind: 'aero', state: { offMap: true } },
    } as Placed;
    const left = look(met, { position: TOP }, { position: NORTH, ...away });
    expect(seenByBlue(left)).toMatchObject({ seen: false });
    const blind = look(
      NO_KNOWLEDGE,
      { position: TOP, ...away },
      { position: NORTH },
    );
    expect(seenByBlue(blind)).toBeUndefined();
  });

  describe('when the game master reveals a unit', () => {
    const tell = (
      before: FogKnowledge,
      detail: FogDetail,
      red: Placed = { position: NORTH },
      most?: FogDetail,
      unitId = 'red-1',
    ) =>
      look(before, { position: SOUTH }, red, GameEventType.UnitRevealed, most, {
        unitId,
        detail,
      });

    it('marks the place of a unit nobody has seen, as last seen there', () => {
      const told = tell(NO_KNOWLEDGE, 'contact');
      expect(seenByBlue(told)).toMatchObject({
        detail: 'contact',
        seen: false,
        lastKnown: { position: NORTH },
      });
      expect(told[GameSide.Opponent]).toEqual({});
      const later = look(told, { position: SOUTH }, { position: NORTH_TOO });
      expect(seenByBlue(later)?.lastKnown?.position).toEqual(NORTH);
    });

    it('remembers whose word a place is until the side sees for itself', () => {
      const told = tell(NO_KNOWLEDGE, 'contact');
      expect(seenByBlue(told)).toHaveProperty('told', true);
      const later = look(told, { position: SOUTH }, { position: NORTH_TOO });
      expect(seenByBlue(later)).toHaveProperty('told', true);
      const found = look(later, { position: TOP }, { position: NORTH_TOO });
      const lost = look(found, { position: SOUTH }, { position: NORTH_TOO });
      for (const known of [found, lost, tell(met, 'exact', { position: TOP })])
        expect(seenByBlue(known)).not.toHaveProperty('told');
    });

    it('may tell more than the match allows, which then stops growing', () => {
      let known = tell(met, 'identified', undefined, 'contact');
      expect(seenByBlue(known)?.detail).toBe('identified');
      for (let step = 0; step < 3; step += 1)
        known = look(
          known,
          { position: TOP },
          { position: NORTH },
          GameEventType.PhaseChanged,
          'contact',
        );
      expect(seenByBlue(known)?.detail).toBe('identified');
    });

    it('takes nothing back that was already known', () => {
      const exact = tell(NO_KNOWLEDGE, 'exact');
      expect(seenByBlue(tell(exact, 'contact'))?.detail).toBe('exact');
    });

    it('says nothing of other units or of one that left the map', () => {
      expect(
        seenByBlue(tell(NO_KNOWLEDGE, 'exact', undefined, undefined, 'red-2')),
      ).toBeUndefined();
      expect(
        seenByBlue(
          tell(NO_KNOWLEDGE, 'exact', { position: NORTH, hasRetreated: true }),
        ),
      ).toBeUndefined();
    });
  });

  describe('that every other side of three knows', () => {
    const C = 'red-1';
    const HERE = { position: NORTH, facing: 0 } as const;
    const THERE = { position: NORTH_TOO, facing: 0 } as const;
    const contact = (
      detail: FogDetail,
      seen: boolean,
      turn: number,
      lastKnown?: IFogContact['lastKnown'],
    ): IFogContact => ({
      detail,
      seen,
      turn,
      ...(lastKnown && { lastKnown }),
    });
    const now = contact('exact', true, 5, HERE);
    const old = contact('contact', false, 2, THERE);
    const watched = (one?: IFogContact, other?: IFogContact) => {
      const known = (each?: IFogContact): SideKnowledge =>
        each ? { [C]: each } : {};
      return contactsOf(
        {
          [GameSide.Player]: known(one),
          [GameSide.Opponent]: {},
          [GameSide.Third]: known(other),
        },
        'watcher',
      )[C];
    };

    it('is nothing while one of them has never found the unit', () => {
      expect(watched(now)).toBeUndefined();
      expect(watched(undefined, now)).toBeUndefined();
    });

    it('is the least of what they know of it', () => {
      expect(watched(now, contact('identified', true, 5, HERE))).toEqual(
        contact('identified', true, 5, HERE),
      );
      for (const both of [
        watched(now, contact('identified', false, 2, HERE)),
        watched(contact('identified', false, 2, HERE), now),
      ])
        expect(both).toEqual(contact('identified', false, 2, HERE));
    });

    it('has no place unless all of them hold the same one', () => {
      const lost = contact('contact', false, 2);
      expect(watched(now, old)).toEqual(lost);
      expect(watched(old, now)).toEqual(lost);
      expect(watched(old, contact('exact', false, 3))).toEqual(lost);
      const wreck = { ...THERE, destroyed: true } as const;
      expect(watched(old, contact('contact', false, 2, wreck))).toEqual(lost);
    });
  });

  it('is for a watcher what the other side knows of each unit', () => {
    expect(contactsOf(met, 'watcher')).toEqual({
      ...met[GameSide.Player],
      ...met[GameSide.Opponent],
    });
  });
});
