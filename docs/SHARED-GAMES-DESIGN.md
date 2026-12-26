# Shared games between devices

Status: proposal of 23 December 2026. Step 1 of the [order of work](#order-of-work) is built, and the core of [catching up](#how-it-is-built-so-far) without a network; the rest is not. The owner's words are in [Owner decisions](OWNER-DECISIONS.md#campaign-and-shared-play).

## What it should do

- Any device can start a game. Others join it.
- Every device keeps the whole record of the game and can replay what its player may see.
- All devices agree on what happened, and notice when they do not.
- A device that was away catches up in a moment, from whichever device is there. The one that started the game is only the first place to ask.
- A game master (GM) leads. The GM is not one of the players.
- Players' devices may carry hidden information, but cannot read it until the GM shows it.

## The idea in short

A game is one numbered list of events, as it already is today. The GM's device is the only one that adds to the list. Every device keeps a copy of the list and passes it on. Hidden parts travel in locked boxes; the GM holds the keys and gives a key to a player when that player may see what is inside.

So one device _decides_, but no device is needed to _remember_.

## The record

Each entry holds:

- its number, and a fingerprint of the entry before it, so that nothing can be removed or changed unnoticed;
- the open part, which everyone reads;
- sealed parts, each with a label that names its key but not its contents;
- a fingerprint of the state after the event, so that devices can compare results;
- the signature of the device that wrote it, over the first entry, the number and both fingerprints.

Dice are part of the event, as today. Nobody rolls again during a replay.

The first entry names the game's version, rules, catalog fingerprint, GM and players. A device with other rules is told so before it joins, not after its battle has drifted.

### How it is built

- There is no second list. The proof stands in the same row as the event, in the match database, and is written in the same transaction. The first entry has its own small table, because putting it into the first event would change every replay. _Where:_ `DurableMatchStore.record.ts` and `matchRecord.ts` in `packages/server/src/lib/multiplayer/server/`.
- The record starts when the match leaves its lobby, because the players can change until then.
- A rewind moves the old entries and their proofs aside. The new ones continue from the last entry that stayed.
- After a restart the server checks the record before it opens the match. A match with a missing, moved, changed or added entry stays closed. The server's log and the host's page name the entry; the others read only that the record is damaged. A finished battle with a damaged record stays stored, but gives no result to its campaign. Reaching another state than the recorded one is only logged, because a newer build may keep more about a unit.
- Every signature is checked, not only the last. The chain covers the events, but the fingerprint of a state is covered only by the signature of its own entry.
- Keeping the record costs about half a millisecond for each event, next to the 0.1 to 0.2 ms of saving it. Checking takes about 0.13 ms for each event: 0.4 seconds for a battle of 24 units and 3,300 events. That happens at a restart for running battles, and when a finished co-op battle is read. Most of it is the signatures. Reading only the units that changed keeps the state fingerprint cheap; reading all of them took 6 ms. Measured on 23 December 2026 on a busy machine.
- The rules fingerprint covers the source of `packages/engine`, the catalog fingerprint the files in `public/data`. Both are set when the app is built, so two builds of the same source agree.
- The key belongs to the computer, not to a person. A person's identity key is locked with a password, so a server could not sign with it by itself. It is an Ed25519 key in the match database; Export Data leaves it out and an import keeps the computer's own.
- The state fingerprint today covers what the GM knows, sealed choices included. It must not go to a player as it is: a player could try all choices until the fingerprint fits.
- Whoever can edit the database file can also read the key. The record finds damage and mistakes, not a determined cheat on the GM's own computer.

## Giving an order

1. A player's device signs the order and sends it, directly or through another player.
2. The GM's device checks it with the same engine, rolls, and adds the resulting events.
3. All devices receive the new entries, check number, fingerprint and signature, and apply them.

An order carries its own id, so sending it twice does nothing the second time.

## Hidden information

- Each secret (where a unit is, what it is, a sealed choice) is locked with its own key.
- A unit that is seen and then lost again gets a new key. An old key never opens later news.
- "Reveal" is an ordinary event: the GM adds the key for the players who may now see it. This fits the owner's rule that information appears step by step as things are revealed.
- A key can be given to one player, a side, or everyone.
- After the battle the GM can release all keys. Then everyone can replay the full battle.
- The GM sends one sealed parcel of a fixed size for each phase. Otherwise the number and size of the boxes would tell a player how many hidden units moved.

**What this does not protect.** The GM's device knows everything and is trusted. A player who hands over keys cannot be stopped. That is acceptable among people who know each other. Proofs that work without trusting anyone exist, but they are heavy and still experimental.

## Catching up

A device says how far its list goes and the fingerprint at the end. Any other device sends what is missing. Every entry proves itself, so it does not matter who sent it. When the lists disagree, both devices go back to the last entry they share, and the GM's signature settles which one continues.

### How it is built so far

A friend who joins from their own MekStation keeps the record of every battle of that game. Their server asks the host's home connection for new entries every few seconds, checks each one, and puts the finished battle in their Replay Library. The battle itself is played in the browser, on the host's address. _Where:_ `packages/server/src/lib/server/awayGame/`, `homeDoorRecord.ts` beside it, and `DurableMatchStore.recordExchange.ts`.

Entries go from the host to a friend only. A friend's device does not yet pass its copy on to anybody.

- The entries are checked with the same code that checks a record at a restart, and written all together or not at all. An entry the device already has is compared and skipped.
- The host's home connection names the key it signs with when a friend joins. Their device keeps that key for the game and takes no entry signed by another one. A game that went on under another key is refused until an entry can say so.
- When the host's record no longer continues a friend's copy, because the game master went back, the whole record is taken again from the start. The old copy stays until the new one is here, checked and signed by the same key; then they change places in one step. The host also names the fingerprint of the last entry it may share, so a different history of the same length is noticed. An older host does not name it.
- Hidden parts cannot be locked yet, so while the battle runs a record that hides anything is neither sent nor taken, and the refusal says so: a match with fog of war, or with hidden minefields. Once the battle has ended and is closed, the whole record is passed on. An order that is not shown yet holds back everything from that order on until it is shown. This also keeps back the state fingerprints that cover it.
- It is for a copy nobody on this device is playing, because a running game keeps its own state.

For a long campaign a device can start from a signed snapshot and fetch the older entries later. A replay is only offered for the part a device really holds.

## When the GM's device is gone

- The players keep the record and can replay it. The game waits; nobody can add to it.
- The GM opens the game on another device with a recovery key and takes the record, sealed parts included, from any player.
- The GM can hand the lead to another person with a signed entry.

## A game without a game master

Every shared game has a GM, also when two friends only want a battle; the owner decided this on 23 December 2026. To explore later: an automatic referee on one device that follows the rules, shows its owner no secrets and leads the record. Its owner could still cheat with enough effort.

## How devices find each other

- At home the first device shows a short code and an address. Others type or scan it.
- That device then introduces the others, and they also talk to each other directly.
- Playing over the internet needs an introduction service or a private network, and stays under [Later](OPEN-WORK.md#later).

A browser that opens the game from another computer's plain `http` address has no built-in encryption functions. The locks and signatures therefore need a small JavaScript library that works everywhere, for example the noble libraries. That is a new dependency.

## What exists and what is missing

| Part                                         | Today                                                                              |
| -------------------------------------------- | ---------------------------------------------------------------------------------- |
| Numbered events with dice, exact replay      | Works                                                                              |
| Sending the missing events after a reconnect | Works, only from the server; a peer version exists but is switched off             |
| Deciding what each viewer may see            | Partly built; fog of war is refused because it is not complete                     |
| A replay from an incomplete view             | Missing, and the hardest part                                                      |
| Fingerprint chain and signatures             | Works between two computers with MekStation; a browser alone checks nothing        |
| Comparing two records and catching up        | A friend's MekStation catches up from the host; friends do not help each other yet |
| Sealed parts                                 | Missing                                                                            |
| Comparing states between devices             | A friend's MekStation plays the record and says when its state differs             |
| Joining from another computer                | Built for one battle or one co-op campaign at home, off by default                 |
| GM as a role of its own                      | Works for campaigns; a co-op battle treats the GM as a player                      |

## Order of work

Each step is useful by itself.

1. **One record.** Built. Chain and sign the events, name the version in the first entry, compare states. One computer, no visible change.
2. **Join from another computer at home.** The GM's device answers the local network, only for people with the code. No hidden information yet.
3. **Every device remembers.** Each keeps the record, replays it, and helps others catch up. The game survives a restart of any device.
4. **Views.** Each player's device plays correctly from what it may know. Fog of war opens on this.
5. **Locked boxes.** Sealed parts, keys and reveals. The GM's device can be replaced from the players' copies.
6. **Later, if wanted:** an automatic referee in place of a GM.

Battles from before step 1 stay readable as they are and are never signed afterwards.

### What step 2 needs

- Built: the host can open a second listener for one battle, on one private address, for people with the code. It serves only that battle and closes by itself ten minutes after the end; the app itself still answers only its own computer (`packages/server/src/lib/server/homeDoor.ts`).
- Built: a friend joins a co-op campaign the same way and stays connected for its battles. They get the pages, the battles and the record of that campaign, without the seed of the host's dice (`packages/server/src/lib/server/homeDoorCampaign.ts`).
- Built: a friend's own MekStation keeps the last copy of the campaign, to read while the host's computer is off. The copy is not signed and nothing can be changed in it (`packages/server/src/lib/server/awayGame/campaignCopy.ts`).
- Built: the page of a saved design shares its file with a link, over the same connection and with or without a game. A link gives one file, needs no code, and ends when the host stops sharing, turns the connection off or closes MekStation (`packages/server/src/lib/server/homeDoorDesigns.ts`).
- Built: a friend who comes back with the new code, from the same browser, is the same player with the same seat, also after a restart. Their key stays in the host's match database and is left out of Export Data.
- Built: once a battle has begun, the connection serves only its players, also one whose seat the computer got since; they read along and command nothing. Anybody else, also with the right code, reads that the battle has already started and gets neither the page nor the record. A co-op campaign still takes in anybody with the code (`packages/server/src/lib/server/homeDoorPlayers.ts`).
- Built: a friend's own MekStation receives the first entry, fingerprints and signatures, checks them and keeps the record. A friend who has only a browser plays, but keeps and checks nothing; that would need the small library named above.
- Built: the host's key leads a game and is fixed when a friend's MekStation joins. No screen shows it.
- Built: a battle that stays closed because its record is damaged says so on its page. Its host reads which entry is the first damaged one and can save what came before it as a replay.
- An entry that says "continued by another device or build", and one that says "rewound". Today only the signer changes, and a rewind is kept outside the record. A friend's copy is taken again after a rewind, so this is needed only when a game can move to another device. A game that moves also needs a combat journal from that point on, or its game master cannot rewind it. Until then a copy is stored as a finished match and nobody plays on in it.
- Built: a state fingerprint that covers a sealed choice is sent only after the choice is shown, together with every entry since.
- Sign the players' orders. A browser on plain http needs a package for that, and the host's computer holds the key of a guest who has only a browser.

## Questions for the owner

Answered on 23 December 2026: every shared game needs a GM. An automatic referee in place of one is not built now, but may be explored later.

Answered on 24 December 2026:

1. All secrets are released after a battle.
2. If the GM's device disappears, the game waits. It goes on when the GM is back, hands the lead to somebody else, or opens the game on another device.

How hidden information is revealed is in [Owner decisions](OWNER-DECISIONS.md#campaign-and-shared-play).
