# Swarmline

A neon fixed shooter in the tradition of *Galaga*, built in Phaser 4 for CS42 (Introduction to Game Coding) at Santa Rosa Junior College.

**By James Pierce and Michael Pearson** · Version 1.0 (final)

> A rift has opened at the edge of the grid, and the Hive is pouring through it. One interceptor, the Lance, stands between the swarm and everything behind it. The Lance can't win. It can only hold the line for as long as possible.

---

## Gameplay

### Goal
Survive as many waves as possible and beat your high score. Every five waves make a **sector**, and the fifth wave of each sector is a fight against the boss, the **Carrier**. Each new sector is faster and more aggressive than the last.

### Controls

| Action | Key |
| --- | --- |
| Move | ← / → or A / D |
| Fire | Space (hold) |
| Dash | Shift |
| Pause menu | P or Esc |
| Quit to title (while paused) | Q |
| Mute all sound | M |
| Music on/off | N |
| Start / retry | Enter |

### Core mechanics

**Weapon heat.** Holding Space fires 5 shots a second. Each shot adds 12 heat to a gauge of 100, and heat drains at 30 per second. The gauge turns yellow past 50 and red past 75, with a warning tone. At 100 the gun overheats and locks for 1.5 seconds. Holding fire constantly overheats it in about three seconds, so fire in bursts.

**Dash.** Shift sends the Lance in a quick burst in the direction it's moving. The ship can't be hit mid-dash, and each dash vents 25 heat from the gun. Dash recharges in just under a second; the meter at the bottom right fills when it's ready.

**Combo multiplier.** Destroy enemies within 1.5 seconds of each other to raise your score multiplier, up to ×8. Losing a life or letting the timer run out resets it. The explosion sound rises in pitch as the combo builds.

**Lives.** You start with 3 lives (maximum 5). After a hit you flash and are invulnerable for 2 seconds. Clearing a sector awards 1,000 bonus points per remaining life.

### Enemies

| Enemy | Look | Points | Behavior |
| --- | --- | --- | --- |
| Drone | Magenta diamond | 100 (150 diving) | Dives toward the player and fires one aimed shot. Loops back to formation if it misses. |
| Striker | Orange chevron | 250 | Weaves side to side as it dives and fires twice. |
| Splitter | Green hexagon | 300 | Drops slowly and fires once. Breaks into two Drones when destroyed. |
| Carrier (boss) | Red core in a ring of 8 rotating armor segments | 200 per segment, 5,000 for the core | Sweeps side to side, fires fans of bullets, and launches Drones. The core can only be damaged once all 8 segments are destroyed; after that it moves and fires faster. |

Enemies fly into formation at the start of each wave and **can't be hit until they arrive** (they appear faded). The formation drifts side to side while individual enemies break off to dive. Dives come faster as a wave thins out.

### Waves and sectors

| Wave | Formation |
| --- | --- |
| 1 | Drones |
| 2 | Strikers and Drones |
| 3 | Strikers, Splitters, and Drones |
| 4 | Full mix, larger formation |
| 5 | The Carrier |

Each new sector raises enemy speed and bullet speed by 10%, dive frequency by 15%, and the Carrier's armor and core strength.

### Power-ups
Destroyed enemies have a 6% chance to drop a power-up. Fly into it to collect.

| Power-up | Effect |
| --- | --- |
| **S** Spread | Fire three shots in a fan for 10 seconds |
| **C** Coolant | Heat drains three times faster for 10 seconds |
| **O** Shield | Absorbs one hit |
| **+** Extra Life | One more life (dropped only by the Carrier) |

### Losing
The game ends when you run out of lives. The game over screen shows your score, the sector and wave you reached, and your high score, which is saved in the browser.

---

## Code documentation

### Running the game
The game must be served by a web server (browsers block loading sounds from a plain file). In VS Code, right-click `index.html` and choose **Open with Live Server**. Phaser 4.2.1 loads from the jsDelivr CDN, so an internet connection is needed.

### Files

```
index.html          Page that loads Phaser and script.js
script.js           All game code
assets/sfx/         Sound effects (.wav)
assets/music/       Music loops (.ogg, with .mp3 fallback)
README.md           This document
```

### Scenes
The game is split into four Phaser scenes, listed in the config at the bottom of `script.js`:

| Scene | Purpose |
| --- | --- |
| `BootScene` | Loads all audio with a progress readout, and generates the shared `glow` and `spark` textures. |
| `TitleScene` | Title, story, controls, enemy legend, high score. Enter starts the game. |
| `GameScene` | The game itself. |
| `GameOverScene` | Final score, progress reached, and high score. Receives its data from `scene.start()` in `init()`. |

### How GameScene works

- **`create()`** sets up tuning values, game state, the ship, the physics groups (`bullets`, `enemyBullets`, `drones`, `bossParts`, `powerups`), the HUD, keyboard controls, and all collision handlers.
- **`update(time, delta)`** runs every frame: counts down timers using `delta` (so pausing stops them cleanly), handles firing and movement, updates enemies and the boss, removes anything that leaves the screen, and redraws the gauges.
- **Enemies** are Phaser shape objects with Arcade physics bodies. Each one has a `state`:
  `enter` (flying into formation, untouchable) → `formation` (holding its slot) → `dive` (attacking) → `return` (flying back to its slot), or `loose` for Drones with no slot (Splitter fragments and boss summons). `updateDrones()` handles each state.
