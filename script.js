/* jshint esversion: 6 */
/* globals Phaser */
/*
 Swarmline - Final Project
 Version 0.3 (alpha)
 James Pierce, Michael Pearson

 Changes since the rough draft (v0.2):
   - New enemies (NPCs) from the GDD:
       Striker  - weaving dive, fires twice, 250 pts
       Splitter - slow dive, breaks into two Drones when destroyed, 300 pts
   - Firing iterated: power-ups (Spread, Coolant, Shield) and a combo multiplier
   - Dash iterated: dashing vents heat from the gun
   - Remaining player action from the GDD: Mute (M)
   - Sound effects: shooting, explosions, hits, overheat, pickups, dash
 Visuals are still greybox: plain gray shapes.
*/

const FONT = 'monospace';
const SOUNDS = ['shoot', 'explode', 'hit', 'overheat', 'pickup', 'dash', 'split', 'enemyshoot'];

// =====================================================================
// SAVED SETTINGS (high score and mute), wrapped in try/catch because
// some browsers block storage in private windows
// =====================================================================
function loadNumber(key) {
  try {
    return parseInt(localStorage.getItem(key), 10) || 0;
  } catch (e) {
    return 0;
  }
}

function saveNumber(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch (e) {
    // storage unavailable; the value just isn't saved
  }
}

// Mute toggle shared by every scene.
function toggleMute(scene) {
  scene.sound.mute = !scene.sound.mute;
  saveNumber('swarmlineMuted', scene.sound.mute ? 1 : 0);
}

// =====================================================================
// TITLE SCENE (introductory / attractor screen)
// =====================================================================
class TitleScene extends Phaser.Scene {
  constructor() {
    super('TitleScene');
  }

  // preload runs before create: load every sound once, here at the start.
  preload() {
    SOUNDS.forEach((name) => this.load.audio(name, 'assets/sfx/' + name + '.wav'));
  }

  create() {
    const w = this.scale.width;
    const h = this.scale.height;
    this.sound.mute = loadNumber('swarmlineMuted') === 1;

    this.add.text(w / 2, h * 0.17, 'SWARMLINE', {
      fontFamily: FONT, fontSize: '48px', color: '#ffffff'
    }).setOrigin(0.5);

    this.add.text(w / 2, h * 0.25, 'Hold the line.', {
      fontFamily: FONT, fontSize: '16px', color: '#888888'
    }).setOrigin(0.5);

    this.add.text(w / 2, h * 0.43,
      '← / →  or  A / D    move\n' +
      'SPACE (hold)        fire\n' +
      'SHIFT               dash\n' +
      'P                  pause\n' +
      'M                   mute\n\n' +
      'Firing builds HEAT. Overheat and\n' +
      'your gun locks. Dashing vents heat.', {
        fontFamily: FONT, fontSize: '16px', color: '#aaaaaa', align: 'center', lineSpacing: 6
      }).setOrigin(0.5);

    // Enemy and power-up legend, drawn with the same shapes as in-game.
    const y = h * 0.64;
    makeEnemyShape(this, 'drone', w / 2 - 120, y);
    makeEnemyShape(this, 'striker', w / 2, y);
    makeEnemyShape(this, 'splitter', w / 2 + 120, y);
    const legend = { fontFamily: FONT, fontSize: '12px', color: '#888888', align: 'center' };
    this.add.text(w / 2 - 120, y + 22, 'DRONE\n100', legend).setOrigin(0.5, 0);
    this.add.text(w / 2, y + 22, 'STRIKER\n250', legend).setOrigin(0.5, 0);
    this.add.text(w / 2 + 120, y + 22, 'SPLITTER\n300', legend).setOrigin(0.5, 0);

    const prompt = this.add.text(w / 2, h * 0.82, 'Press ENTER to start', {
      fontFamily: FONT, fontSize: '20px', color: '#ffffff'
    }).setOrigin(0.5);
    this.tweens.add({ targets: prompt, alpha: 0.2, duration: 700, yoyo: true, repeat: -1 });

    this.add.text(w / 2, h * 0.92, 'HIGH SCORE  ' + loadNumber('swarmlineHighScore'), {
      fontFamily: FONT, fontSize: '14px', color: '#666666'
    }).setOrigin(0.5);

    this.input.keyboard.once('keydown-ENTER', () => this.scene.start('GameScene'));
    this.input.keyboard.on('keydown-M', () => toggleMute(this));
  }
}

