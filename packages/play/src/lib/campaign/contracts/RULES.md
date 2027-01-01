# Contract lifecycle rules

`ContractLifecycleRules.ts` owns the version axis and the saved lifecycle shape.
Absent and 1 mean the old rules: the first battle, or the end date, closes the
contract and pays it. Versions 2 and 3 are staged contracts, and version 3 also
waits for the company ("The start"). Accepting an offer stamps version 3 on it
(`newContractRules`), on the server and in the browser. A contract signed earlier
keeps the rules it was signed under. Never compare version numbers in
consumers; ask `hasContractLifecycleRule`. An unknown newer version is kept as
it is and no build that does not know it acts on it.

## The start

`contractArrival.ts`, after MekHQ e7adc2c6f (ContractAutomation.java:117-122,
CampaignNewDayManager.java:2230-2258).

- **Signing** sets the start to today plus the days of travel from where the
  company is, whether or not it sets off, and the end to the full length after
  that (`signedContract`). The offer and the card say both before and after.
- **Before the start** the contract does nothing: `selectActiveContracts` leaves
  it out, so there is no battle, installment, morale check, event or rental, and
  no share of parts or housing. Battles are refused by the launch page and the
  server (`unstartedContractRefusal`). It already counts for the journey:
  transport share, command circuit and open systems (`selectSignedContracts`).
- **Not there in time**: the day before a contract would run without the company,
  both dates move to the day it can be there, with a line in the log. A start
  still ahead stays, or it would run away while a ship recharges. A contract
  whose end has come keeps its dates.
- **Leaving a running contract** is the same case, as in MekHQ: it starts over for
  its full length once the company is back. The star map warns before the journey.
  What was paid stays paid and is not paid again.
- **No way there** (own rule): the start is looked at again every 30 days.
- A contract signed under version 1 or 2 keeps its dates and its battles wherever
  the company is. Solo operations have no journeys and are not touched.

## A staged contract

- **Battles** only add a result to the contract, once per match. A weekly battle
  scores by the first result counted: a hosted match that ends after the battle
  was decided alone adds an `unscored` one (`applyContractDelta`). It stays
  active, and each battle gets its own encounter and shared match
  (`contractBattleIds`).
- **Monthly payments** are floor(base/N) C-bills for months 1 to N-1 of the
  original term; the settlement pays the remainder. A contract month is 30 days
  (`contractLengthToDays`). `advanceContract` pays an installment once: the
  contract's record and the ledger each prove it. If only the ledger has it, the
  record catches up. If only the record has it, it is not paid again and the
  settlement warns.
- **The end** is the saved end date. A victory scores +2 and a defeat -2. Zero
  or more is a success. A routed enemy is always a success. `completeContract` settles once and waits for battles that are not
  yet recorded.
- **Weekly battles** are kept in `contract.battles` (`contractBattles.ts`). The
  list exists only on a contract signed while the option was on, or one that was
  offered a battle later; without it nothing below applies. On Mondays
  `scenarioGenerationProcessor` may offer each force one battle, by its role; a
  force sent to one contract meets only that enemy, and none finds a company on
  the road. A
  battle can be fought on the seven days after it is offered. Declining it or letting it pass is a
  refused engagement if it is a turning point: -2, like a defeat, and it counts
  towards enemy morale. A
  result that arrives later still replaces the refusal, for a battle let pass
  while it was played. After the player declined it, only a hosted co-op result
  does (`wasDecidedOtherwise`). A battle is fought in one encounter: launched
  again with other units, pilots or designs it gets another, and the save that
  links it keeps the old id in `replacedEncounterIds` (`linkBattleEncounter`).
  The server starts nothing in a replaced encounter (`readEncounterRules`), a
  battle begun in one ends without a result, as when it is settled, and no
  engagement of the player's own reuses it. In a co-op session a battle has one
  open match (`coopBattleMatches.ts`). The id of a hosted match follows how many
  battles the contract counts, so the server also looks for the battle itself:
  until its result is counted, only the request that started it gets that match
  again, and once a result is counted or waits it cannot be launched. The
  engagements of the player's own on a contract count as one battle here: the
  next one starts after the last is counted. Another battle of the contract can
  start once any result has been counted since the last launch; until then both
  would have the same id. A match closed without a result, or one whose result
  was withdrawn, leaves the battle free. A weekly battle begun in single-player
  is not launched in a session (`COOP_MISSION_BATTLE_BEGUN_ALONE`), because both
  games would count. It is free again when that game is on the campaign without
  deciding the battle, or when the battle gets another encounter, launched
  alone after the session has ended. An engagement of the player's own begun
  alone holds nothing up: each of those is a fight of its own. The session's
  list of battles (`coopBattlesRoute.ts`) looks for them the same way: its
  members find every battle that is being fought, or whose result still waits,
  once, however many the contract counted since and also after the contract
  ended. A result the server could not count is recorded by the host's page under
  its own match id, never as the mission's current battle, and one the game
  master withdrew is not counted there either. A contract that ends without any battle fought is a partial success at
  best. MekHQ would call it a success; full pay for no fighting is what the
  option is there to end.
