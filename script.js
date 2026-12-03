/* jshint esversion: 6 */
/* globals Phaser */
/*
 Swarmline - Final Project
 Version 0.2 (rough draft)
 James Pierce, Michael Pearson

 Changes since the prototype (v0.1):
   - Firing: hold Space to fire at a set rate (300 RPM), limited by heat
   - Three screens: Title, Game, and Game Over
   - Firing iterated: weapon heat gauge with overheat lockout
   - Second player action: Dash (Shift), a quick dodge on a cooldown
   - Drones drift in formation, dive at the player, and fire back
   - Lives, respawn invulnerability, waves, pause, and a saved high score
 Still greybox: plain gray shapes, no audio yet.
*/

const FONT = 'monospace';

// =====================================================================
// TITLE SCENE (introductory / attractor screen)
// =====================================================================
class TitleScene extends Phaser.Scene {
  constructor() {
    super('TitleScene');
  }

  create() {
    const w = this.scale.width;
    const h = this.scale.height;

    this.add.text(w / 2, h * 0.24, 'SWARMLINE', {
      fontFamily: FONT, fontSize: '48px', color: '#ffffff'
    }).setOrigin(0.5);

    this.add.text(w / 2, h * 0.33, 'Hold the line.', {
      fontFamily: FONT, fontSize: '16px', color: '#888888'
    }).setOrigin(0.5);

    this.add.text(w / 2, h * 0.5,
      '← / →  or  A / D    move\n' +
      'SPACE (hold)        fire\n' +
      'SHIFT               dash\n' +
      'P                  pause\n\n' +
      'Firing builds HEAT.\nOverheat and your gun locks.', {
        fontFamily: FONT, fontSize: '16px', color: '#aaaaaa', align: 'center', lineSpacing: 6
      }).setOrigin(0.5);

    const prompt = this.add.text(w / 2, h * 0.78, 'Press ENTER to start', {
      fontFamily: FONT, fontSize: '20px', color: '#ffffff'
    }).setOrigin(0.5);

    this.tweens.add({ targets: prompt, alpha: 0.2, duration: 700, yoyo: true, repeat: -1 });

    this.add.text(w / 2, h * 0.9, 'HIGH SCORE  ' + loadHighScore(), {
      fontFamily: FONT, fontSize: '14px', color: '#666666'
    }).setOrigin(0.5);

    this.input.keyboard.once('keydown-ENTER', () => this.scene.start('GameScene'));
  }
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
    this.enemyBulletSpeed = 300;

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
    this.paused = false;
    this.gameEnded = false;

    // ---- Player ship ----
    this.ship = this.add.triangle(w / 2, h - 56, 0, 26, 14, 0, 28, 26, 0xbbbbbb);
    this.physics.add.existing(this.ship);
    this.ship.body.setCollideWorldBounds(true);

    // ---- Groups ----
    this.bullets = this.physics.add.group();
    this.enemyBullets = this.physics.add.group();
    this.drones = this.physics.add.group();

    // ---- HUD ----
    const hud = { fontFamily: FONT, fontSize: '16px', color: '#cccccc' };
    this.scoreText = this.add.text(12, 10, '', hud);
    this.livesText = this.add.text(w - 12, 10, '', hud).setOrigin(1, 0);
    this.waveText = this.add.text(w / 2, 10, '', { ...hud, color: '#777777' }).setOrigin(0.5, 0);
    this.messageText = this.add.text(w / 2, h / 2, '', {
      fontFamily: FONT, fontSize: '22px', color: '#ffffff', align: 'center'
    }).setOrigin(0.5);

    // Heat gauge: an outline with a fill that scales from 0 to full width.
    this.add.rectangle(12, h - 16, 140, 12).setOrigin(0, 0.5).setStrokeStyle(1, 0xaaaaaa);
    this.heatFill = this.add.rectangle(13, h - 16, 138, 10, 0x888888).setOrigin(0, 0.5);
    this.heatLabel = this.add.text(160, h - 16, 'HEAT', { ...hud, fontSize: '13px' }).setOrigin(0, 0.5);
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

    // ---- Collisions ----
    // The last argument to overlap is a "process callback": the collision
    // only counts if it returns true. Drones still flying in are untouchable.
    const notEntering = (a, drone) => drone.state !== 'enter';