// =====================================================================
// ENEMY SHAPES (greybox). Shared by the title legend and the game.
// =====================================================================
function makeEnemyShape(scene, kind, x, y) {
  if (kind === 'striker') {
    // Downward-pointing chevron (triangle).
    return scene.add.triangle(x, y, 0, 0, 26, 0, 13, 20, 0x9a9a9a);
  }
  if (kind === 'splitter') {
    // Circle with an outline (hexagon in the final art).
    return scene.add.circle(x, y, 13, 0x5a5a5a).setStrokeStyle(2, 0xaaaaaa);
  }
  // Drone: a square rotated 45 degrees reads as a diamond.
  return scene.add.rectangle(x, y, 22, 22, 0x777777).setAngle(45);
}

// =====================================================================
// GAME SCENE
// =====================================================================
class GameScene extends Phaser.Scene {
  constructor() {
    super('GameScene');
  }

  create() {
    const w = this.scale.width;
    const h = this.scale.height;

    // ---- Tuning values (all times in milliseconds) ----
    this.shipSpeed = 320;
    this.bulletSpeed = 650;
    this.fireRPM = 300;          // rounds per minute while Space is held (5 per second)
    this.heatPerShot = 12;       // heat added per shot (gauge max is 100)
    this.heatDrain = 30;         // heat lost per second
    this.overheatLock = 1500;    // how long the gun locks when overheated
    this.dashSpeed = 900;
    this.dashTime = 130;
    this.dashCooldown = 900;
    this.dashVent = 25;          // heat removed by each dash
    this.enemyBulletSpeed = 300;
    this.comboWindow = 1500;     // kill again within this time to raise the multiplier
    this.maxMultiplier = 8;
    this.dropChance = 0.08;      // chance a destroyed enemy drops a power-up
    this.powerupTime = 10000;    // how long Spread and Coolant last

    // Points per enemy type (diving Drones are worth more).
    this.points = { drone: 100, droneDiving: 150, striker: 250, splitter: 300 };

    // ---- Game state ----
    this.score = 0;
    this.lives = 3;
    this.wave = 0;
    this.heat = 0;
    this.overheatTimer = 0;
    this.shotTimer = 0;
    this.dashTimer = 0;
    this.dashCooldownTimer = 0;
    this.dashDir = 0;
    this.facing = 1;
    this.invulnTimer = 0;
    this.diveTimer = 2000;
    this.waveDelay = 0;
    this.formationTime = 0;
    this.messageTimer = 0;
    this.multiplier = 1;
    this.comboTimer = 0;
    this.activePower = null;     // 'spread' | 'coolant' | null
    this.powerTimer = 0;
    this.shielded = false;
    this.paused = false;
    this.gameEnded = false;

    // ---- Player ship ----
    this.ship = this.add.triangle(w / 2, h - 56, 0, 26, 14, 0, 28, 26, 0xbbbbbb);
    this.physics.add.existing(this.ship);
    this.ship.body.setCollideWorldBounds(true);

    // Shield ring, shown around the ship while the Shield power-up is active.
    this.shieldRing = this.add.circle(this.ship.x, this.ship.y, 24).setStrokeStyle(2, 0xffffff);
    this.shieldRing.setVisible(false);

    // ---- Groups ----
    this.bullets = this.physics.add.group();
    this.enemyBullets = this.physics.add.group();
    this.drones = this.physics.add.group();   // every enemy, whatever its kind
    this.powerups = this.physics.add.group();

    // ---- HUD ----
    const hud = { fontFamily: FONT, fontSize: '16px', color: '#cccccc' };
    this.scoreText = this.add.text(12, 10, '', hud);
    this.multText = this.add.text(12, 30, '', { ...hud, fontSize: '14px', color: '#ffffff' });
    this.livesText = this.add.text(w - 12, 10, '', hud).setOrigin(1, 0);
    this.waveText = this.add.text(w / 2, 10, '', { ...hud, color: '#777777' }).setOrigin(0.5, 0);
    this.muteText = this.add.text(w - 12, 30, '', { ...hud, fontSize: '12px', color: '#777777' }).setOrigin(1, 0);
    this.messageText = this.add.text(w / 2, h / 2, '', {
      fontFamily: FONT, fontSize: '22px', color: '#ffffff', align: 'center'
    }).setOrigin(0.5);

    // Heat gauge: an outline with a fill that scales from 0 to full width.
    this.add.rectangle(12, h - 16, 140, 12).setOrigin(0, 0.5).setStrokeStyle(1, 0xaaaaaa);
    this.heatFill = this.add.rectangle(13, h - 16, 138, 10, 0x888888).setOrigin(0, 0.5);
    this.heatLabel = this.add.text(160, h - 16, 'HEAT', { ...hud, fontSize: '13px' }).setOrigin(0, 0.5);
    this.powerText = this.add.text(w / 2 + 40, h - 16, '', { ...hud, fontSize: '13px', color: '#ffffff' }).setOrigin(0.5);
    this.dashLabel = this.add.text(w - 12, h - 16, 'DASH', { ...hud, fontSize: '13px' }).setOrigin(1, 0.5);

    this.updateHud();

    // ---- Controls ----
    this.cursors = this.input.keyboard.createCursorKeys();
    this.keys = this.input.keyboard.addKeys('A,D');

    // Fire: holding Space fires continuously at fireRPM (handled in update).
    // This listener just makes the first shot instant on a quick press.
    this.input.keyboard.on('keydown-SPACE', (e) => {
      if (!e.repeat) this.tryFire();
    });
    this.input.keyboard.on('keydown-SHIFT', (e) => {
      if (!e.repeat) this.tryDash();
    });
    this.input.keyboard.on('keydown-P', () => this.togglePause());
    this.input.keyboard.on('keydown-M', () => {
      toggleMute(this);
      this.updateHud();
    });

    // ---- Collisions ----
    // The last argument to overlap is a "process callback": the collision
    // only counts if it returns true. Enemies still flying in are untouchable.
    const notEntering = (a, enemy) => enemy.state !== 'enter';

    this.physics.add.overlap(this.bullets, this.drones, (bullet, enemy) => {
      bullet.destroy();
      this.destroyEnemy(enemy);
    }, notEntering);

    this.physics.add.overlap(this.ship, this.drones, (ship, enemy) => {
      if (!this.isVulnerable()) return;
      this.playSound('explode');
      this.removeEnemy(enemy);
      this.hitShip();
    }, notEntering);

    this.physics.add.overlap(this.ship, this.enemyBullets, (ship, bullet) => {
      if (!this.isVulnerable()) return;
      bullet.destroy();
      this.hitShip();
    });

    this.physics.add.overlap(this.ship, this.powerups, (ship, powerup) => {
      this.collectPowerup(powerup);
    });

    this.startWave();
  }

