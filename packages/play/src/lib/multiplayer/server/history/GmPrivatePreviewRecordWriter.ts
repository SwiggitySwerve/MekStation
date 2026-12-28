/**
 * Server-only producer for unfinalized GM intervention data: this seam
 * persists only private records and emits no player-visible marker, event,
 * history row, or wire frame.
 */

import type {
  IPrivateRecordOpenView,
  IPrivateRecordRepository,
} from '@/lib/events/privacy/IPrivateRecordRepository';

import { PrivateRecordError } from '@/lib/events/privacy/IPrivateRecordRepository';

import type { AuthorizedViewerResolver } from '../authorization/AuthorizedViewer';

export interface IStoreGmPrivatePreviewInput {
  readonly resolver: AuthorizedViewerResolver;
  readonly principalId: string;
  readonly campaignSessionId: string;
  readonly commandId: string | null;
  readonly createdAt: string;
  readonly preview?: unknown;
  readonly derivedSummary?: string;
  readonly privateReason?: string;
}

export interface IGmPrivatePreviewRecords {
  readonly preview?: IPrivateRecordOpenView;
  readonly reason?: IPrivateRecordOpenView;
}

/**
 * The authorized ingress for GM previews and private reasons. It is not
 * a correction router: callers receive only private opaque references.
 */
export class GmPrivatePreviewRecordWriter {
  public constructor(
    private readonly privateRecords: IPrivateRecordRepository,
  ) {}

  public async store(
    input: IStoreGmPrivatePreviewInput,
  ): Promise<IGmPrivatePreviewRecords> {
    if (input.preview === undefined && input.privateReason === undefined) {
      throw new PrivateRecordError(
        'invalid-record',
        'GM private record write requires a preview or private reason',
      );
    }

    const create = (recordKind: 'gm-draft' | 'gm-reason', payload: string) =>
      this.privateRecords.createAuthorizedPrivateRecord({
        resolver: input.resolver,
        principalId: input.principalId,
        matchId: input.campaignSessionId,
        campaignSessionId: input.campaignSessionId,
        commandId: input.commandId,
        recordKind,
        payload,
        retentionClass: 'session',
        createdAt: input.createdAt,
        occurredAt: input.createdAt,
      });
    const preview =
      input.preview === undefined
        ? undefined
        : await create(
            'gm-draft',
            serializePreview(input.preview, input.derivedSummary),
          );
    const reason =
      input.privateReason === undefined
        ? undefined
        : await create('gm-reason', input.privateReason);
    return Object.freeze({ preview, reason });
  }
}

/** The private draft body retains the full preview and its GM summary. */
function serializePreview(
  preview: unknown,
  derivedSummary: string | undefined,
): string {
  if (derivedSummary === undefined || derivedSummary.trim().length === 0) {
    throw new PrivateRecordError(
      'invalid-record',
      'GM preview records require a nonempty derived summary',
    );
  }
  return JSON.stringify({ preview, derivedSummary });
}