- **The enemy** is sized at launch: the saved percentage of the units that
  start on the map, or of the battle's own lance when those of its units that are
  fit to fight are worth more, sent or not (`forceToAnswer`). Units that arrive
  later never make the enemy stronger, and none of the enemy comes late because
  of them. That is MekHQ's rule: it builds the enemy for the force on the map
  before any reinforcement rolls (`StratConDeploymentWizard.commit`), and there
  the whole lance always counts. It also asks a support point for every force
  sent, more for a better roll; there are none here, so reinforcements cost
  nothing. The enemy (`selectBattleOpponents`) comes from its faction's table
  where there is one, at the contract's equipment rating. The percentage is the
  difficulty option times 85 to 120%, plus 5 points
  for each level of enemy morale (our own rule). The enemy stops adding
  units at 95% of that strength and may have twice as many units as the
  player (`largestEnemy`, our own rule; MekHQ adds lances until the
  strength is met). The troops in its vehicles count toward both, and start
  inside (`enemyTroops.ts`). A mission with more than eight player units gets a larger map
  (`missionMapRadius`).
- **Reinforcements** (`../encounter/missionArrivals.ts`): a force from outside
  the battle's company rolls once, when the player launches. Until then the page
  shows only the chances. The result is saved on the battle
  (`IContractBattle.reinforcements`) before anything else happens, and the
  dice belong to the battle and the force, so leaving, reloading or launching
  again never rolls anew. Units that were sent stay with the battle, and a force
  turned back cannot be sent to it again. Settling the battle without playing it
  follows the same results and rolls nothing. A battle launched before results were
  saved keeps the arrivals it had; nothing is written into it.
  When every force sent is turned back the battle stays open for others until
  its last day. Only declining it or letting that day pass refuses it.
- **Reinforcements in co-op** follow the same rules, but only in a battle for
  which the host chose "Other Forces Arrive Later" on the launch page. Otherwise
  everybody sent starts on the map and counts, since a player whose only force is
  late or turned back has to wait; the page names those players, with the chance,
  before anybody rolls. The server rolls on the host's first launch, under the
  lock that saves results, and the next launch opens the battle
  (`coopReinforcementRoll.ts`). Once a force has rolled, the choice stands. A
  force that is turned back or caught leaves its player in Command HQ, and a
  caught one fights its own battle with nobody else. A campaign whose log the
  server does not keep has to let everybody start on the map.
- **An intercepted force** (`interception.ts`): a force that rolled late can be
  caught. The chance is 20% plus the enemy's morale: -10 critical, -5 weakened,
  +5 advancing, +20 dominating, +50 overwhelming, and never when routed. The
  morale points are MekHQ's (`calculateScenarioOdds`); the 20% is our own number
  (`INTERCEPTION_CHANCE`), since MekHQ takes the odds of the sector there. The
  force's commander rolls 2d6 against 9 less their Tactics, or 12 without the
  skill. Success: the force is late after all and, with fatigue on, everyone
  aboard gains the fatigue of a battle. Failure: it fights a battle of its own
  that day, with only the units sent, against an enemy as strong as they are.
  Without a commander the force turns back, as in MekHQ.
  Crippling 33% wins, for either side; in MekHQ the third counts for the player
  only. The enemy keeps the field even when beaten, so there is no salvage, no
  prisoner and no way to recover a wreck. It counts against the contract when
  refused if the battle it was on its way to does. Once it is won, its units may
  join that battle, while it is open, without another roll. This is read from the
  result of the won battle, so a corrected result changes it too.
