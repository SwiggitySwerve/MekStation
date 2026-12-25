import { LobbyStateError } from '@/lib/multiplayer/server/lobby/lobbyStateMachine';

/** A refused lobby order whose sender reads this message as it is. */
export class LobbyRefusal extends LobbyStateError {}
