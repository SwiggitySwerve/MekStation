import { z } from 'zod';

import { startTimingsIfOn } from './lib/timing/timingSwitch';

// Run before any page constructs schemas. Our browser policy disallows
// generated code, including Zod's feature probe for the JIT compiler.
z.config({ jitless: true });

startTimingsIfOn();
