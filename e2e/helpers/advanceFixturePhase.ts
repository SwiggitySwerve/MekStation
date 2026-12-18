/**
 * Browser-side fixture driver. Every hold uses the public host command.
 * The encounter and layout proofs can retain this function as a JSHandle
 * to execute multiple commands atomically with respect to React effects.
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 */
export function makeAdvanceFixturePhase() {
  return function advanceFixturePhase(mode?: 'pass-only'): void {
    const gameplay = window.__ZUSTAND_STORES__?.gameplay;
    const host = gameplay?.getState().interactiveSession;
    if (!gameplay || !host) throw new Error('Interactive session unavailable');
    const state = host.getState();
    if (state.sequencedTurns && state.phase === 'initiative') {
      if (!state.initiativeWinner) host.advancePhase();
      const player = host.getSession().units.find((u) => u.side === 'player');
      if (!player) throw new Error('Missing player in fixture');
      host.advancePhase(host.getState().firstMover ? undefined : player.side);
    } else {
      if (state.sequencedTurns) {
        for (const _unit of host.getSession().units) {
          const actor = host.getActiveUnitId();
          if (!actor) break;
          host.passActivation(actor);
        }
      }
      if (mode !== 'pass-only') host.advancePhase();
    }
    gameplay.setState({ session: host.getSession() });
    gameplay.getState().checkGameOver?.();
  };
}
