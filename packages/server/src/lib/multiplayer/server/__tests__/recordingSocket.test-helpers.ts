import type { IServerMessage } from '@/types/multiplayer/Protocol';

import type { IMatchSocket } from '../ServerMatchHost';

/** A socket that keeps the frames a host sends it. */
export class RecordingSocket implements IMatchSocket {
  readonly frames: IServerMessage[] = [];
  readyState = 1;
  send(data: string): void {
    this.frames.push(JSON.parse(data) as IServerMessage);
  }
  close(): void {
    this.readyState = 3;
  }
}
