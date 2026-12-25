import { concealedRoster } from '@/lib/multiplayer/server/concealedRoster';
describe('concealedRoster', () => {
  it('numbers each side in the given order and translates a designated target', () => {
    const [first, second, third] = concealedRoster([
      {
        unitId: 'atlas',
        unitRef: 'atlas-as7-d',
        side: 'player',
        designatedTargetId: 'marauder',
      },
      {
        unitId: 'marauder',
        unitRef: 'marauder-mad-3r',
        side: 'opponent',
        startHex: { q: 0, r: 0 },
      },
      { unitId: 'griffin', unitRef: 'griffin-grf-1n', side: 'player' },
    ]);

    expect([first?.unitId, second?.unitId, third?.unitId]).toEqual([
      'player-1',
      'opponent-1',
      'player-2',
    ]);
    expect(first?.designatedTargetId).toBe('opponent-1');
    // Where units start is not the request's to say.
    expect(second).not.toHaveProperty('startHex');
  });
});
