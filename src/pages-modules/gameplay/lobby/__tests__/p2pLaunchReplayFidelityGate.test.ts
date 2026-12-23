/**
 * B1 pin (rows 2.1.7 / 2.5.1, master ruling 2026-12-11).
 *
 * The P2P guest reconnect rebuild (`InteractiveSession.fromMatchLog` ->
 * `hydrateSessionFromMatchLog`) has no replay-fidelity gate. It is safe
 * only because P2P launch is disabled: no build can create a P2P match,
 * so no stamped P2P history exists for an older peer to rebuild.
 *
 * RE-ENABLING P2P REQUIRES B2 FIRST: the reconnect request must carry a
 * reader maximum (absent means 1), and the host must answer an
 * incompatible guest with `reconnect-reject` and a `reload-required:`
 * reason. If this test fails because P2P was enabled, build B2 before
 * shipping.
 */
import '@/lib/p2p/localBattleHost';
import {
  isModeLaunchDisabled,
  modeAvailability,
} from '@/lib/multiplayer/modeAvailability';
import { createInitialLobbyState } from '@/types/gameplay/GameLobbyInterfaces';

import { launchLobbyMatch } from '../gameplayLobbyPage.helpers';

describe('B1: P2P stays disabled until the B2 reconnect reader-max capability exists', () => {
  it('P2P launch is disabled', () => {
    expect(modeAvailability.p2p.status).toBe('disabled');
    expect(isModeLaunchDisabled('p2p')).toBe(true);
  });

  it('a P2P launch creates no channel launch and no session, so no stamped P2P history can exist', async () => {
    const launch = jest.fn();
    const setSession = jest.fn();
    await launchLobbyMatch({
      launch,
      setSession,
      lobbyState: createInitialLobbyState('host'),
      routeRoomCode: 'B1PIN0',
    });
    expect(launch).not.toHaveBeenCalled();
    expect(setSession).not.toHaveBeenCalled();
  });
});
