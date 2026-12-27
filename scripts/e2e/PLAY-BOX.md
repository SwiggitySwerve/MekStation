# Local shared battle tests

Run from the repository root on Linux with unprivileged user and network namespaces, iproute2, util-linux, Node 26, the project dependencies and Playwright Chromium installed. Build once with the two browser test flags. Each run creates fresh data and a private network. Only one session can use this checkout at a time.

```bash
NEXT_PUBLIC_E2E_MODE=true NEXT_PUBLIC_E2E_TEST=true npm run build
scripts/e2e/play-box.sh combat "$(git rev-parse HEAD)"
```

To run the harness against a different built checkout, supply that checkout’s commit and root directory. The script checks HEAD. Rebuild after source changes because HEAD cannot identify stale standalone files.

```bash
build=/absolute/path/to/checkout
scripts/e2e/play-box.sh roster "$(git -C "$build" rev-parse HEAD)" "$build"
```

| Command         | Evidence                                                                                                                           |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| battle          | Three players, six units, five turns without attacks, matching result and saved record                                             |
| device-battle   | Rename a fresh device without a vault password and finish the same five-turn battle with both guests                               |
| combat          | Walk into range, shoot, fight in melee and compare friendly sheets with recorded damage and heat. Use Enter to inspect the roster. |
| roster          | Repeat combat and click roster entries with the pointer to detect overlapping controls                                             |
| hidden          | Inspect the fog-of-war board each round and compare both completed guest replays with the host record                              |
| restart         | Kill the vault host during Movement, restart on the same data and reload the guests without entering a code                        |
| two-restart     | Resume one of two running games with the same guest. Check the other lobby prompts for a choice and its record stays unchanged.    |
| vault-restart   | Sign in after restart, use Resume Battle, leave guest A open and reload the phone. Requires protected-host resume support.         |
| device-restart  | Use a device identity and Resume Battle. Both guest pages stay open. Requires a build with device identity and resume support.     |
| link10          | Drop guest A’s link for ten seconds while it owns the next order                                                                   |
| grace-return    | Restore guest A immediately after detection and reload the same game during the 20-second grace period                             |
| standin         | Wait for detection and grace expiry, take over and hand both units back at the next phase                                          |
| link90, link300 | Keep that link down through grace expiry and at least 90 or 300 seconds before takeover                                            |
| reload          | Reload immediately after Hold and verify one stationary move and its lock                                                          |
| code            | Check the invalid-code message, then join with the correct code                                                                    |

The host and guest A run separate standalone servers. Guest B uses a 390 × 844 touch viewport. A fourth namespace is reserved for another device. Opposing sheets can show a damage band in place of exact values. A completed match must have identical ordered SQLite event objects on the host and guest A. Save stdout and stderr to keep the evidence after the temporary data is removed.

### Check the harness

Run these from the same checkout. The startup test needs the built server and namespaces. It substitutes a failing guest launcher inside the private network and checks the exit status and cleanup for each case.

```bash
node --import tsx --test e2e/play-box-regressions.ts
scripts/e2e/play-box-startup-test.sh
```

In open play the harness waits for the acting screen’s remaining count to drop. Under fog of war, it waits for the acting unit’s marker to clear because new contacts can change the count. After a completed game, all three screens must show the round and winner recorded in the final event. The battle without attacks must end at the five-turn limit.

### Delayed guest regression

These runs need Linux `tc` with `netem`. After launch, the harness adds 450 ms of delay toward guest A on the private bridge. The host, guest A and phone must all display the initiative decision before anyone chooses. The harness checks the saved roll and the winner’s Go first choice for every round. If the phone never wins initiative, the regression reports missing coverage and exits nonzero. Repeat that scenario with a fresh game.

```bash
scripts/e2e/play-box-delay-test.sh battle HEAD
scripts/e2e/play-box-delay-test.sh hidden HEAD
```
