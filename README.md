# GRINDWORKS — prototype

Factory automation × action skating, in three.js. *Your best run becomes the machine.*

You squat in a dead factory on the edge of an industrial park. Skate it, mine it, rebuild it, and teach your ghosts to run the line.

```bash
npm install
npm run dev      # http://localhost:5173
```

Published at **https://grindworks.catbacon.com**: run `grindworks-deploy` to ship the latest `main` (see [DEPLOY.md](DEPLOY.md)).

## The loop

1. **Build** a rail over the pink ore seam on the Harbor Plaza (`Tab` for build mode), then **skate** it: grinding (`L`) the rail mines **ORE** and builds **HEAT**.
2. Build a **Smelter** and roll through it while your combo is still alive. It takes the ore and heat and makes **INGOTS**. Pick them up on the next pass.
3. Build a **Dispatch Ledge** and grind it to ship everything in your bag.
4. Press **R** to start recording, skate a loop, and press **R** again back at the ring. That run is now a **Ghost** that repeats the line forever and keeps your factory running.
5. Clear **contracts** (top right) to unlock new pieces, new machines, and new parts of the factory. Press **Tab** for build mode and design lines for new Ghosts.
6. Shipping earns **CRED**. Spend it in the **Skate Shop** (`G`), and pick up **bounties** (the second tab under contracts) for extra CRED.

The starter yard only has skate pieces (a trick rail, quarter pipes, a kicker). You build every factory piece yourself. A skippable 12-step tutorial walks a new player through this loop one step at a time; the contracts panel appears once it's finished or skipped. Skip or replay it from the pause menu.

## Trick energy

| Flavor | From |
|---|---|
| HEAT | grinding (+1 per rail cell) |
| SPIN | flips, spins, wall plants, reverts, Disaster stalls |
| LIFT | grabs, air time, wall rides, transfers, lip stalls |
| PRESSURE | manuals |

Your combo multiplier (**stoke**) scales the energy you deliver, up to ×4. Bailing, or letting the combo lapse, drops all the energy you're carrying.

## Resources and the crafting tree

**Raw:** **ORE** (grind rails laid over pink seams) · **SCRAP** (grind the rusty junk: boilers, scrap heaps) · **COPPER** (teal seams in the East Bay)

| Machine | Inputs | Energy | Output |
|---|---|---|---|
| Smelter | ore | HEAT 4 | ingot |
| Manual Press | ingot | PRESSURE 3 | plate |
| Spin Mill | plate | SPIN 3 · LIFT 2 | gear |
| Alloy Foundry | ingot **+** scrap | HEAT 6 | steel |
| Wire Drawer | copper | PRESSURE 2 · HEAT 2 | wire |
| Bearing Lathe | steel **+** gear | SPIN 5 | bearing |
| Coil Winder | wire **+** gear | LIFT 4 | motor |
| Truck Assembler | steel **+** bearing | HEAT 2 · SPIN 2 · LIFT 2 · PRESSURE 2 | **truck** |

**Stash Crate** (unlocked by *First Crew*): grind its lip to dump your bag in, roll through its gap to grab cargo oldest-first (holds 24, any mix). Your bag is the real bottleneck, so crates let one Ghost line hand cargo to the next.

Machine labels and the build-mode **Factory** tab say exactly why a machine is idle ("NEEDS SCRAP · 12s", "LOW SPIN 1/3", "OUTPUT FULL").

Skateboard trucks are the flagship product. Press **B** in game for the Recipe Book. Every machine is also skate terrain, with grindable pipes and guides, coping, and built-in banks and kickers.

## Contracts and the map

The factory is a 64×64 cell ruin full of bolted-down junk (columns, containers, boilers, loading docks, stair sets, dumpsters, rubble) that you build around and skate on. You start in the **Loading Dock**. The other wings are fenced off until a contract opens them, and each has a signature spot: **The Ladle** (a cut-open steel ladle half-pipe) in the Smelting Hall, **The Cooling Pond** (a drained kidney bowl) in the East Bay, **Crusher Row** (crushed-car steps and a fallen crane boom) in the Scrapyard, and **The Spur** (derailed boxcars and track rails) on the Rail Spur.

