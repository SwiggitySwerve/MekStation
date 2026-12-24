type Environment = Record<string, string | undefined>;

export interface IDevProcessOptions {
  cwd?: string;
  env?: Environment;
  stdio: 'inherit' | 'ignore';
}

export interface IDevChild {
  readonly pid?: number;
  kill(signal: 'SIGTERM'): void;
  once(
    event: 'exit',
    listener: (code: number | null, signal: string | null) => void,
  ): void;
  once(event: 'error', listener: (error: Error) => void): void;
}

export interface IDevDependencies {
  spawn(
    command: string,
    args: readonly string[],
    options: IDevProcessOptions,
  ): IDevChild;
  spawnSync(
    command: string,
    args: readonly string[],
    options: IDevProcessOptions,
  ): { status: number | null };
  fetch(
    url: string,
    init: { method: 'HEAD'; signal: AbortSignal },
  ): Promise<{ ok: boolean }>;
  platform: NodeJS.Platform;
  setTimer(callback: () => void, delay: number): void;
  exit(code: number): void;
  env: Environment;
  signals: {
    on(event: 'SIGINT' | 'SIGTERM', listener: () => void): void;
  };
  electronPath(): string;
  log(message: string): void;
}

export function runDev(
  args: readonly string[],
  overrides?: Partial<IDevDependencies>,
): Promise<void>;
