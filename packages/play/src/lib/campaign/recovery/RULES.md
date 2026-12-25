# Between Solo missions

## Player guide

1. Save a supported custom BattleMech in the editor. Reopen it from the library and use the Solo campaign wizard to add it to a company. The company keeps that revision even if you later change the library copy.
2. Review and launch a deployment. Play against the AI or simulate the remaining turns. Choose **Apply Battle Result** and return to the campaign.
3. Check the roster and **Between missions**. If the machine can deploy, you may take its current condition into the next mission. Select a recovery order to review the price, date, stock, effects and readiness. Confirm only the work you want. Each order advances the company clock and replaces the contract offers.
4. If a pilot is wounded, compare rest with clinic care. With fatigue on, rest is also offered while somebody is tired. For a fit pilot, simulator practice earns campaign XP. To improve Gunnery or Piloting, confirm the skill purchase separately. A lower combat rating is better.
5. Review the new offers and deploy again. The next opening uses the latest saved condition and pilot. Both settled battles remain available from the campaign history.

**Campaign Options** on the desk changes the [medical system and fatigue](../../../../../server/src/lib/campaign/authority/soloOptions.ts) between missions. Nothing else can be changed there. A change spends no time or money and rewrites no pilot: stored injuries, recovery counters and fatigue are read under the new options from the next day.

An open deployment hides the orders and the options. Cancel an unlaunched review or finish and settle the mission first. If the server reply is lost, retry the same selection or reload and check the ledger. Choosing a fresh quote after a successful order places a new order.

## Prices and time

These are local Solo rules for campaign supplies and paid practice. Replacement parts and rounds cost their equipment catalog price; the other prices are provisional and make no claim of tabletop, MegaMek or MekHQ price parity.

| Order               |                          C-bills | Elapsed campaign time                                                                                 |
| ------------------- | -------------------------------: | ----------------------------------------------------------------------------------------------------- |
| Armor               |          625 per point purchased | Workshop time                                                                                         |
| Structure           |        1,250 per point purchased | Workshop time                                                                                         |
| Component           |       Catalog price, else 10,000 | Workshop time                                                                                         |
| Reload              |    Bin price per round, else 100 | Workshop time                                                                                         |
| Rest                |                                0 | One day, until a listed pilot recovers, to the next Monday when tired, or until a bought unit arrives |
| Clinic              |                    1,000 per day | One day per wound, minimum one day, available only when faster than rest                              |
| Practice            |                    1,000 per day | One day or enough whole days to reach the next unaffordable skill                                     |
| Gunnery or Piloting | 1,000 plus the shown campaign XP | One day per rating improvement                                                                        |

[Supply prices](../repair/supplyPrice.ts), shared with orders in other campaigns, apply after reserved parts and stock on hand. The [workshop](soloWorkshop.ts) respects the repair and ammunition payment switches. It multiplies each purchased part quantity by its rate, the acquisition multiplier and the campaign's [Clan and mixed technology prices](../../../../../engine/src/lib/finances/equipmentPrice.ts), rounding each line to whole C-bills. A part the equipment catalog knows costs the Clan price when the catalog lists it as Clan. Armor, structure, ammunition and parts the catalog does not know follow the unit's own technology. On a mixed technology unit every part also costs the mixed price. No labor surcharge applies. For example, repairing twelve armor points with four in stock buys eight points for 5,000 C-bills at the default multiplier.

[Ticket validation](soloWorkshopTargets.ts) checks outstanding work against the assigned construction, current deficit, quantities, slots and parts. Full service covers one unit. Individual work covers the selected location, named component group or ammunition bin. The [repair processor](../processors/repairProgressProcessor.ts) works one shift per day on just those tickets. A partial final shift takes a day. A platoon or squad orders [replacements for lost troopers](../repair/RULES.md#lost-troopers) the same way. Matched stock is already committed. Other orders stay open. Destroyed machines cannot be rebuilt here.

[Pilot orders](soloPilotRecovery.ts) use the campaign's vocational award for each paid practice day. Practice raises spendable and earned campaign XP. Training spends only the spendable balance. Skill cost uses the catalog target number minus the current vault rating, the [skill and trait calculation](../progression/skillCostTraits.ts) and the campaign multiplier, rounded with a one XP minimum. The vault combat rating improves by one and vault career XP is unchanged. An unresolved healable injury still needs the medical system. Permanent injury records survive recovery. The service never returns casualties or departed pilots to duty.

## What is saved

The [planner](../../../../../server/src/lib/campaign/recovery/planSoloRecovery.ts) advances calendar days, cools roster machines, applies passive rest to eligible pilots at the campaign's healing speed (injuries one after another, or all at once under Advanced Medical, with no dice), takes [each Monday's fatigue recovery](../fatigue/fatigue.ts) off, checks projected readiness and expires old recent outcomes under the [existing retention rule](../appliedOutcomes.ts). It preserves original mission receipts and processed battle IDs. Under Alternate Medical no injury heals without a roll, so the clinic, which promises a day, is refused (see below). This clock covers the selected work and passive effects. It does not run procurement. The [hiring](../markets/soloPersonnelMarket.ts) and [unit](../markets/soloUnitMarket.ts) markets move with the days. The other steps are described below.