- **The employer's units** (`employerAllies.ts`) are drawn when a mercenary
  company is offered a battle and saved with it: one 'Mech under House command, two under
  Integrated, medium ones, or light ones for a force on patrol or in training.
  On an airless world none comes that would die there (`needsAir`).
  The computer plays them, in a co-op mission the server; they have no owner
  there. They do not count towards the enemy's strength, and
  nothing that happens to them reaches the roster, the pay or the salvage. Each one
  destroyed takes 1 from the contract's score (`destroyedAllies`). In a
  breakthrough they count among the units that must leave the map.
- **An engagement of the player's own** can still be launched while no battle is
  open, and counts like any other. Nothing limits how many are fought in a day.
  An unreadable contract offers neither a battle nor an engagement. Check the
  rules at launch and again before storing reinforcement rolls or the encounter
  link. If a newer copy has made the contract unreadable, withdraw the prepared
  encounter and leave the new contract untouched.
- **A convoy to interdict** (`convoyInterdiction.ts`) is ordered by the player
  where an engagement of their own can be launched, on a contract with weekly
  battles. It is then a battle like the others, against an enemy sized
  like theirs and four Flatbed Trucks on top, and is won once three trucks
  are destroyed. Two that leave over the far edge lose it. Both sides start on
  opposite edges, as in MekHQ, and a road crosses the map. There is no turn
  limit, calling it off costs nothing, and ordering it again on the same day
  brings the same battle. MekHQ e7adc2c starts it only by the player's order too
  (`StratConRulesManager.startInterdictionScenario`).
- **The site** (`../scenario/battleSite.ts`, option Planet Maps): every battle that
  is offered keeps the place of its planet it is fought at, a map number and the
  version of the map generator. They come from a stream of the battle's own, so
  the option moves no other draw. The site's heat replaces the planet's in the
  battle's conditions and in the limits of its weather; air and gravity stay the
  planet's. A site is never drawn again: ordering a convoy again keeps it, also
  after an update. A force caught on its way fights in hills of the same climate,
  latitude and heat. A stored site that cannot be read is dropped with a line in
  the log (`missionSerialization.ts`), and the battle has the ground of a preset,
  as over an asteroid belt.
- **Another climate** (`../scenario/battleOnGround.ts`): the host of a co-op campaign
  may fight at the site in another climate its planet has, with the same landform,
  water and settlement. Ground, heat and weather change together, for the launch
  page and the launch alike. The offer in the campaign stays as it is.
- **Enemy morale** is checked on the 1st of the month
  (`contractMoraleProcessor.ts`). A rout ends the contract the next day with the
  whole payment. On garrison work the contract stays and the enemy returns after
  one to three months with reinforcements.
- **The enemy's skill** (`enemySkill.ts`) is rated when an offer is made, from the
  enemy's faction, the year, the work and the world, without dice. A Green or
  worse enemy breaks more easily and an Elite one less; minor powers, rebels,
  pirates and mercenaries break more easily, Clans less. A contract from before
  keeps 0. A follow-up keeps the skill of the contract it came from.
- **The enemy's equipment** (same file) is rated with it, F to A\*, except that
  attacking adds nothing and a Clan has no floor. A better rating draws newer and
  rarer designs, not a stronger force: that is still sized by Battle Value. A
  contract from before meets an ordinary force: C, or a Clan's front line.

Solo operations close after one battle and keep the old rules.

- **Ending early** (`endContract`) is a breach. Payments already received stay,
  nothing more is paid, and standing falls. It is final, and refused while a
  battle result of the contract waits to be applied.