    this.physics.add.overlap(this.bullets, this.drones, (bullet, drone) => {
      bullet.destroy();
      this.score += drone.state === 'formation' ? 100 : 150;   // diving drones are worth more
      this.removeDrone(drone);
      this.updateHud();
    }, notEntering);

    this.physics.add.overlap(this.ship, this.drones, (ship, drone) => {
      if (!this.isVulnerable()) return;
      this.removeDrone(drone);
      this.hitShip();
    }, notEntering);

    this.physics.add.overlap(this.ship, this.enemyBullets, (ship, bullet) => {
      if (!this.isVulnerable()) return;
      bullet.destroy();
      this.hitShip();
    });

    this.startWave();
  }

  // ------------------------------------------------------------------
  // WAVES AND DRONES
  // ------------------------------------------------------------------
  startWave() {
    this.wave++;
    this.formationTime = 0;
    this.diveTimer = 1200;   // short breather after the formation settles

    const cols = 6;
    const rows = Math.min(1 + this.wave, 4);   // 2 rows, then 3, then 4
    const spacing = 60;
    const startX = this.scale.width / 2 - ((cols - 1) * spacing) / 2;

    for (let col = 0; col < cols; col++) {
      for (let row = 0; row < rows; row++) {
        const homeX = startX + col * spacing;
        const homeY = 90 + row * 50;
        // Start above the screen, staggered so they stream in one after another.
        const startY = -30 - (col * rows + row) * 28;
        const drone = this.add.rectangle(homeX, startY, 22, 22, 0x777777).setAngle(45);
        this.drones.add(drone);
        drone.homeX = homeX;
        drone.homeY = homeY;
        drone.state = 'enter';       // 'enter' | 'formation' | 'dive' | 'return'
        drone.hasFired = false;
        drone.setAlpha(0.35);        // faded = can't be hit yet
      }
    }

    this.waveTotal = cols * rows;
    this.showMessage('WAVE ' + this.wave, 1500);
    this.updateHud();
  }

  removeDrone(drone) {
    drone.destroy();
    if (this.drones.countActive() === 0 && !this.gameEnded) {
      this.showMessage('FORMATION CLEARED', 1500);
      this.waveDelay = 1800;
    }
  }

  startDive(drone) {
    drone.state = 'dive';
    drone.hasFired = false;
    // Angle the dive toward where the ship is now, within limits.
    const vx = Phaser.Math.Clamp((this.ship.x - drone.x) * 0.6, -160, 160);
    const vy = 230 + this.wave * 15;
    drone.body.setVelocity(vx, vy);
  }

  enemyFire(drone) {
    const bullet = this.add.rectangle(drone.x, drone.y + 14, 4, 10, 0xdddddd);
    this.enemyBullets.add(bullet);
    const angle = Phaser.Math.Angle.Between(bullet.x, bullet.y, this.ship.x, this.ship.y);
    this.physics.velocityFromRotation(angle, this.enemyBulletSpeed, bullet.body.velocity);
  }

  updateDrones(dt) {
    const h = this.scale.height;
    this.formationTime += dt;
    const offset = Math.sin(this.formationTime / 1000 * 0.8) * 40;   // side-to-side drift

    this.drones.getChildren().slice().forEach((drone) => {
      const tx = drone.homeX + offset;
      const ty = drone.homeY;

      if (drone.state === 'enter') {
        // Fly into its slot. Untouchable until it arrives.
        if (Phaser.Math.Distance.Between(drone.x, drone.y, tx, ty) < 8) {
          drone.body.reset(tx, ty);
          drone.state = 'formation';
          drone.setAlpha(1);
        } else {
          this.physics.moveTo(drone, tx, ty, 380);
        }

      } else if (drone.state === 'formation') {
        drone.body.reset(tx, ty);                 // sit in its slot as the formation drifts

      } else if (drone.state === 'dive') {
        if (!drone.hasFired && drone.y > 240) {   // one shot partway down
          this.enemyFire(drone);
          drone.hasFired = true;
        }
        if (drone.y > h + 20) {                   // missed: wrap to the top and head home
          drone.body.reset(tx, -20);
          drone.state = 'return';
        }

      } else if (drone.state === 'return') {
        if (Phaser.Math.Distance.Between(drone.x, drone.y, tx, ty) < 8) {
          drone.body.setVelocity(0, 0);
          drone.state = 'formation';
        } else {
          this.physics.moveTo(drone, tx, ty, 220);
        }
      }
    });

    // Launch a dive now and then. Dives come faster as the wave thins out
    // and in later waves.
    const stillEntering = this.drones.getChildren().some((d) => d.state === 'enter');
    if (this.waveDelay <= 0 && !stillEntering) {
      this.diveTimer -= dt;
      if (this.diveTimer <= 0) {
        const ready = this.drones.getChildren().filter((d) => d.state === 'formation');
        if (ready.length > 0) {
          this.startDive(Phaser.Utils.Array.GetRandom(ready));
        }
        const base = Math.max(600, 1800 - this.wave * 150);
        const remaining = this.drones.countActive() / this.waveTotal;
        this.diveTimer = base * (0.4 + 0.6 * remaining);
      }
    }
  }

  // ------------------------------------------------------------------
  // PLAYER ACTIONS
  // ------------------------------------------------------------------
  tryFire() {
    if (this.paused || this.gameEnded) return;
    if (this.overheatTimer > 0 || this.shotTimer > 0) return;

    const bullet = this.add.rectangle(this.ship.x, this.ship.y - 18, 4, 12, 0xffffff);
    this.bullets.add(bullet);                       // add to group first (sets up the body)...
    bullet.body.setVelocityY(-this.bulletSpeed);    // ...then set its speed (negative = up)
    this.shotTimer = 60000 / this.fireRPM;   // ms until the next shot is allowed

    this.heat += this.heatPerShot;
    if (this.heat >= 100) {
      this.heat = 100;
      this.overheatTimer = this.overheatLock;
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
  }

  // ------------------------------------------------------------------
  // DAMAGE, LIVES, AND GAME OVER
  // ------------------------------------------------------------------
  isVulnerable() {
    // Invulnerable while respawning and during a dash.
    return this.invulnTimer <= 0 && this.dashTimer <= 0 && !this.gameEnded;
  }

  hitShip() {
    this.lives--;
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
    this.showMessage('', 0);
    this.time.delayedCall(1200, () => {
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
    this.livesText.setText('LIVES ' + '▲ '.repeat(Math.max(this.lives, 0)).trim());
    this.waveText.setText('WAVE ' + this.wave);
  }

  updateGauges() {
    this.heatFill.setScale(this.heat / 100, 1);
    const overheated = this.overheatTimer > 0;
    this.heatFill.setFillStyle(overheated ? 0xffffff : 0x888888);
    this.heatLabel.setText(overheated ? 'OVERHEAT' : 'HEAT');
    this.heatLabel.setColor(overheated ? '#ffffff' : '#cccccc');
    this.dashLabel.setColor(this.dashCooldownTimer > 0 ? '#555555' : '#cccccc');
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
    this.heat = Math.max(0, this.heat - this.heatDrain * dt / 1000);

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

    // ---- Drones ----
    this.updateDrones(dt);

    // ---- Next wave after a short pause ----
    if (this.waveDelay > 0) {
      this.waveDelay -= dt;
      if (this.waveDelay <= 0) this.startWave();
    }

    // ---- Cleanup: bullets that leave the screen ----
    this.bullets.getChildren().slice().forEach((b) => {
      if (b.y < -20) b.destroy();
    });
    this.enemyBullets.getChildren().slice().forEach((b) => {
      if (b.y > this.scale.height + 20 || b.x < -20 || b.x > this.scale.width + 20) b.destroy();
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

    const best = loadHighScore();
    const isNewBest = this.finalScore > best;
    if (isNewBest) saveHighScore(this.finalScore);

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
  }
}

// =====================================================================
// HIGH SCORE (saved in the browser; wrapped in try/catch because some
// browsers block storage in private windows)
// =====================================================================
function loadHighScore() {
  try {
    return parseInt(localStorage.getItem('swarmlineHighScore'), 10) || 0;
  } catch (e) {
    return 0;
  }
}

function saveHighScore(score) {
  try {
    localStorage.setItem('swarmlineHighScore', String(score));
  } catch (e) {
    // storage unavailable; the score just isn't saved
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