Contracts only count progress made after their tier opens.

| Tier | Contract | Unlocks |
|---|---|---|
| 1 | Fire It Up: smelt 3 ingots | Manual Press, Curved Rail |
| 1 | First Crew: record a Ghost | Sloped Handrail, Bank, Stash Crate |
| 2 | Sheet Metal: ship 14 plates | Spin Mill, Funbox, **Smelting Hall** |
| 2 | Scavenger: scavenge 14 scrap | Alloy Foundry, Manual Pad |
| 3 | Cogs: ship 24 gears | Wire Drawer, Wallride Wall, **East Bay** |
| 3 | Steel City: ship 18 steel | Bearing Lathe, Hubba Ledge, Kinked Rail, **Scrapyard** |
| 4 | Spun Up: ship 24 wire + 15 bearings | Coil Winder, Truck Assembler, Spine, Rainbow Rail |
| 4 | Legend: land a new 10× combo | **Rail Spur** |
| 5 | Truck Day: ship 30 trucks | GRINDWORKS LEGEND, then sandbox |

## CRED, the Skate Shop and bounties

Shipped goods pay CRED (more at higher stoke; Ghost shipments count). The **Skate Shop** (`G`, or from the pause menu) sells upgrades (**Pop**, **Balance**, **Wallride** time, **Top Speed**, **Bigger Bag** 6→12, which upgrades your whole Ghost crew too) and five deck graphics. **Bounties** are repeatable side jobs (wallrides, transfers, lip stalls on the Spine, pipe grinds, steel rushes) that pay CRED and only appear once you've unlocked what they need.

## Ghost crew

In build mode the **Ghosts** tab lists your crew. Each ghost can be switched off without deleting it, and its loop can be **phase-shifted** in 0.25 s steps. Ghosts that touch glitch and restart, so the panel predicts collisions (red markers on the map, a CLASH badge), and **AUTO** finds an offset that clears them. Ghosts keep their cargo through collisions and saves.

## Controls