- **Gravity, air and temperature** of a battle are the planet's (`contractPlanetConditions`),
  set when the battle is offered; one already offered keeps what it has. A unit
  that would die in that air, heat or cold cannot be sent (`airRefusal`). The offer and the
  solo campaign's deployment form show them too (`contractPlanet`).
- **Monthly events** (`contractEventsProcessor.ts`) come on the 1st, on contracts
  with weekly battles whose enemy is not routed. Each kind in
  `contractEvents.ts` has a 5% chance. The list is our own: MekHQ at the pin has
  none. A bonus or cut is a share of one month's base pay, in its own ledger
  entry; the settlement does not count it.
- **Prisoners** (`../prisoners/`) come from won contract battles. A contract that
  ends brings a ransom offer for the ones it took. It also closes the enemy's
  monthly offer for ours (`openCaptiveOffer`), as in MekHQ, where that offer is
  answered at once: from then on there is only the plain price.
- **Standing** (`../factionStanding/contractStanding.ts`) moves once for each
  contract, whichever way it ends.
- **Terms** (`contractTerms.ts`) are kept in `contract.terms`: pay, repair
  support, transport, salvage and command rights each stand on a step from 1 to
  17 of MekHQ's table. An offer is rolled; pay always starts at the full amount.
  The company may give up four steps on at most two terms, and two steps buy one
  raise, twice at most. One administrator may haggle once for each offer. A
  contract without `terms` keeps the salvage it was signed with.
  - **Reputation** (`../reputation/companyReputation.ts`) pays for raises before
    steps do: one for each point above 0, two at most, each on another term
    (ContractNegotiationDialog.java:231-233, :1045-1065). The points are not
    used up. MekHQ allows one raise for each term in all; here the raises paid
    with steps may still go to one term. The option `reputationInBargaining` is
    on in new campaigns and off in a save without it.
  - The score is never saved. It is MekHQ's default system
    (ChaosReputation.java), read from finished contracts, loans, noticed
    executions and hire dates. A finished contract without a known result or
    date counts for nothing, and the dashboard says so.
  - Each term of an offer is non-negotiable one time in four
    (AbstractContractGeneration.java:671-682): it can be neither raised nor
    lowered, and haggling does not move it. The one attempt can go to an
    exception instead: each step won frees a locked term, each step lost locks
    another. The option `useNonNegotiableTerms`, on by default, turns locks off
    for new offers.
  - The campaign's contract multipliers (`contractPayOptions.ts`) are saved
    with the terms when a market offer is made. Support, battle loss and
    salvage are read from the campaign again when used, so a change counts for
    running contracts; money already paid or offered stays. Pay and transport
    keep what the offer had, as MekHQ's amounts saved with the contract do. No
    share goes above 100%. Bargaining still counts steps.
  - The base pay (`contractBase.ts`) is a monthly rate for the kind of work, or
    by the campaign's choice a month of salaries or a share of what its combat
    units cost, as in MekHQ (Accountant.java:1038-1113). It is worked out when
    the offer is made. A company with nothing to count is offered no pay, as in
    MekHQ.
  - A lost unit is paid at its new price or, by the campaign's choice, at what
    it would have sold for before the battle.
  - Repair support is taken off the price of parts an open repair lacks, never
    of spares, and transport off a journey to the contract's system
    (`employerSupport.ts`), unless the offer was made under Real Journey Costs. MekHQ pays its support on repair costs; repairs here
    cost parts instead.
  - **Real Journey Costs** (option `realJourneyCosts`, off by default and in a
    save without it). A journey then costs what MekHQ asks for the ships that
    carry every unit and person (`starmap/journeyPrice.ts`), without cargo. An
    offer made under it saves `terms.journeyPay`: 500,000 C-bills a jump times
    the company's scale (`companyScale.ts`), doubled from a hiring hall. The
    share the transport term gives of it is paid once, at signing, whatever the
    journey costs (`journeyPay.ts`; MekHQ AbstractContractDeterminationPay.java
    :190-216). It stands in the ledger, not in `paymentTerms`, which the
    settlement pays. An offer without the field keeps the old price and share,
    also after the option is switched on, and one with it keeps the real price
    after the option is off (`isRealJourneyTo`). A journey to a system without a
    contract costs what the option says that day.
  - From step 9, support also offers part of a lost unit's purchase price (10,
    20, 30, 40, 50, 75 and then 100%) from the contract of that battle, once per
    match and unit (`battleLossCompensation.ts`). Only a unit beyond repair
    counts (`../repair/RULES.md`): a recovered wreck is repaired instead. A
    lost unit with no price is reported in the day's events.
  - The employer takes the wreck it pays for, so the player chooses (own rule,
    24 December 2026). The offer is saved in `battleLossOffers` and waits as
    long as the player likes. Take the Money pays once and the wreck leaves the
    roster; its pilot stays. Keep the Wreck pays nothing, and the wreck counts
    as recovered: it can be repaired unless its frame is gone, or sold. Until
    then it is not repaired, refitted or sold. In co-op the host chooses. Older
    saves paid at once and left the wreck: the money stays, and that wreck can
    no longer be sold or refitted.
  - Exchange salvage (step 3) pays the share in cash and leaves the wrecks.
  - Command rights decide which weekly battles count as lost when refused
    (`turningPoint`). A battle that is fought always counts.
