export interface IMiniatureStatus {
  readonly phase:
    | 'absent'
    | 'downloading'
    | 'paused'
    | 'ready'
    | 'failed'
    | 'offline'
    | 'checking'
    | 'removing';
  readonly remaining: number;
  readonly total: number;
  readonly installedBytes: number;
  readonly notices: boolean;
  readonly uninstallRemovesModels?: boolean;
  readonly error?: string;
  readonly retryable?: boolean;
  readonly removalFailed?: boolean;
  readonly checked?: number;
  readonly files?: number;
}

export type MiniatureAction =
  | 'status'
  | 'start'
  | 'stop'
  | 'cancel-check'
  | 'remove'
  | 'verify'
  | 'wake';
export type MiniatureNotice = 'credits' | 'license';

export interface IMiniatureDownload {
  status(): IMiniatureStatus;
  start(
    signal: AbortSignal,
    onBundle?: (previews: boolean) => void,
    verify?: boolean,
    checkOnly?: boolean,
  ): Promise<void>;
  remove(): Promise<void>;
  notice(which: MiniatureNotice): Promise<string>;
}
