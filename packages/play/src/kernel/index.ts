/**
 * `@/kernel` — the composition facade.
 *
 * The kernel is a library half and a ledger half plus a join. Neither half may
 * import the other. This facade re-exports both and owns the join itself:
 * `createRepositories`, enroll/mutate inputs, `IGamePlugin`, and
 * `assertKernelChannel`.
 */

export type { KernelChannel, KernelMutationKind } from './types/Consistency';
export {
  assertKernelChannel,
  KERNEL_CHANNELS,
  KERNEL_MUTATION_KINDS,
  KernelConsistencyError,
} from './types/Consistency';
export type { IGamePlugin } from './types/GamePlugin';
export { pluginAllowsContentType } from './types/GamePlugin';
export type {
  ILibraryItem,
  IPublishLibraryItemInput,
  LibraryPublishResult,
} from './library/LibraryItem';
export type { ILibraryRepository } from './library/ILibraryRepository';
export type {
  ILibrarySyncConflict,
  LibrarySyncExchange,
  LibrarySyncResolution,
} from './library/InMemoryLibraryReplica';
export {
  hashLibraryContent,
  InMemoryLibraryRepository,
} from './library/InMemoryLibraryRepository';
export { InMemoryLibraryReplica } from './library/InMemoryLibraryReplica';
export type {
  EventJournalAppendResult,
  IEntityEventRef,
  IEventJournal,
  IStoredEvent,
} from '../../../engine/src/lib/events/journal/EventJournalContract';
export type { IInstanceProvenance } from './ledger/InstanceProvenance';
export type {
  ISaveEnvelope,
  SaveEnvelopeWriteResult,
} from './ledger/SaveEnvelope';
export type { ISaveEnvelopeRepository } from './ledger/ISaveEnvelopeRepository';
export { InMemoryEventJournal } from '../lib/events/journal/InMemoryEventJournal';
export { InMemorySaveEnvelopeRepository } from './ledger/InMemorySaveEnvelopeRepository';
export { ROOT_EVENT_BRANCH_ID } from '../../../engine/src/lib/events/journal/EventJournalContract';
export type {
  IKernelAdapters,
  IKernelRepositories,
  IPublishLibraryCommand,
} from './repositories/createRepositories';
export { createRepositories } from './repositories/createRepositories';
export type {
  IEnrollInstanceInput,
  IMutateInstanceInput,
} from './repositories/enrollInstance';
export { TOY_CARD_PLUGIN } from './plugins/toyCardPlugin';