- **Employer** (`contractSides.ts`): any faction of the date with systems
  within 800 light-years of the company, weighted by how many, and the guests in
  its space by their share (`RandomFactionGenerator.java:343-400`). Pirates,
  independent worlds and other aggregates hire nobody. A mercenary company hears
  only from factions that hire mercenaries. Kell Hounds and Wolf's Dragoons keep
  a share of their own where a Great House is in reach (own rule). With nobody
  in reach, the closest faction offers (own rule).
- **Enemy** (`contractSides.ts`), by the diplomacy of the date and the type of
  work (`EnemySelectionProfile.java`, `ContractObjectiveType.java:43-131`): a war
  counts four times, with at least 10, a rival twice, Word of Blake twice in the
  Jihad, and ComStar rarely fights a Clan. Allies, neutrals and the employer are
  left out, except in a civil war. Pirate hunts go against pirates (the Bandit
  Caste for a Clan), riot duty against rebels, cadre duty against either.
  Planetary assault and relief duty go against a war partner, guerrilla warfare
  against the one holding what was the employer's ten years ago. With nobody to
  fight, rebels. No mercenary command is put in an enemy's place, as MekHQ
  sometimes does. A campaign dated before 2755 keeps the ten older factions, with
  no diplomacy and nobody else.
- **Names** (`../../starmap/factionNames.ts`): contracts and standings keep a
  name. Ten older names stand for their codes (Davion and Steiner both for the
  Federated Commonwealth); every other faction keeps its name in the data.
- **Where** (`contractLocation.ts`): an offer's system lies on the border of
  employer and enemy, after MekHQ (`MissionTargetFinder.java:119-190`). On
  garrison types the enemy attacks, otherwise the company does. It needs the
  star map and takes one random number. Saved contracts keep their system.
- **Follow-up** (`followUpContract.ts`, own rule, 24 December 2026): a
  contract that ends as a success leads, half the time, to another offer of the
  same employer. The day step and the battle step both call `offerFollowUp`; a
  partial success, a failure and a breach lead to none, and neither does a
  campaign whose contract market is off.
  - It is other work of the same group, in the same system, against the same
    enemy unless the work decides that (`fixedEnemy`). The pay is 10% more for
    each month, because the length differs with the work. Terms are rolled and
    can be bargained over as for any offer.
  - The dice are keyed by the contract, so every device rolls the same and no
    other offer moves. `followUpOf` names the contract it came from.
  - It outlasts one monthly refresh, starting then with the new offers, because
    a contract can end the day before. The Solo desk lists it after the three
    offers of the next round only.
- **Signing** costs regard with the faction the contract is against
  (`standingsAfterAccept`), in the browser and on the server.

Not built: prisoners after a rout and victory-point targets.

## Money

Financial operations reject cents at or above 2^50: the existing Money owner
converts through C-bills at every addition, so this conservative boundary keeps
its rounding error below half a cent. A valid saved integer does not prove that
an amount is safe for that arithmetic. The settlement subtracts the larger of
the recorded and the ledger's credited cents.
