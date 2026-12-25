import {
  createLifecycleAwareStorage,
  type ILifecycleStorage,
} from '@/lib/campaign/persistence/lifecycleStorage';

import { clientSafeStorage } from './clientSafeStorage';

/** The storage every campaign store and the campaign record writer use. */
export const lifecycleAwareStorage: ILifecycleStorage =
  createLifecycleAwareStorage(clientSafeStorage);
