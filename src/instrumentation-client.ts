/** @spec openspec/specs/desktop-experience/spec.md */
import { z } from 'zod';

// Run before any page constructs schemas. Our browser policy disallows
// generated code, including Zod's feature probe for the JIT compiler.
z.config({ jitless: true });
