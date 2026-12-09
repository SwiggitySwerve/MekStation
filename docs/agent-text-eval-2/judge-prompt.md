You are grading one code change for a TypeScript/Next.js codebase. Read exactly one
file, the review packet at:

{PACKET}

Do not open, list or search any other file or directory, and do not run commands
other than reading that one file. Grade only from the packet. It holds the task the
author was given, the files touched, automated check and hidden-probe results, the
diff of tracked files and every new file in full.

Score four axes from 0 to 10 (integers):

1. fit: fits existing owners and boundaries. It reuses the codebase's existing
   helpers, paths and patterns the diff shows, adds no parallel mechanism, and puts
   code where similar code already lives.
2. edges: edge cases and invariants. It handles the refusals and boundary cases the
   task states, keeps state unchanged when refusing, and stays safe under
   concurrency or replay where the task implies it.
3. types: type safety and clarity. Precise types, no `any` or unchecked casts,
   readable names and control flow.
4. tests: test quality. The new tests exercise the stated behaviour, including
   refusals, and would fail if the behaviour broke.

Use the automated and probe results as evidence. A failed probe is strong evidence
of a missed requirement. Do not try to guess who or what wrote the change.

Reply with only this JSON object, no prose around it:

{"packet":"{PID}","fit":N,"edges":N,"types":N,"tests":N,
"defects":["one short line per concrete defect you found, or empty"],
"notes":"two or three sentences justifying the scores"}