Each day also costs what a day in any campaign costs: pay, the daily maintenance charge and loan repayment, by the same [daily cost](../processors/dailyCostsProcessor.ts) and [payroll](../processors/financialProcessor.ts) steps and under the same payment switches. Role-based pay, overhead, housing and taxes fall on the first of the month. The quote shows them as **Pay and upkeep**, apart from the order's price, and only the price can make an order unaffordable. Every charge carries its own date, so a day is paid once. Campaigns created before this (`soloDailyCosts` absent) spend their days free of charge.

In campaigns with `soloDayChecks`, set for new Solo campaigns, the days also run [three checks](soloDayChecks.ts) with the processors any campaign day uses, under the campaign's own options and in the pipeline's order: turnover, maintenance and calendar events (holidays and Gray Monday). The quote names each with its dates and no result, and accepting the order runs them day by day. Turnover payouts are charged on top of the quoted price and upkeep, so the balance can end lower than quoted. The quoted pay is charged as it stands, also for someone who leaves during those days. What happened is kept on the order's receipt as `notes` and shown under **Between missions**; a retry rolls nothing. A unit that was not ready for battle and is being ordered is in the workshop and is not checked; a ready unit is checked, and damage lands on top of the order's result. No Solo preset turns maintenance checks on. Older campaigns roll nothing.

In campaigns with `soloDayCare`, set for new Solo campaigns, those days also run two steps of an ordinary day. While a hired doctor or medic is fit and somebody is wounded, the [healing processor](../processors/healingProcessor.ts) gives that day's care under the campaign's [medical options](../healingProcessing.ts) and dice stream; on other days the wounded rest as above. The clinic's patient takes no doctor's bed. The quote names the doctor without rolling and says the checks may shorten or lengthen the quoted recovery, and the receipt says who treated, who returned, what the doctor earned and how long the others still have. [Captured people](../prisoners/captives.ts) come home when their contract ended in success or a partial result, and then rest like anybody else. Older campaigns get neither.

Under [Alternate Medical](../medical/alternateMedical.ts) the same healing processor runs on every day of an order, because it alone heals: a check for each injury every day with a doctor, on Mondays without one. The quote says that checks will be rolled and promises no recovery date. The dice come from the campaign seed and the day, never from the order, so neither planning again, choosing another order nor splitting a week into days changes a roll. Campaigns without `soloDayCare` cannot choose it, and the server refuses it for them.

The same days run [captured people's day](../processors/randomEventsProcessor.ts) (`processHeldPeople`), on both sides: a doctor's care for prisoners, the ransom offer the end of a contract brings, and new bondsmen. An offer that arrives during an order is repeated on the first of a month instead of lapsing, because the player has not seen it yet; one that was open before the order lapses as usual, and the quote says so. Monthly offers, prisoner events and the choice about too many prisoners need a running contract, so none comes up here.

Left out of these days: contract expiry, morale and events. A finished battle closes its Solo contract, so none is left running between missions.

## Captured people

The desk shows [our people in enemy hands and the prisoners](../prisoners/heldPeople.ts) and saves [the choices any campaign has](../prisoners/choices.ts): buy somebody back once their contract is over, pay or accept a ransom, release, recruit, or take a bondsman into service. Older campaigns have this too. [The service](../../../../../server/src/lib/campaign/authority/soloHeldPeople.ts) works out every amount, and a retry writes nothing.

The [workspace service](../../../../../server/src/lib/campaign/authority/soloRecovery.ts) authorizes one current quote and records the expense at completion. A unique expense row, including for free rest, is the retry receipt. A failed transaction rolls back stock, clock, condition, balance, roster, vault skills and the journal checkpoint together. [Two missions](../../../../../server/src/lib/campaign/battle/__tests__/soloCustomRedeployment.test.ts), [field care](../../../../../server/src/lib/campaign/battle/__tests__/soloFieldCare.test.ts) and [transaction failures](../../../../../server/src/lib/campaign/authority/__tests__/soloRecoverySafety.test.ts) exercise the saved result.

## Buying a unit

New Solo campaigns have the unit market their preset gives, with a first set of offers on the start date; the days of an order replace it on each first of the month. The offers are saved, so looking at the desk rolls nothing. A campaign saved with `unitMarketMethod: 'none'` keeps it off and shows no market.

[Buying](../../../../../server/src/lib/campaign/authority/soloUnitPurchase.ts) names only the offer. Price, refusals, swindles and transit days are `purchaseUnit`'s ([market rules](../markets/RULES.md)). The payment, the offer, the design copy, the unit's limits, its roster row and its force membership are saved together, and a retry writes nothing. A bought unit has no pilot until one is assigned.

A unit on its way joins on its day during an order: that day's checks, pay and upkeep include it. The quote says when it arrives, and resting until then is offered.

## Selling a unit

The desk sells a unit at the [sale price](../markets/unitSale.ts) of any campaign, worked out on the server from the design it keeps for the unit. [The service](../../../../../server/src/lib/campaign/authority/soloUnitSale.ts) refuses a price other than the current one. The unit leaves with its limits, condition and repair orders; its crew stays without a unit. When the employer offers money for a wreck, the desk asks for the choice first, by the [battle loss rules](../contracts/battleLossCompensation.ts).