**Skate**: `W` push · `S` brake · `A/D` steer / spin · `Space` ollie (hold to crouch, release to pop) · `J` flip · `K` grab (hold) · `L` grind · `Shift` manual (tap to start, works in the air; ollie to exit) · grinds, manuals and lip stalls use a balance meter (`A/D` on rails, `W/S` in manuals and stalls) · hold a direction for trick variants · `R` record · `C` cancel recording · `T` respawn · `B` recipe book · `G` shop · `` ` `` collapse contracts · `Tab` build · `Esc` menu

**Walls and vert**:
- Hold `L` while airborne and approaching a wall at an angle to **Wallride**. Press `Space` during the ride to **Wallie** away, or steer away to drop off.
- Approach a wall steeply and press `Space` for a **Wallplant**.
- `O` (pad LT/RT) switches stance between regular and switch. Tap it as you land from vert to **Revert**, then tap Up-Down / Down-Up within ~0.45 s to link a manual.
- Tap `L` near the coping while climbing a quarter pipe to stall: neutral gives **Rock to Fakie**, up/down gives **Axle Stall**, left/right gives **Disaster**. Press `Space` (or wait) to drop back in.
- Tap `L` while grinding beside a wall for a **Wallride Transfer**. Hold `L` during a wallride to catch a grind.
- Hold `W` going downhill to pump. Landing on a different piece after 0.6 s+ of air earns a **Transfer**.
- Grind names follow the surface: ledge slides, coping grinds, and machine parts ("Foundry Pipe Smith").

**Specials**: land combos to fill the **SPECIAL** meter. While it's lit (12 s), quickly tap a direction twice, then press `J` flip, `K` grab or `L` grind:

| Double-tap | Flip | Grab | Grind |
|---|---|---|---|
| Up | Kickflip Underflip | Christ Air | Darkslide |
| Down | Hardflip Late Flip | Madonna | Hurricane |
| Left / right | Casper Flip | Judo | Rocket Grind |

Specials score big and double your trick energy for the rest of the combo. Bailing empties the meter.

**Build**: `C` / `[` `]` skate ↔ factory category · `1–9` piece · `X` delete tool · `R` rotate · LMB place (drag to lay rails) · RMB delete (props are bolted down) · `WASD` / middle-drag pan · `Q/E` turn camera · wheel zoom

**Gamepad** (standard mapping): A ollie / wallie / plant · X flip · B grab · Y grind / wallride · LT/RT switch stance / revert · stick Up-Down manual, Down-Up nose manual · Start record · Select build mode · RS collapse contracts. In build mode: stick moves the cursor · A place · B delete · Y rotate · X snap mode · LB/RB cycle pieces · LS click switches category · right stick zoom. Shop, recipe book, bounty tabs and menus are fully navigable with the D-pad, A and B.

## Code map

- `src/game/skater.js`: arcade physics, tricks, wall rides / plants, lip stalls, combo, energy
- `src/game/actor.js`: shared world interaction for the player and Ghosts (mining, scavenging, machines, shipping)
- `src/game/ghosts.js`: recorder, looping replay, phase offsets, collision prediction, line validation
- `src/game/machines.js`: multi-input recipes, stash crates, starvation tracking
- `src/game/progression.js`: contracts, tiers and baselines, piece and zone unlocks
- `src/game/shop.js`: CRED shop, upgrades, decks, bounties
- `src/game/tutorial.js`: event-driven onboarding
- `src/world/world.js`: grid, zones, terrain heights, grind graph (polylines, auto-welded ends), persistence
- `src/world/map.js`: the factory layout: zones, gates, ore seams, resources, skate-only starter kit
- `src/world/level-layout.json`: permanent placements (canopies, planters, kiosks, ring pylons, lamps, static props, landmarks, Dispatch Terminals, scrap sites), read by `terrain.js` / `map.js` and edited with the Level Designer Console
- `src/editor/`: Level Designer Console (`editor.html`)
- `src/world/pieces/`: piece definitions (`skate.js`, `factory.js`, `props.js`, `landmarks.js`); each one is skate terrain, and machines are also factory parts
- `src/ui/build.js`, `src/ui/hud.js`: build mode, HUD, contracts, recipe book
- `src/render/*`: PBR "worn" materials (`toon.js`), procedural grime texture kit (`textures.js`), factory shell and living industrial park with train, crane and weather (`environment.js`), skater model, FX
- `src/audio.js`, `src/bgm.js`: procedural ambience, positional machine sound, music ducking

Debug URL params: `?autostart` skips the title · `?book` / `?shop` / `?bounty` / `?crew` / `?factory` open panels (`?shop` and `?bounty` grant 500 CRED) · `?unlock` previews the unlock banner · `?train` / `?rain` force ambience · `?f4=test` / `?f5=test` run the world self-tests · `?perf` shows draw calls · `?envshot` / `?propshot` screenshot cameras.

## Level Designer Console

`npm run dev`, then open **`/editor.html`** (or `/?editor`). It renders the real level and edits `src/world/level-layout.json`: pick a structure to select / drag / rotate (`R`) / duplicate (`Ctrl+D`) / delete (`Del`), place new pieces from the palette, `Ctrl+Z` / `Ctrl+Y` undo / redo, `TAB` to test-skate. **Save to project** (`Ctrl+S`) writes the JSON through a dev-server endpoint and the running game reloads with it; File ▸ Export / Copy / Import / Revert work anywhere. Moved planters / ring pylons need **Rebake** (`B`) for their terrain plinth. `H` lists every shortcut. `node scripts/test-level-layout.mjs` checks the JSON.