  // ------------------------------------------------------------------
  // SOUND
  // ------------------------------------------------------------------
  playSound(name, config) {
    this.sound.play(name, { volume: 0.5, ...config });
  }

  // ------------------------------------------------------------------
  // WAVES AND ENEMIES
  // ------------------------------------------------------------------
  // Which enemy fills each row, top to bottom, following the GDD:
  // wave 1 Drones only, wave 2 adds Strikers, wave 3+ adds Splitters.
  waveRows() {
    if (this.wave === 1) return ['drone', 'drone'];
    if (this.wave === 2) return ['striker', 'drone', 'drone'];
    return ['striker', 'splitter', 'drone', 'drone'];
  }

  startWave() {
    this.wave++;
    this.formationTime = 0;
    this.diveTimer = 1200;

    const rows = this.waveRows();
    const cols = 6;
    const spacing = 60;
    const startX = this.scale.width / 2 - ((cols - 1) * spacing) / 2;

    rows.forEach((kind, row) => {
      for (let col = 0; col < cols; col++) {
        const homeX = startX + col * spacing;
        const homeY = 90 + row * 50;
        // Start above the screen, staggered so they stream in one after another.
        const startY = -30 - (col * rows.length + row) * 28;
        this.spawnEnemy(kind, homeX, startY, homeX, homeY);
      }
    });

    this.waveTotal = cols * rows.length;
    this.showMessage('WAVE ' + this.wave, 1500);
    this.updateHud();
  }

  spawnEnemy(kind, x, y, homeX, homeY) {
    const enemy = makeEnemyShape(this, kind, x, y);
    this.drones.add(enemy);
    enemy.kind = kind;
    enemy.homeX = homeX;
    enemy.homeY = homeY;
    enemy.state = 'enter';       // 'enter' | 'formation' | 'dive' | 'return' | 'loose'
    enemy.shotsFired = 0;
    enemy.diveTime = 0;
    enemy.setAlpha(0.35);        // faded = can't be hit yet
    return enemy;
  }

