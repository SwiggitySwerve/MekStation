# Slop audit | 27 December 2026

**About 106,200 lines could go without changing what MekStation does. Three quarters of them are in tests, and most are copies of something that exists once elsewhere. They have since been [cleaned up](#cleanup): 150,845 fewer lines.** The audit also found 4,392 likely bugs. 63 of them were reproduced by running the real code; the rest rest on reading.

The audit read commit `dc1ba41e2d` plus the uncommitted maintenance edits, frozen in a list of file hashes. Nothing here says who or what wrote a line, and nothing here claims a speedup.

## How it was done

1. **Catalog.** Public examples of junk that language models add became nine patterns, each with what would disprove it. See [Sources](#sources).
2. **Reading.** All 26,552 text files (5.6 million lines, mostly unit data) were read in full, in 5,640 confirmed parts. No sampling. The other 20 files are binary and were checked by format.
3. **Defense.** Each of the 34,050 findings went to a second agent whose task was to prove the code is needed, including through config, entry points, build scripts, dynamic loading and anything others install or fork.
4. **Merging.** Overlapping findings were merged so that each line counts once, and the cost of the replacement was subtracted. The 40 largest groups were challenged a third time: all stand, with 84 fewer lines.

| Verdict of the second agent                               |                 Findings |
| --------------------------------------------------------- | -----------------------: |
| Can go                                                    | 13,199, in 10,793 groups |
| Bug, no lines counted                                     | 6,729, merged into 4,392 |
| Test that proves less than it says, no lines counted      | 3,534, merged into 3,340 |
| Needed, finding rejected                                  |                    5,476 |
| On hold: needs a decision or proof                        |                    3,663 |
| Left out of the totals (stored test data, protected code) |                      916 |
| Duplicate, alternative or withdrawn                       |                      533 |

## Types of slop and where they are

Estimates made before the cleanup, in net lines after the replacement is written. 155,141 lines go and 48,918 are added.

| Type                                            | Engine | Server |    Web | Campaign | Browser tests | Tools, desktop, other |  Total |
| ----------------------------------------------- | -----: | -----: | -----: | -------: | ------------: | --------------------: | -----: |
| Copies of code, mostly test setup               | 32,175 | 13,497 | 11,910 |    3,895 |         2,019 |                 3,183 | 66,679 |
| Comments that repeat the code or cite old plans |  5,167 |  4,834 |  4,885 |    1,530 |           236 |                   452 | 17,104 |
| Unused code                                     |  2,352 |    996 |  2,846 |      334 |           153 |                   535 |  7,216 |
| Tests that cannot fail or only check themselves |  1,747 |  1,946 |  1,712 |       89 |            15 |                   117 |  5,626 |
| Boilerplate and type workarounds                |  1,738 |  1,827 |  1,178 |      554 |           132 |                    53 |  5,482 |
| Wrappers that do nothing                        |    638 |    178 |    880 |      202 |             5 |                    93 |  1,996 |
| Guards against impossible cases                 |    561 |    381 |    459 |      154 |            31 |                   112 |  1,698 |
| Support for formats nobody uses                 |     69 |     22 |     44 |       30 |           115 |                   142 |    422 |

By kind of file: 80,087 lines are tests, 25,291 program code, 735 configuration, 110 documents.

The heaviest places are the combat tests in `packages/engine/src/utils/gameplay/__tests__` (13,100 lines), the multiplayer server in `packages/server/src/lib/multiplayer/server` (8,200), the simulation runner tests (3,400) and the vault tests (3,000).

The largest single groups:

| Lines | Risk   | What                                                                |
| ----: | ------ | ------------------------------------------------------------------- |
| 1,550 | medium | Six permission tests each carry their own imitation of the database |
|   965 | medium | Nine heat tests repeat the same two 'Mechs and turn sequence        |
|   661 | low    | The same table of refused physical attacks, seven times             |
|   589 | medium | The old block figure of a 'Mech, no longer drawn anywhere           |
|   499 | low    | Full game summaries written out for reports that read four fields   |

## Risk

| Risk   | Net lines | Groups | Meaning                                                                         |
| ------ | --------: | -----: | ------------------------------------------------------------------------------- |
| Low    |    89,687 | 10,172 | Same result by reading; types and tests confirm it                              |
| Medium |    16,521 |    620 | Moves shared code or swaps an imitation for the real thing; needs its own check |
| High   |        15 |      1 | A second list of infantry weapons with burst fire; ten entries must match first |

Another 34,777 lines were left out of the totals. 21,836 of them are one stored test file holding 36 whole catalog records, of which three numbers per record are read. Most of the others are fields nobody reads in results recorded from the Java version, and the vault sync engine.

## Real bugs

| Place                                                                   | Likely bugs |
| ----------------------------------------------------------------------- | ----------: |
| Unit and equipment data, mostly descriptions that contradict the record |       2,781 |
| Rules engine                                                            |         543 |
| Web app                                                                 |         439 |
| Tools and scripts                                                       |         288 |
| Campaign                                                                |         110 |
| Server                                                                  |         105 |
| Browser tests, desktop, other                                           |         126 |

Treat the first row apart. Those texts mostly come from MegaMek, and only the 'Mech ones are shown to players, in the Fluff tab and in exported files.

### Reproduced, with the most effect on players

**Battles**

- All 11 stock vehicles with vehicle jump jets cannot jump in battle. The editor gives them 4 to 9 jump MP, the battle gives 0.
- In battles with three or more sides, units from the third side on lose weapons, movement and tonnage after recovery on the device.
- Reflective, reactive and fire-resistant battle armor protects no better than ordinary armor (39, 51 and 73 stock squads).
- None of the 57 squads with an ECM suite gets an ECM field.
- A unit killed by a mine partway through a move is left at the end of the move.
- A 'Mech with destroyed sensors may still shoot at buildings.
- Careful Stand, Hull Down and Evade chosen in the movement panel are lost when the move is locked in.
- Watching a battle to its end leaves out the last turn.

**Campaigns**

- Salvage is graded too well: a 'Mech with half its structure gone counts as lightly damaged.
- Monthly contract offers get different ids for the same seed, which changes later contract events.
- A battle started from a campaign with Edge switched off still gives Edge points.
- A refused hire stays in the activity log.
- A force created before the first list has loaded disappears from the list.

**Editor and record sheets**

- Record sheets drop equipment rows without a mark: 64 'Mechs on US paper, 24 on A4.
- One machine gun and one flamer print as two machine guns.
- MRM 20 heat rises with every ammunition bin.
- A Supercharger added from the catalog weighs nothing.
- 33 vehicles with environmental sealing and 23 trailers load without that setting.
- Changing the gyro of a 'Mech with a listed battle value keeps the old value.

**Tools and desktop**

- The local test cache reuses an old pass after the same test fails, and counts a missing report as a pass.
- Imported desktop settings that cannot be saved are reported as imported.
- A changed file with a non-ASCII name skips its checks.

The full register of all 63, with its scripts, is kept outside the repository. Several scripts set a state directly or call one function. Some occur only in rare or not yet reachable cases.

### Found during the cleanup

From reading, not reproduced and not fixed:

- When the left torso is destroyed, the loss of the left arm is reported twice.
- `manipulators.ts` reads a battle claw listed as `Body:LA` as a left arm claw, against its own comment and the Java version.
- A database error while a refused order is logged can keep the refusal from reaching the player.
- The computer player picks physical attacks without knowing that it is prone, its heat or its weapons.
- The `swarm_dismounted` event never gives "target destroyed" as its reason.

The cleanup also turned up about 40 further rules that no test covers, among them kick damage with destroyed actuators, hidden units in the fog view and refused salvage in shared battles. The local work log lists them.

## Decisions of the owner

Answered on 27 December 2026:

- **Reproduced bugs:** all are fixed after the cleanup lands, each with a test that fails first. Fixes that change recorded battles are grouped, so that recordings are redone once.
- **Stored test data:** fields that no test reads go. Compared values stay as recorded.
- **Vault sync engine:** kept, because sharing between devices is still being built. Only its test setup was tidied.
- **`@spec openspec/...` comments:** deleted. The folder they pointed to is gone.
- **Turn flow table on `/gameplay`:** kept.

Still open:

- **Wrong unit texts:** report them to MegaMek or override them here.
- **Seven unused database indexes and the vault tables created on first use:** changing them needs a migration.
- **Features kept although nothing calls them:** share links, folder sharing, replica and rewind preview routes, minefield and ground object actions, unused infantry rules, the import of old battles.

## Cleanup

Done on 27 December 2026. Against `dc1ba41e2d`, 253,561 lines went and 102,716 were added, mostly shared test setup and tests that moved: **150,845 fewer lines**. The count leaves out the audits. It includes about 450 lines from the maintenance work of 26 December.

| Net lines removed     | Program code |       Tests |
| --------------------- | -----------: | ----------: |
| Engine                |       11,428 |      66,193 |
| Server                |        4,298 |      23,134 |
| Web                   |       11,163 |      18,320 |
| Campaign              |        2,590 |       5,071 |
| Browser tests         |            - |       3,018 |
| Tools, desktop, other |        1,806 |       3,824 |
| **Total**             |   **31,285** | **119,560** |

The owner's decisions account for about 27,400 of these lines: 25,000 of stored test data, 1,475 comments that pointed to the removed `openspec` folder, and 930 of repeated vault test setup.

The rest came out above the estimate mainly because copied test setup was longer than counted. Of the 9,312 changes in the cleanup lists, 8,859 were made in full and 89 in part. The other 364 rows were skipped, about 190 of them because the code turned out to be needed or the replacement was no shorter. The rest were waiting for a file in use and were done later.

### What went and what replaced it

| Removed                          | Why                                                                           | Replaced by                                                              |
| -------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Copies of code and test setup    | The same units, games, databases and helpers were written out again and again | One shared helper, table or existing function                            |
| Comments                         | They repeated the code, or cited plans and tickets that no longer exist       | Nothing. Reasons and rules stayed                                        |
| Unused code                      | Nothing calls, exports, loads or configures it                                | Nothing                                                                  |
| Tests that cannot fail           | They compared a value with itself or tested their own imitation               | Nothing, or a check of the real code where it was cheap                  |
| Boilerplate and type workarounds | The type checker already knew                                                 | The plain type                                                           |
| Guards against impossible cases  | An earlier check or the type rules the case out                               | The earlier check                                                        |
| Support for formats nobody uses  | No writer or saved data has the format                                        | Nothing                                                                  |
| Wrappers that do nothing         | They only passed a call on                                                    | A direct call. Test suites kept apart from their test file moved into it |

The largest single cases:

| Lines | Removed                                                       | Replaced by                                     |
| ----: | ------------------------------------------------------------- | ----------------------------------------------- |
| 1,579 | Imitation permission databases in the tests                   | The real repository on an in-memory database    |
|   958 | A file database set up for the encounter deletion tests       | The same in-memory database                     |
|   945 | The old block figure of a 'Mech                               | Nothing. The map draws a flat marker            |
|   938 | Two 'Mechs and a turn sequence repeated in nine heat tests    | One shared set                                  |
|   731 | A table of refused physical attacks, written seven times      | One table                                       |
|   618 | A terrain table that spelled out every default                | One row of defaults plus the exceptions         |
|   430 | A second battle value estimate in the parity tools            | The MegaMek reference alone                     |
|   326 | Editor functions for duplicating aerospace units and vehicles | Nothing. The editor only duplicates BattleMechs |

### How it was checked

Every one of the 85 parts was cleaned by one agent and checked by a second, stronger one, which compared old and new code and planted faults in private copies to see whether the tests still caught them. The checkers put back 30 lost checks and 15 changes in behavior. Among those: a share code opened by its link, a missing armor value recorded as 0, a print rule and old ProtoMech drafts.

| Check                                                       | Result                                                                                                                                                                              |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Same result before and after                                | Thousands of seeded battles, 920 old recordings, 1,252 stored replays and over 1,000 record sheets are identical                                                                    |
| Unit and component tests                                    | 83,267 passed. Two that read Git's file list failed; both pass after one missing entry was added                                                                                    |
| Script tests                                                | 2,159 passed                                                                                                                                                                        |
| Desktop tests                                               | 252 passed, with Electron borrowed from another checkout                                                                                                                            |
| Types, format, production build and the other static checks | Pass                                                                                                                                                                                |
| Lint                                                        | No errors in the committed files                                                                                                                                                    |
| Browser tests, Chromium                                     | 986 of 1,009 passed. 15 of the other 23 failed for want of the miniature files, a valid run number or a free machine, and passed in a complete copy. 8 fail without the cleanup too |

### Failing before and after the cleanup

These eight browser tests fail the same way on the committed version:

- `campaign-journal-two-process-convergence`, `campaign-journal-two-process-privacy` and `campaign-two-device-drive`: the server answers their first campaign with "The campaign cannot be read." The tests are outdated, not the server: their handmade campaigns lack the `options` it requires, and two also lack `id`.
- `home-door-own-mekstation`, host dies mid-turn, with device and with password: the battle resumes and the friend's turn arrives, but the test's own record of sent orders stays empty.
- `finished-battle-roster`, finished volley: one full-name label instead of two.
- `viewport-layout-sweep`, games and settings: the Create Lobby button and the Appearance tab are not found.

### Left alone

- The values that tests compare with the Java version, code that reads old saves, the likely bugs, and everything on hold.
- The turn flow table on `/gameplay`: the README sends players to a page that shows it.
- `useUnitStore`, a thin wrapper with about 107 users: 12 lines saved are not worth it.

## Limits

- Except for the 63 reproduced ones, bugs come from two agents reading the code. Some will turn out to be intended or unreachable.
- The bug count can shift by a few dozen. Some groups hold several wrong facts about one unit, and some of the same facts were never paired.
- 26 test files on fitted miniature bodies did not run: their `.stl` source files are not on this machine.
- Firefox, Safari, the mobile browser project, screenshot comparisons, Windows, macOS, real phones and the hosted checks were not run.

## Sources

Examples: [nxdrop #10](https://github.com/R-Goc/nxdrop/pull/10), [TheTree #670](https://github.com/TrieOH/TheTree/pull/670), [spatio-flux #99](https://github.com/vivarium-collective/spatio-flux/pull/99), [remote-server #1519](https://github.com/arii/remote-server/pull/1519), [KerasHub #3267](https://github.com/keras-team/keras-hub/pull/3267), [mdflow #16](https://github.com/johnlindquist/mdflow/pull/16) and [kyber-weave #802](https://github.com/dpalfery/kyber-weave/pull/802). Background: [Dou et al.](https://arxiv.org/abs/2407.06153) on failures in generated code and [Anthropic's prompting guide](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices) on extra files and abstractions.

The tables of every finding, group and bug are kept outside the repository.
