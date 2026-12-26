/**
 * One time of the same length for each of several players, in this server's
 * memory alone: a restart drops them all.
 */
export class PlayerClocks {
  private readonly clocks = new Map<string, ReturnType<typeof setTimeout>>();

  /**
   * `whenOver` may take its time to act: the clock runs until it calls
   * `finish`, which says false when the clock was stopped or started again.
   */
  constructor(
    private readonly ms: number,
    private readonly whenOver: (
      playerId: string,
      finish: () => boolean,
    ) => void,
  ) {}

  has = (playerId: string): boolean => this.clocks.has(playerId);

  players = (): readonly string[] => Array.from(this.clocks.keys());

  /** A clock that runs already keeps its time. */
  start(playerId: string): void {
    if (this.has(playerId)) return;
    const clock = setTimeout(
      () =>
        this.whenOver(
          playerId,
          () => this.clocks.get(playerId) === clock && this.stop(playerId),
        ),
      this.ms,
    );
    clock.unref?.();
    this.clocks.set(playerId, clock);
  }

  /** True when a clock ran for the player. */
  stop(playerId: string): boolean {
    clearTimeout(this.clocks.get(playerId));
    return this.clocks.delete(playerId);
  }

  stopAll(): void {
    for (const playerId of this.players()) this.stop(playerId);
  }
}