- **The boss** is a plain object (`this.boss`) holding a core and an array of armor segments. `updateBoss()` moves them each frame, positioning the segments around the core by angle, and runs two attack timers. `hitBossPart()` ignores hits on the core while armor remains.
- **Collisions** use `physics.add.overlap()`. The optional *process callback* (last argument) blocks collisions with enemies that are still entering.
- **Sound** goes through `playSound()`. Music is handled by the global `Audio` helper, which keeps the current track playing across scenes and remembers the mute and music settings in `localStorage`.

### Tuning
Gameplay numbers are gathered at the top of `GameScene.create()` under **Tuning values**: fire rate, heat, dash, drop chance, combo window, and so on. Enemy colors are in `COLORS`, and the boss's display name is `BOSS_NAME`, both at the top of the file.

### Visual style
Everything is drawn in code, with no image files. Shapes use a dark fill and a bright outline in each character's signature color, with an additive-blend glow sprite (`addHalo()`) behind them. Explosions use Phaser's particle system (`burst()`), and the background is a scrolling `Starfield`.

---

## Playtesting journal

Every entry below records something observed while playing the game, who observed it, and what we changed as a result.

**A note on outside feedback.** Because we started the project late, we weren't able to collect playtest feedback from classmates or schedule a project review session before the deadline. The testing below was done by us, the developers, and by automated test runs. Each entry is labeled with its source.

### November 27 — Prototype setup
- **Source:** developer testing (James and Michael)
- **Observed:** The game showed a blank screen. The browser console reported that `main.js` couldn't be found, then that `TitleScene` was declared twice, then that `config` was undefined.
- **Changed:** Matched the script file name in `index.html`, removed the duplicate script tag, and added the missing game config. The title screen then loaded.

### December 2 — Greybox prototype
- **Source:** automated testing
- **Observed:** Very quick taps of Space sometimes didn't fire. The firing check (`JustDown`) only looked once per frame, so a press and release within the same frame was missed.
- **Changed:** Firing now listens for each key press directly, so every press registers.

- **Source:** developer testing (James)
- **Observed:** The game appeared off-center in the browser window.
- **Changed:** The page's CSS was centering the canvas while Phaser's scale manager centered it again. We removed the CSS centering and let Phaser handle it.

### December 2 — Rough draft
- **Source:** developer testing (James)
- **Observed:** The Lance felt too wide, which made dodging harder than it should be.
- **Changed:** Narrowed the ship from 40 px to 28 px (and slightly taller, 26 px). Its hitbox shrank with it.

- **Observed:** Enemies could be shot at the start of each wave before they began attacking, giving free points with no risk.
- **Changed:** Enemies now fly into formation from above the screen and can't be hit until they arrive. They're drawn faded while untouchable, and dives wait until the whole formation has arrived.

- **Observed:** Tap-only firing (one shot per press) felt wrong, and rapidly pressing a key for a whole game is tiring and uncomfortable for the hand.
- **Changed:** Holding Space now fires automatically at 300 rounds per minute. The heat gauge alone limits sustained fire, so the skill is in timing bursts rather than pressing faster.

- **Observed:** After switching to hold-to-fire, we lowered heat per shot from 12 to 8. In play, heat built up so slowly (about 11 seconds of constant fire to overheat) that it stopped being a challenge.
- **Changed:** Restored 12 heat per shot. Constant fire now overheats in about 3.3 seconds, which keeps burst firing important.

### December 16 — Final build
- **Source:** developer testing (James and Michael)
- **Observed:** The title screen's boss-practice shortcut (B) was useful for testing the boss quickly, but it lets players skip straight to the hardest content.
- **Changed:** Removed the shortcut. Players now reach the Carrier by clearing the first four waves.

---

## Changelog

| Version | Date | Summary |
| --- | --- | --- |
| 1.0 (final) | Dec 16 | Removed the boss-practice shortcut; final documentation and playtesting journal |
| 0.4 (beta) | Dec 9 | Carrier boss and Extra Life, sectors with scaling difficulty, neon art style, music, pause menu, separate music toggle, README |
| 0.3 (alpha) | Dec 2 | Strikers and Splitters, power-ups, combo multiplier, dash vents heat, mute, first sound effects |
| 0.2 (rough draft) | Dec 2 | Title/game/game over screens, weapon heat, dash, diving Drones, lives, waves, pause, high score; hold-to-fire, narrower ship, enemy fly-in |
| 0.1 (prototype) | Nov 27–Dec 2 | Greybox prototype: ship movement, firing, static target formation |

---

## Credits
- Design, programming, and testing: James Pierce and Michael Pearson
- Engine: [Phaser](https://phaser.io) 4.2.1
- Sound effects and music: synthesized for this project (no third-party audio)
- AI assistance (Claude) was used for guidance, troubleshooting, and comments, as permitted by the course
