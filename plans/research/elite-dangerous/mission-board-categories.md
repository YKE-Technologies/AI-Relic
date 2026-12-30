# Mission Board Categories and Mission Shapes

**Source:** research captured from Dylan reading the in-game Elite Dangerous mission board menus, 2026-12-28. Journal counts come from Dylan's own journals (`MissionAccepted` events) as of the same date.

**Status in AI-Relic:** none of this exists in code yet. The parser stores each mission's raw `Name` string (for example `Mission_Courier_Expansion`) and nothing maps names to categories. Plan 76 does not define categories either.

## Mission board categories (in-game)

| Category | Notes |
| --- | --- |
| All | Filter view that shows everything. Not a true category. |
| Combat | |
| Transportation | See mission shapes below. |
| Freelance | |
| Infiltration | |
| Support | |
| Thargoid | Dylan's observation: rarely appears as an active board category. |

## Transportation mission shapes (as described by Dylan)

- **Delivery:** a fixed quantity of a commodity, picked up from a named source and delivered to a destination outside the system.
- **Source and Return:** collect the commodity from any port, then return it to the station that gave the mission.

## Mission types seen in Dylan's journals

| Journal `Name` (with `_name` suffix stripped) | Count | Plain meaning |
| --- | --- | --- |
| `Mission_AltruismCredits` | 50 | Altruism credit donations |
| `Mission_Courier_Expansion` | 17 | Courier (data delivery), Expansion state variant |
| `Mission_Collect` | 6 | Collect / source-and-return style |
| `Mission_Delivery` | 3 | Commodity delivery |

## Mapping notes

- The board categories are the game's UI grouping. Journals do not emit a category field, only the mission `Name`.
- Any future category map would be keyed on the start of the `Name` string and needs an "Other" bucket, since Frontier publishes no complete list.
- Related: `plans/research/elite-dangerous/bgs-credit-strategies-and-wing-mining-missions.md` (Section 1, mission types and credit returns), `plans/backlog/76-dedicated-missions-tab.md`.
## Roleplay-flavored mission titles

- **Observation (Dylan, 2026-12-28):** some missions carry roleplay context in the title itself, tying the job to the faction's current state (for example a civil war). Dylan notes these exist but most commanders ignore the flavor because of the galaxy's scale.
- **Example accepted 2026-12-28:** "Take 5,724 Units of Non-Lethal Weapons in Support of the Current Civil War".
  - Commodity: Non-Lethal Weapons. Quantity: 5,724 units.
  - Board category: Transportation. Shape: Delivery.
  - Context: civil unrest / civil war flavor in the title.
  - Dylan accepted it and collected the commodity from the mission depot.
- **Journal check (done 7:20 PM EST, 2026-12-28):** `Journal.2026-12-28T180854.01.log` line 329, `MissionAccepted` at 2026-12-29T00:18:04Z, MissionID 1075039614.
  - `Name`: `Mission_DeliveryWing_CivilWar`. The civil-war context is encoded in the raw name as a `_CivilWar` suffix, and `Wing` marks it as a wing mission. So a category grouping keyed on `Name` can tag it without reading the title.
  - `LocalisedName`: "Take 5724 units of Non-Lethal Weapons in support of the current civil war" (the journal writes 5724 without a comma, in sentence case).
  - Other fields: Faction Xenological Protection Agency, TargetFaction Dukes of Belevnis, destination Kozin Depot in Belevnis, Reward 13,997,279 Cr, Influence +, Reputation +, Expiry 2026-12-30T00:10:31Z.
  - Depot collection: line 330, `CargoDepot` with UpdateType Collect, 584 of 5,724 collected, same MissionID.
  - AI-Relic stores `Name` and `LocalisedName` as-is (trimmed only) in `pilot_missions`, and `CargoDepot` updates that mission's cargo progress by MissionID (`src-tauri/src/journal/bgs_missions.rs`).
## Hypothesis under live test: civil-war deliveries and BGS state (UNVERIFIED)

- **Hypothesis (Dylan, 2026-12-28, refined 7:23 PM EST):** mission commodity deliveries to a system in civil war DO affect the target minor faction's BGS standing in the conflict, but the effect is tiny compared with combat, so it is effectively undetectable in normal play. That is why existing research labels them as having no impact: the effect is masked, not zero.
  - Dylan's reasoning: if 5 commanders repeatedly delivered these missions to a civil-war system with no other BGS activity there, the cumulative effect would push the target faction over the threshold and win conflict days at the daily tick. Combat simply outweighs it.
- **Status:** unverified. It conflicts with the saved research below, which states trade and donations do not count in War / Civil War. Telling "negligible" apart from "zero" needs a case with little or no combat, such as a quiet system or a day with no combat zone activity, where mission deliveries are the only input.
- **Live test:** Dylan is flying the `Mission_DeliveryWing_CivilWar` mission above (MissionID 1075039614): 5,724 units of Non-Lethal Weapons, TargetFaction Dukes of Belevnis, destination Kozin Depot in Belevnis, reward ~14M Cr. At the time of writing he was six jumps from arrival.
- **To verify after delivery:**
  - Record the BGS state of Dukes of Belevnis in Belevnis (state, influence, conflict status and days won if shown) before and after delivery, from the journal (`FSDJump` / `Location` `Factions` and `Conflicts` blocks) and the `MissionCompleted` `FactionEffects`.
  - Note the tick timing: BGS changes normally show after the daily tick, not instantly.
  - Cross-reference with `docs/BGS_AND_TRAILBLAZERS.md` and `plans/research/elite-dangerous/bgs-credit-strategies-and-wing-mining-missions.md`.
- **Existing saved research to test against:**
  - `bgs-credit-strategies-and-wing-mining-missions.md` line 162 says War / Civil War is decided by combat, and that trade, donations and exploration do not count (source: SINC).
  - Line 184 says conflicts move one asset from loser to winner.
  - `docs/BGS_AND_TRAILBLAZERS.md` line 44 says a conflict locks influence for 4 to 7 days.
  - Taken together, the saved research predicts no effect. Dylan's refined hypothesis predicts a real but tiny effect that is likely invisible in a contested system. Compare the actual `FactionEffects` and the post-tick state. One delivery is unlikely to settle it either way; repeated deliveries in a low-combat conflict would be the stronger test.