  // Called when the player's bullet destroys an enemy.
  destroyEnemy(enemy) {
    // Combo: a kill within the combo window raises the multiplier.
    if (this.comboTimer > 0) {
      this.multiplier = Math.min(this.multiplier + 1, this.maxMultiplier);
    }
    this.comboTimer = this.comboWindow;

    let base = this.points[enemy.kind];
    if (enemy.kind === 'drone' && enemy.state !== 'formation') base = this.points.droneDiving;
    this.score += base * this.multiplier;

    // The explosion rises in pitch as the combo builds (100 cents = one semitone).
    this.playSound('explode', { detune: (this.multiplier - 1) * 150 });

    // Splitters break into two loose Drones that scatter outward.
    if (enemy.kind === 'splitter') {
      this.playSound('split');
      [-1, 1].forEach((side) => {
        const child = this.spawnEnemy('drone', enemy.x + side * 14, enemy.y, 0, 0);
        child.state = 'loose';
        child.setAlpha(1);
        child.shotsFired = 1;    // children don't shoot
        child.body.setVelocity(side * 130, 190);
      });
    }

    if (Math.random() < this.dropChance) {
      this.dropPowerup(enemy.x, enemy.y);
    }

    this.removeEnemy(enemy);
    this.updateHud();
  }

  removeEnemy(enemy) {
    enemy.destroy();
    if (this.drones.countActive() === 0 && !this.gameEnded && this.waveDelay <= 0) {
      this.showMessage('FORMATION CLEARED', 1500);
      this.waveDelay = 1800;
    }
  }

  startDive(enemy) {
    enemy.state = 'dive';
    enemy.shotsFired = 0;
    enemy.diveTime = 0;
    const towardShip = this.ship.x - enemy.x;

    if (enemy.kind === 'striker') {
      // Strikers weave: a base drift plus a side-to-side swing (see updateDrones).
      enemy.baseVx = Phaser.Math.Clamp(towardShip * 0.4, -100, 100);
      enemy.body.setVelocity(enemy.baseVx, 260 + this.wave * 15);
    } else if (enemy.kind === 'splitter') {
      // Splitters drop slowly: easy to hit, but a risk to shoot up close.
      enemy.body.setVelocity(Phaser.Math.Clamp(towardShip * 0.4, -80, 80), 150 + this.wave * 10);
    } else {
      enemy.body.setVelocity(Phaser.Math.Clamp(towardShip * 0.6, -160, 160), 230 + this.wave * 15);
    }
  }

  enemyFire(enemy) {
    const bullet = this.add.rectangle(enemy.x, enemy.y + 14, 4, 10, 0xdddddd);
    this.enemyBullets.add(bullet);
    const angle = Phaser.Math.Angle.Between(bullet.x, bullet.y, this.ship.x, this.ship.y);
    this.physics.velocityFromRotation(angle, this.enemyBulletSpeed, bullet.body.velocity);
    this.playSound('enemyshoot', { volume: 0.3 });
  }

  updateDrones(dt) {
    const h = this.scale.height;
    this.formationTime += dt;
    const offset = Math.sin(this.formationTime / 1000 * 0.8) * 40;   // side-to-side drift

    this.drones.getChildren().slice().forEach((enemy) => {
      const tx = enemy.homeX + offset;
      const ty = enemy.homeY;

      if (enemy.state === 'enter') {
        // Fly into its slot. Untouchable until it arrives.
        if (Phaser.Math.Distance.Between(enemy.x, enemy.y, tx, ty) < 8) {
          enemy.body.reset(tx, ty);
          enemy.state = 'formation';
          enemy.setAlpha(1);
        } else {
          this.physics.moveTo(enemy, tx, ty, 380);
        }

      } else if (enemy.state === 'formation') {
        enemy.body.reset(tx, ty);                 // sit in its slot as the formation drifts

      } else if (enemy.state === 'dive') {
        enemy.diveTime += dt;
        if (enemy.kind === 'striker') {
          enemy.body.setVelocityX(enemy.baseVx + Math.sin(enemy.diveTime * 0.006) * 220);
        }

        // Drones and Splitters fire once partway down; Strikers fire twice.
        const shotLines = enemy.kind === 'striker' ? [200, 330] : [240];
        if (enemy.shotsFired < shotLines.length && enemy.y > shotLines[enemy.shotsFired]) {
          this.enemyFire(enemy);
          enemy.shotsFired++;
        }

        if (enemy.y > h + 20) {                   // missed: wrap to the top and head home
          enemy.body.reset(tx, -20);
          enemy.state = 'return';
        }

      } else if (enemy.state === 'return') {
        if (Phaser.Math.Distance.Between(enemy.x, enemy.y, tx, ty) < 8) {
          enemy.body.setVelocity(0, 0);
          enemy.state = 'formation';
        } else {
          this.physics.moveTo(enemy, tx, ty, 220);
        }

      } else if (enemy.state === 'loose') {
        // Splitter fragments have no slot; they leave once they're off screen.
        if (enemy.y > h + 20 || enemy.x < -30 || enemy.x > this.scale.width + 30) {
          this.removeEnemy(enemy);
        }
      }
    });

    // Launch a dive now and then, once the formation has arrived. Dives come
    // faster as the wave thins out and in later waves.
    const stillEntering = this.drones.getChildren().some((d) => d.state === 'enter');
    if (this.waveDelay <= 0 && !stillEntering) {
      this.diveTimer -= dt;
      if (this.diveTimer <= 0) {
        const ready = this.drones.getChildren().filter((d) => d.state === 'formation');
        if (ready.length > 0) {
          this.startDive(Phaser.Utils.Array.GetRandom(ready));
        }
        const base = Math.max(600, 1800 - this.wave * 150);
        const remaining = Math.min(1, this.drones.countActive() / this.waveTotal);
        this.diveTimer = base * (0.4 + 0.6 * remaining);
      }
    }
  }

  // ------------------------------------------------------------------
  // POWER-UPS
  // ------------------------------------------------------------------
  dropPowerup(x, y) {
    const kind = Phaser.Utils.Array.GetRandom(['spread', 'coolant', 'shield']);
    const letter = { spread: 'S', coolant: 'C', shield: 'O' }[kind];
    const powerup = this.add.text(x, y, letter, {
      fontFamily: FONT, fontSize: '16px', color: '#1a1a1a',
      backgroundColor: '#dddddd', padding: { x: 5, y: 2 }
    }).setOrigin(0.5);
    this.powerups.add(powerup);
    powerup.kind = kind;
    powerup.body.setVelocityY(90);
  }

  collectPowerup(powerup) {
    this.playSound('pickup');
    if (powerup.kind === 'shield') {
      this.shielded = true;
    } else {
      // Spread and Coolant are timed; a new one replaces the old.
      this.activePower = powerup.kind;
      this.powerTimer = this.powerupTime;
    }
    powerup.destroy();
  }

  // ------------------------------------------------------------------
  // PLAYER ACTIONS
  // ------------------------------------------------------------------
  tryFire() {
    if (this.paused || this.gameEnded) return;
    if (this.overheatTimer > 0 || this.shotTimer > 0) return;

    // Spread fires a fan of three; otherwise a single straight shot.
    const angles = this.activePower === 'spread' ? [-102, -90, -78] : [-90];
    angles.forEach((deg) => {
      const bullet = this.add.rectangle(this.ship.x, this.ship.y - 18, 4, 12, 0xffffff);
      bullet.setAngle(deg + 90);
      this.bullets.add(bullet);                   // add to group first (sets up the body)...
      this.physics.velocityFromAngle(deg, this.bulletSpeed, bullet.body.velocity);   // ...then aim it
    });
    this.shotTimer = 60000 / this.fireRPM;          // ms until the next shot is allowed
    this.playSound('shoot', { volume: 0.25 });

    this.heat += this.heatPerShot;
    if (this.heat >= 100) {
      this.heat = 100;
      this.overheatTimer = this.overheatLock;
      this.playSound('overheat');
    }
  }

  tryDash() {
    if (this.paused || this.gameEnded) return;
    if (this.dashCooldownTimer > 0 || this.dashTimer > 0) return;

    // Dash in the held direction, or the last direction moved.
    const left = this.cursors.left.isDown || this.keys.A.isDown;
    const right = this.cursors.right.isDown || this.keys.D.isDown;
    this.dashDir = left && !right ? -1 : right && !left ? 1 : this.facing;

    this.dashTimer = this.dashTime;
    this.dashCooldownTimer = this.dashCooldown;

    // Dashing vents heat, so a dash can rescue a gun close to overheating.
    // (It doesn't cancel an overheat that has already happened.)
    if (this.overheatTimer <= 0) {
      this.heat = Math.max(0, this.heat - this.dashVent);
    }
    this.playSound('dash');
  }

  // ------------------------------------------------------------------
  // DAMAGE, LIVES, AND GAME OVER
  // ------------------------------------------------------------------
  isVulnerable() {
    // Invulnerable while respawning and during a dash.
    return this.invulnTimer <= 0 && this.dashTimer <= 0 && !this.gameEnded;
  }

  hitShip() {
    // A shield absorbs one hit.
    if (this.shielded) {
      this.shielded = false;
      this.invulnTimer = 1000;
      this.playSound('explode', { detune: -600 });
      return;
    }

    this.playSound('hit');
    this.lives--;
    this.multiplier = 1;       // losing a life resets the combo
    this.comboTimer = 0;
    this.updateHud();
    if (this.lives <= 0) {
      this.endGame();
    } else {
      this.invulnTimer = 2000;
    }
  }

  endGame() {
    this.gameEnded = true;
    this.physics.pause();
    this.ship.setVisible(false);
    this.shieldRing.setVisible(false);
    this.showMessage('', 0);
    this.time.delayedCall(1400, () => {
      this.scene.start('GameOverScene', { score: this.score, wave: this.wave });
    });
  }

  togglePause() {
    if (this.gameEnded) return;
    this.paused = !this.paused;
    if (this.paused) {
      this.physics.pause();
      this.messageText.setText('PAUSED\n\nPress P to resume');
    } else {
      this.physics.resume();
      this.messageText.setText('');
    }
  }

  // ------------------------------------------------------------------
  // HUD
  // ------------------------------------------------------------------
  showMessage(text, duration) {
    this.messageText.setText(text);
    this.messageTimer = duration;
  }

  updateHud() {
    this.scoreText.setText('SCORE ' + this.score);
    this.multText.setText(this.multiplier > 1 ? 'x' + this.multiplier : '');
    this.livesText.setText('LIVES ' + '▲ '.repeat(Math.max(this.lives, 0)).trim());
    this.waveText.setText('WAVE ' + this.wave);
    this.muteText.setText(this.sound.mute ? 'MUTED' : '');
  }

  updateGauges() {
    this.heatFill.setScale(this.heat / 100, 1);
    const overheated = this.overheatTimer > 0;
    this.heatFill.setFillStyle(overheated ? 0xffffff : 0x888888);
    this.heatLabel.setText(overheated ? 'OVERHEAT' : 'HEAT');
    this.heatLabel.setColor(overheated ? '#ffffff' : '#cccccc');
    this.dashLabel.setColor(this.dashCooldownTimer > 0 ? '#555555' : '#cccccc');

    const names = { spread: 'SPREAD', coolant: 'COOLANT' };
    const timed = this.activePower ? names[this.activePower] + ' ' + Math.ceil(this.powerTimer / 1000) : '';
    this.powerText.setText(timed);

    this.shieldRing.setVisible(this.shielded);
    this.shieldRing.setPosition(this.ship.x, this.ship.y);
  }

  // ------------------------------------------------------------------
  // MAIN LOOP
  // ------------------------------------------------------------------
  update(time, delta) {
    if (this.paused || this.gameEnded) return;
    const dt = delta;

    // ---- Timers ----
    this.shotTimer -= dt;
    this.dashCooldownTimer -= dt;
    if (this.overheatTimer > 0) this.overheatTimer -= dt;

    // Coolant triples how fast heat drains.
    const drain = this.heatDrain * (this.activePower === 'coolant' ? 3 : 1);
    this.heat = Math.max(0, this.heat - drain * dt / 1000);

    if (this.powerTimer > 0) {
      this.powerTimer -= dt;
      if (this.powerTimer <= 0) this.activePower = null;
    }

    // Combo lapses if no kill lands within the window.
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0 && this.multiplier > 1) {
        this.multiplier = 1;
        this.updateHud();
      }
    }

    if (this.messageTimer > 0) {
      this.messageTimer -= dt;
      if (this.messageTimer <= 0) this.messageText.setText('');
    }

    // ---- Hold to fire ----
    if (this.cursors.space.isDown) this.tryFire();

    // ---- Movement (a dash overrides normal movement) ----
    const left = this.cursors.left.isDown || this.keys.A.isDown;
    const right = this.cursors.right.isDown || this.keys.D.isDown;
    if (left && !right) this.facing = -1;
    if (right && !left) this.facing = 1;

    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      this.ship.body.setVelocityX(this.dashDir * this.dashSpeed);
    } else if (left && !right) {
      this.ship.body.setVelocityX(-this.shipSpeed);
    } else if (right && !left) {
      this.ship.body.setVelocityX(this.shipSpeed);
    } else {
      this.ship.body.setVelocityX(0);
    }

    // ---- Ship appearance: flash while invulnerable, dim while dashing ----
    if (this.invulnTimer > 0) {
      this.invulnTimer -= dt;
      this.ship.setAlpha(Math.floor(this.invulnTimer / 100) % 2 ? 0.25 : 1);
    } else {
      this.ship.setAlpha(this.dashTimer > 0 ? 0.5 : 1);
    }

    // ---- Enemies ----
    this.updateDrones(dt);

    // ---- Next wave after a short pause ----
    if (this.waveDelay > 0) {
      this.waveDelay -= dt;
      if (this.waveDelay <= 0) this.startWave();
    }

    // ---- Cleanup: anything that leaves the screen ----
    const w = this.scale.width;
    const h = this.scale.height;
    this.bullets.getChildren().slice().forEach((b) => {
      if (b.y < -20 || b.x < -20 || b.x > w + 20) b.destroy();
    });
    this.enemyBullets.getChildren().slice().forEach((b) => {
      if (b.y > h + 20 || b.x < -20 || b.x > w + 20) b.destroy();
    });
    this.powerups.getChildren().slice().forEach((p) => {
      if (p.y > h + 20) p.destroy();
    });

    this.updateGauges();
  }
}

// =====================================================================
// GAME OVER SCENE
// =====================================================================
class GameOverScene extends Phaser.Scene {
  constructor() {
    super('GameOverScene');
  }

  // init receives the data passed in scene.start()
  init(data) {
    this.finalScore = data.score || 0;
    this.finalWave = data.wave || 1;
  }

  create() {
    const w = this.scale.width;
    const h = this.scale.height;

    const best = loadNumber('swarmlineHighScore');
    const isNewBest = this.finalScore > best;
    if (isNewBest) saveNumber('swarmlineHighScore', this.finalScore);

    this.add.text(w / 2, h * 0.28, 'GAME OVER', {
      fontFamily: FONT, fontSize: '44px', color: '#ffffff'
    }).setOrigin(0.5);

    this.add.text(w / 2, h * 0.36, 'The line has fallen.', {
      fontFamily: FONT, fontSize: '16px', color: '#888888'
    }).setOrigin(0.5);

    this.add.text(w / 2, h * 0.5,
      'SCORE   ' + this.finalScore + '\n' +
      'WAVE    ' + this.finalWave + '\n\n' +
      (isNewBest ? 'NEW HIGH SCORE!' : 'HIGH SCORE  ' + best), {
        fontFamily: FONT, fontSize: '20px', color: isNewBest ? '#ffffff' : '#cccccc',
        align: 'center', lineSpacing: 6
      }).setOrigin(0.5);

    const prompt = this.add.text(w / 2, h * 0.72, 'Press ENTER to try again', {
      fontFamily: FONT, fontSize: '20px', color: '#ffffff'
    }).setOrigin(0.5);
    this.tweens.add({ targets: prompt, alpha: 0.2, duration: 700, yoyo: true, repeat: -1 });

    this.add.text(w / 2, h * 0.79, 'ESC for title screen', {
      fontFamily: FONT, fontSize: '14px', color: '#777777'
    }).setOrigin(0.5);

    this.input.keyboard.once('keydown-ENTER', () => this.scene.start('GameScene'));
    this.input.keyboard.once('keydown-ESC', () => this.scene.start('TitleScene'));
    this.input.keyboard.on('keydown-M', () => toggleMute(this));
  }
}

// =====================================================================
// GAME CONFIG
// =====================================================================
const config = {
  type: Phaser.AUTO,
  width: 480,
  height: 720,
  backgroundColor: '#1a1a1a',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH
  },
  physics: {
    default: 'arcade',
    arcade: { debug: false }   // true shows hitboxes
  },
  scene: [TitleScene, GameScene, GameOverScene]
};

const game = new Phaser.Game(config);
