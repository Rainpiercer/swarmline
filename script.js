/* jshint esversion: 6 */
/* globals Phaser */
/*
 Swarmline - Final Project
 Version 1.0 (final)
 James Pierce, Michael Pearson

 Changes since the beta (v0.4):
   - Removed the boss-practice shortcut (B on the title screen), which
     was added only for playtesting
 See the Playtesting Journal and Changelog in README.md for every change
 made in response to testing.

 Changes in the beta (v0.4):
   - Final NPC: the boss (BOSS_NAME below), with rotating armor segments,
     bullet spreads, and Drone summons. Drops an Extra Life when destroyed.
   - Sectors: five waves each, the fifth a boss fight; each new sector is
     faster and more aggressive (per the GDD)
   - Neon art style replaces the greybox: glowing outlines, a scrolling
     starfield, particle explosions, screen shake
   - Player actions iterated: ship tilt and engine flame, dash afterimages
     and cooldown meter, color-shifting heat gauge with a warning tone,
     pause menu with quit, separate music and sound toggles
   - Music: a wave theme and a boss theme. New sound effects for the boss,
     waves, sectors, warnings, extra lives, and game over.
 See README.md for gameplay and code documentation.
*/

// =====================================================================
// CONSTANTS
// =====================================================================
const FONT = 'monospace';
const BOSS_NAME = 'CARRIER';      // the boss's display name: change it here only

// Neon palette: one signature color per character (GDD section 5).
const COLORS = {
  ship: 0x33ddff,
  drone: 0xff3cc8,
  striker: 0xff9a2e,
  splitter: 0x46ff7a,
  boss: 0xff3b3b,
  powerup: 0xffe14a,
  playerBullet: 0xbff6ff,
  enemyBullet: 0xff6a6a
};

const SFX = ['shoot', 'explode', 'hit', 'overheat', 'pickup', 'dash', 'split', 'enemyshoot',
  'alarm', 'warn', 'segment', 'bosshit', 'bossdeath', 'sector', 'gameover', 'wave', 'extralife'];

// =====================================================================
// SAVED SETTINGS (high score, mute, music), wrapped in try/catch because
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

// =====================================================================
// AUDIO HELPERS
// Music lives on the game-wide sound manager, so it carries across scenes.
// =====================================================================
const Audio = {
  current: null,      // the music track now playing
  currentKey: null,

  musicOn() {
    return loadNumber('swarmlineMusicOff') !== 1;
  },

  playMusic(scene, key) {
    if (this.currentKey === key && this.current && this.current.isPlaying) return;
    this.stopMusic();
    this.currentKey = key;
    if (!this.musicOn()) return;
    this.current = scene.sound.add(key, { loop: true, volume: 0.35 });
    this.current.play();
  },

  stopMusic() {
    if (this.current) {
      this.current.stop();
      this.current.destroy();
    }
    this.current = null;
  },

  // M: mute everything
  toggleMute(scene) {
    scene.sound.mute = !scene.sound.mute;
    saveNumber('swarmlineMuted', scene.sound.mute ? 1 : 0);
  },

  // N: music on/off, sound effects unaffected
  toggleMusic(scene) {
    const turningOn = !this.musicOn();
    saveNumber('swarmlineMusicOff', turningOn ? 0 : 1);
    if (turningOn && this.currentKey) {
      const key = this.currentKey;
      this.currentKey = null;
      this.playMusic(scene, key);
    } else if (!turningOn) {
      const key = this.currentKey;
      this.stopMusic();
      this.currentKey = key;      // remember what to resume
    }
  }
};

// =====================================================================
// VISUAL HELPERS
// =====================================================================

// A soft glow sprite placed behind a shape. Additive blending makes
// overlapping glows brighten, like light.
function addHalo(scene, target, color, scale) {
  const halo = scene.add.image(target.x, target.y, 'glow')
    .setTint(color).setBlendMode(Phaser.BlendModes.ADD)
    .setScale(scale).setAlpha(0.55).setDepth(target.depth - 1);
  target.halo = halo;
  target.on('destroy', () => halo.destroy());
  return halo;
}

function syncHalo(target) {
  if (target.halo) {
    target.halo.setPosition(target.x, target.y);
    target.halo.setAlpha(target.alpha * 0.55);
  }
}

// Enemy shapes: dark fill, bright neon outline, glow halo.
function makeEnemyShape(scene, kind, x, y) {
  let shape;
  if (kind === 'striker') {
    // Downward-pointing chevron (arrowhead).
    shape = scene.add.polygon(x, y, [0, 0, 13, 7, 26, 0, 13, 22], 0x2b1a08)
      .setStrokeStyle(2, COLORS.striker);
  } else if (kind === 'splitter') {
    // Hexagon.
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 3 * i;
      pts.push(14 + 13 * Math.cos(a), 14 + 13 * Math.sin(a));
    }
    shape = scene.add.polygon(x, y, pts, 0x0b2b14).setStrokeStyle(2, COLORS.splitter);
  } else {
    // Drone: a square rotated 45 degrees reads as a diamond.
    shape = scene.add.rectangle(x, y, 18, 18, 0x2b0b25).setAngle(45)
      .setStrokeStyle(2, COLORS.drone);
  }
  shape.setDepth(2);
  addHalo(scene, shape, COLORS[kind], 0.75);
  return shape;
}

// Particle burst for explosions.
function burst(scene, x, y, color, count, speed) {
  const emitter = scene.add.particles(x, y, 'spark', {
    speed: { min: speed * 0.3, max: speed },
    lifespan: { min: 250, max: 650 },
    scale: { start: 1, end: 0 },
    tint: color,
    blendMode: 'ADD',
    emitting: false
  }).setDepth(5);
  emitter.explode(count);
  scene.time.delayedCall(800, () => emitter.destroy());
}

// Slowly scrolling field of dim dots, used on every screen.
class Starfield {
  constructor(scene, count) {
    this.scene = scene;
    this.stars = [];
    for (let i = 0; i < count; i++) {
      const speed = Phaser.Math.Between(12, 70);
      const star = scene.add.rectangle(
        Phaser.Math.Between(0, scene.scale.width), Phaser.Math.Between(0, scene.scale.height),
        speed > 50 ? 2 : 1, speed > 50 ? 2 : 1, 0xffffff
      ).setAlpha(speed / 140 + 0.1).setDepth(0);
      star.speed = speed;
      this.stars.push(star);
    }
  }

  update(dt) {
    const h = this.scene.scale.height;
    this.stars.forEach((s) => {
      s.y += s.speed * dt / 1000;
      if (s.y > h) {
        s.y = 0;
        s.x = Phaser.Math.Between(0, this.scene.scale.width);
      }
    });
  }
}

// Glowing text style for titles.
function glowText(textObj, color) {
  return textObj.setShadow(0, 0, color, 14, true, true);
}

// =====================================================================
// BOOT SCENE: load every asset and make the shared textures once
// =====================================================================
class BootScene extends Phaser.Scene {
  constructor() {
    super('BootScene');
  }

  preload() {
    const w = this.scale.width;
    const h = this.scale.height;
    const label = this.add.text(w / 2, h / 2, 'LOADING 0%', {
      fontFamily: FONT, fontSize: '16px', color: '#33ddff'
    }).setOrigin(0.5);
    this.load.on('progress', (p) => label.setText('LOADING ' + Math.round(p * 100) + '%'));

    SFX.forEach((name) => this.load.audio(name, 'assets/sfx/' + name + '.wav'));
    // Two formats: browsers pick the first one they can play.
    this.load.audio('music_wave', ['assets/music/wave.ogg', 'assets/music/wave.mp3']);
    this.load.audio('music_boss', ['assets/music/boss.ogg', 'assets/music/boss.mp3']);
  }

  create() {
    // Glow texture: stacked translucent circles, brightest at the center.
    const g = this.make.graphics({ x: 0, y: 0 }, false);
    for (let r = 32; r > 0; r -= 2) {
      g.fillStyle(0xffffff, 0.05);
      g.fillCircle(32, 32, r);
    }
    g.generateTexture('glow', 64, 64);
    g.clear();

    // Spark texture for particles.
    g.fillStyle(0xffffff);
    g.fillCircle(3, 3, 3);
    g.generateTexture('spark', 6, 6);
    g.destroy();

    this.sound.mute = loadNumber('swarmlineMuted') === 1;
    this.scene.start('TitleScene');
  }
}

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
    this.stars = new Starfield(this, 70);
    Audio.stopMusic();
    Audio.currentKey = null;

    glowText(this.add.text(w / 2, h * 0.13, 'SWARMLINE', {
      fontFamily: FONT, fontSize: '50px', color: '#aef1ff'
    }).setOrigin(0.5), '#33ddff');

    // The story, in two lines (GDD section 2).
    this.add.text(w / 2, h * 0.22,
      'A rift has opened at the edge of the grid.\nOne interceptor stands against the swarm.', {
        fontFamily: FONT, fontSize: '13px', color: '#7f8c99', align: 'center', lineSpacing: 4
      }).setOrigin(0.5);

    this.add.text(w / 2, h * 0.4,
      '← / →  or  A / D    move\n' +
      'SPACE (hold)        fire\n' +
      'SHIFT               dash\n' +
      'P / ESC            pause\n' +
      'M  mute all    N  music\n\n' +
      'Firing builds HEAT. Overheat and\n' +
      'your gun locks. Dashing vents heat.', {
        fontFamily: FONT, fontSize: '15px', color: '#aab4be', align: 'center', lineSpacing: 5
      }).setOrigin(0.5);

    // Enemy legend, drawn with the in-game shapes.
    const y = h * 0.62;
    const legend = { fontFamily: FONT, fontSize: '11px', color: '#8a95a0', align: 'center' };
    [['drone', 'DRONE\n100', -150], ['striker', 'STRIKER\n250', -50], ['splitter', 'SPLITTER\n300', 50]]
      .forEach(([kind, label, dx]) => {
        makeEnemyShape(this, kind, w / 2 + dx, y);
        this.add.text(w / 2 + dx, y + 22, label, legend).setOrigin(0.5, 0);
      });
    const bossIcon = this.add.circle(w / 2 + 150, y, 13, 0x2b0808).setStrokeStyle(2, COLORS.boss).setDepth(2);
    addHalo(this, bossIcon, COLORS.boss, 0.9);
    this.add.text(w / 2 + 150, y + 22, BOSS_NAME + '\n5000', legend).setOrigin(0.5, 0);

    const prompt = glowText(this.add.text(w / 2, h * 0.8, 'Press ENTER to start', {
      fontFamily: FONT, fontSize: '20px', color: '#ffffff'
    }).setOrigin(0.5), '#33ddff');
    this.tweens.add({ targets: prompt, alpha: 0.25, duration: 700, yoyo: true, repeat: -1 });

    this.add.text(w / 2, h * 0.9, 'HIGH SCORE  ' + loadNumber('swarmlineHighScore'), {
      fontFamily: FONT, fontSize: '14px', color: '#7f8c99'
    }).setOrigin(0.5);

    this.input.keyboard.once('keydown-ENTER', () => this.scene.start('GameScene', { startWave: 1 }));
    this.input.keyboard.on('keydown-M', () => Audio.toggleMute(this));
    this.input.keyboard.on('keydown-N', () => Audio.toggleMusic(this));
  }

  update(time, delta) {
    this.stars.update(delta);
  }
}

// =====================================================================
// GAME SCENE
// =====================================================================
class GameScene extends Phaser.Scene {
  constructor() {
    super('GameScene');
  }

  init(data) {
    this.startWave = (data && data.startWave) || 1;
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
    this.heatWarnAt = 75;        // warning tone when heat passes this
    this.overheatLock = 1500;    // how long the gun locks when overheated
    this.dashSpeed = 900;
    this.dashTime = 130;
    this.dashCooldown = 900;
    this.dashVent = 25;          // heat removed by each dash
    this.enemyBulletSpeed = 300;
    this.comboWindow = 1500;     // kill again within this time to raise the multiplier
    this.maxMultiplier = 8;
    this.dropChance = 0.06;      // chance a destroyed enemy drops a power-up (GDD: 6%)
    this.powerupTime = 10000;    // how long Spread and Coolant last
    this.maxLives = 5;
    this.wavesPerSector = 5;     // the last wave of each sector is the boss

    this.points = { drone: 100, droneDiving: 150, striker: 250, splitter: 300, segment: 200, boss: 5000 };

    // ---- Game state ----
    this.score = 0;
    this.lives = 3;
    this.wave = this.startWave - 1;
    this.heat = 0;
    this.heatWarned = false;
    this.overheatTimer = 0;
    this.shotTimer = 0;
    this.dashTimer = 0;
    this.dashCooldownTimer = 0;
    this.dashDir = 0;
    this.ghostTimer = 0;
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
    this.boss = null;
    this.paused = false;
    this.gameEnded = false;

    this.stars = new Starfield(this, 60);

    // ---- Player ship: neon triangle with glow and an engine flame ----
    this.ship = this.add.triangle(w / 2, h - 56, 0, 26, 14, 0, 28, 26, 0x0b2530)
      .setStrokeStyle(2, COLORS.ship).setDepth(3);
    this.physics.add.existing(this.ship);
    this.ship.body.setCollideWorldBounds(true);
    addHalo(this, this.ship, COLORS.ship, 0.9);

    this.flame = this.add.triangle(this.ship.x, this.ship.y + 18, 0, 0, 10, 0, 5, 12, COLORS.ship)
      .setBlendMode(Phaser.BlendModes.ADD).setDepth(2);

    this.shieldRing = this.add.circle(this.ship.x, this.ship.y, 24)
      .setStrokeStyle(2, COLORS.powerup).setDepth(4).setVisible(false);

    // ---- Groups ----
    this.bullets = this.physics.add.group();
    this.enemyBullets = this.physics.add.group();
    this.drones = this.physics.add.group();     // every formation enemy, whatever its kind
    this.bossParts = this.physics.add.group();  // the boss's core and armor segments
    this.powerups = this.physics.add.group();

    this.createHud();

    // ---- Controls ----
    this.cursors = this.input.keyboard.createCursorKeys();
    this.keys = this.input.keyboard.addKeys('A,D');

    // Holding Space fires continuously at fireRPM (handled in update);
    // this listener makes the first shot instant on a quick press.
    this.input.keyboard.on('keydown-SPACE', (e) => {
      if (!e.repeat) this.tryFire();
    });
    this.input.keyboard.on('keydown-SHIFT', (e) => {
      if (!e.repeat) this.tryDash();
    });
    this.input.keyboard.on('keydown-P', () => this.togglePause());
    this.input.keyboard.on('keydown-ESC', () => this.togglePause());
    this.input.keyboard.on('keydown-Q', () => {
      if (this.paused) {
        Audio.stopMusic();
        this.scene.start('TitleScene');
      }
    });
    this.input.keyboard.on('keydown-M', () => {
      Audio.toggleMute(this);
      this.updateHud();
    });
    this.input.keyboard.on('keydown-N', () => {
      Audio.toggleMusic(this);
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
      this.explodeEnemy(enemy);
      this.removeEnemy(enemy);
      this.hitShip();
    }, notEntering);

    this.physics.add.overlap(this.bullets, this.bossParts, (bullet, part) => {
      bullet.destroy();
      this.hitBossPart(part);
    }, () => this.boss && this.boss.state !== 'enter');

    this.physics.add.overlap(this.ship, this.bossParts, () => {
      if (this.isVulnerable()) this.hitShip();
    });

    this.physics.add.overlap(this.ship, this.enemyBullets, (ship, bullet) => {
      if (!this.isVulnerable()) return;
      bullet.destroy();
      this.hitShip();
    });

    this.physics.add.overlap(this.ship, this.powerups, (ship, powerup) => {
      this.collectPowerup(powerup);
    });

    Audio.playMusic(this, 'music_wave');
    this.startNextWave();
  }

  // ------------------------------------------------------------------
  // SOUND
  // ------------------------------------------------------------------
  playSound(name, config) {
    this.sound.play(name, { volume: 0.5, ...config });
  }

  // ------------------------------------------------------------------
  // SECTORS AND WAVES
  // ------------------------------------------------------------------
  get sector() {
    return Math.floor((this.wave - 1) / this.wavesPerSector) + 1;
  }

  get waveInSector() {
    return ((this.wave - 1) % this.wavesPerSector) + 1;
  }

  // Each new sector: enemies 10% faster, 15% more frequent dives, 10% faster
  // fire (GDD section 4.5).
  get speedScale() {
    return 1 + 0.1 * (this.sector - 1);
  }

  get diveScale() {
    return 1 + 0.15 * (this.sector - 1);
  }

  // Which enemy fills each row, top to bottom, following the GDD table:
  // wave 1 Drones, 2 adds Strikers, 3 adds Splitters, 4 full mix, 5 boss.
  waveRows() {
    switch (this.waveInSector) {
      case 1: return ['drone', 'drone'];
      case 2: return ['striker', 'drone', 'drone'];
      case 3: return ['striker', 'splitter', 'drone', 'drone'];
      default: return ['striker', 'striker', 'splitter', 'drone', 'drone'];
    }
  }

  startNextWave() {
    this.wave++;
    this.formationTime = 0;
    this.diveTimer = 1200;

    if (this.waveInSector === this.wavesPerSector) {
      this.startBoss();
      this.updateHud();
      return;
    }

    const rows = this.waveRows();
    const cols = 6;
    const spacing = 60;
    const startX = this.scale.width / 2 - ((cols - 1) * spacing) / 2;

    rows.forEach((kind, row) => {
      for (let col = 0; col < cols; col++) {
        const homeX = startX + col * spacing;
        const homeY = 90 + row * 48;
        // Start above the screen, staggered so they stream in one after another.
        const startY = -30 - (col * rows.length + row) * 26;
        this.spawnEnemy(kind, homeX, startY, homeX, homeY);
      }
    });

    this.waveTotal = cols * rows.length;
    this.playSound('wave');
    this.showMessage('SECTOR ' + this.sector + '  ·  WAVE ' + this.waveInSector, 1600);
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
    enemy.entryPhase = Math.random() * Math.PI * 2;
    enemy.setAlpha(0.35);        // faded = can't be hit yet
    return enemy;
  }

  explodeEnemy(enemy) {
    burst(this, enemy.x, enemy.y, COLORS[enemy.kind], 14, 220);
  }

  // Called when the player's bullet destroys an enemy.
  destroyEnemy(enemy) {
    this.addCombo();

    let base = this.points[enemy.kind];
    if (enemy.kind === 'drone' && enemy.state !== 'formation') base = this.points.droneDiving;
    this.addScore(base, enemy.x, enemy.y);

    // The explosion rises in pitch as the combo builds (100 cents = one semitone).
    this.playSound('explode', { detune: (this.multiplier - 1) * 150 });
    this.explodeEnemy(enemy);

    // Splitters break into two loose Drones that scatter outward.
    if (enemy.kind === 'splitter') {
      this.playSound('split');
      [-1, 1].forEach((side) => this.spawnLooseDrone(enemy.x + side * 14, enemy.y, side * 130, 190));
    }

    if (Math.random() < this.dropChance) {
      this.dropPowerup(enemy.x, enemy.y);
    }

    this.removeEnemy(enemy);
    this.updateHud();
  }

  spawnLooseDrone(x, y, vx, vy) {
    const child = this.spawnEnemy('drone', x, y, 0, 0);
    child.state = 'loose';
    child.setAlpha(1);
    child.shotsFired = 1;    // loose drones don't shoot
    child.body.setVelocity(vx, vy);
    return child;
  }

  removeEnemy(enemy) {
    enemy.destroy();
    if (!this.boss && this.drones.countActive() === 0 && !this.gameEnded && this.waveDelay <= 0) {
      this.showMessage('FORMATION CLEARED', 1500);
      this.waveDelay = 1800;
    }
  }

  startDive(enemy) {
    enemy.state = 'dive';
    enemy.shotsFired = 0;
    enemy.diveTime = 0;
    const towardShip = this.ship.x - enemy.x;
    const s = this.speedScale;

    if (enemy.kind === 'striker') {
      // Strikers weave: a base drift plus a side-to-side swing (see updateDrones).
      enemy.baseVx = Phaser.Math.Clamp(towardShip * 0.4, -100, 100);
      enemy.body.setVelocity(enemy.baseVx, (260 + this.waveInSector * 12) * s);
    } else if (enemy.kind === 'splitter') {
      // Splitters drop slowly: easy to hit, but a risk to shoot up close.
      enemy.body.setVelocity(Phaser.Math.Clamp(towardShip * 0.4, -80, 80), (150 + this.waveInSector * 8) * s);
    } else {
      enemy.body.setVelocity(Phaser.Math.Clamp(towardShip * 0.6, -160, 160), (230 + this.waveInSector * 12) * s);
    }
  }

  fireEnemyBullet(x, y, angle, speed) {
    const bullet = this.add.circle(x, y, 3, COLORS.enemyBullet).setDepth(4);
    this.enemyBullets.add(bullet);
    this.physics.velocityFromRotation(angle, speed, bullet.body.velocity);
    return bullet;
  }

  enemyFire(enemy) {
    const angle = Phaser.Math.Angle.Between(enemy.x, enemy.y, this.ship.x, this.ship.y);
    this.fireEnemyBullet(enemy.x, enemy.y + 12, angle, this.enemyBulletSpeed * this.speedScale);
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
        // Fly into its slot along a gentle S-curve. Untouchable until it arrives.
        const dist = Phaser.Math.Distance.Between(enemy.x, enemy.y, tx, ty);
        if (dist < 8) {
          enemy.body.reset(tx, ty);
          enemy.state = 'formation';
          enemy.setAlpha(1);
        } else {
          this.physics.moveTo(enemy, tx, ty, 380);
          enemy.body.velocity.x += Math.sin(enemy.y / 40 + enemy.entryPhase) * Math.min(dist, 160);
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
        // Loose Drones (Splitter fragments, boss summons) leave once off screen.
        if (enemy.y > h + 20 || enemy.x < -30 || enemy.x > this.scale.width + 30) {
          this.removeEnemy(enemy);
          return;
        }
      }

      syncHalo(enemy);
    });

    // Launch a dive now and then, once the formation has arrived. Dives come
    // faster as the wave thins out, in later waves, and in later sectors.
    const stillEntering = this.drones.getChildren().some((d) => d.state === 'enter');
    if (!this.boss && this.waveDelay <= 0 && !stillEntering) {
      this.diveTimer -= dt;
      if (this.diveTimer <= 0) {
        const ready = this.drones.getChildren().filter((d) => d.state === 'formation');
        if (ready.length > 0) {
          this.startDive(Phaser.Utils.Array.GetRandom(ready));
        }
        const base = Math.max(600, 1800 - this.waveInSector * 150) / this.diveScale;
        const remaining = Math.min(1, this.drones.countActive() / this.waveTotal);
        this.diveTimer = base * (0.4 + 0.6 * remaining);
      }
    }
  }

  // ------------------------------------------------------------------
  // THE BOSS
  // A core ringed by 8 rotating armor segments. Segments must all be
  // destroyed before the core can be damaged (GDD section 1).
  // ------------------------------------------------------------------
  startBoss() {
    const w = this.scale.width;
    const sectorBonusHp = this.sector - 1;

    this.boss = {
      state: 'enter',              // 'enter' | 'fight' | 'dead'
      x: w / 2,
      y: -110,
      time: 0,
      rotation: 0,
      spreadTimer: 2500,
      summonTimer: 6000,
      coreHp: 30 + 10 * sectorBonusHp,
      segments: []
    };

    // Core: invulnerable (dim) while armor remains.
    const core = this.add.circle(this.boss.x, this.boss.y, 24, 0x2b0808)
      .setStrokeStyle(3, 0x8a2a2a).setDepth(3);
    this.bossParts.add(core);
    core.role = 'core';
    addHalo(this, core, COLORS.boss, 1.6);
    this.boss.core = core;

    for (let i = 0; i < 8; i++) {
      const seg = this.add.rectangle(this.boss.x, this.boss.y, 16, 16, 0x2b0808)
        .setStrokeStyle(2, COLORS.boss).setDepth(3);
      this.bossParts.add(seg);
      seg.role = 'segment';
      seg.index = i;
      seg.hp = 3 + sectorBonusHp;
      addHalo(this, seg, COLORS.boss, 0.6);
      this.boss.segments.push(seg);
    }

    Audio.stopMusic();
    this.playSound('alarm');
    this.showMessage('WARNING\n\n' + BOSS_NAME + ' APPROACHING', 2600);
    this.time.delayedCall(1600, () => {
      if (this.boss && !this.gameEnded) Audio.playMusic(this, 'music_boss');
    });
  }

  updateBoss(dt) {
    const b = this.boss;
    if (!b || b.state === 'dead') return;
    const w = this.scale.width;
    const armored = b.segments.length > 0;
    b.time += dt;

    if (b.state === 'enter') {
      b.y += 70 * dt / 1000;
      if (b.y >= 150) {
        b.y = 150;
        b.state = 'fight';
        b.time = 0;
      }
    } else {
      // Sweep side to side; faster once its armor is gone.
      const pace = armored ? 0.6 : 0.95;
      b.x = w / 2 + Math.sin(b.time / 1000 * pace) * 130;
      b.y = 150 + Math.sin(b.time / 1000 * 1.1) * 18;
    }

    b.rotation += (armored ? 1.1 : 2.2) * dt / 1000;

    b.core.body.reset(b.x, b.y);
    syncHalo(b.core);

    b.segments.forEach((seg) => {
      const a = b.rotation + seg.index * (Math.PI * 2 / 8);
      seg.body.reset(b.x + Math.cos(a) * 58, b.y + Math.sin(a) * 58);
      seg.setRotation(a);
      syncHalo(seg);
    });

    if (b.state !== 'fight') return;

    // Attack 1: a fan of bullets aimed at the player.
    b.spreadTimer -= dt;
    if (b.spreadTimer <= 0) {
      const count = armored ? 5 : 7;
      const aim = Phaser.Math.Angle.Between(b.x, b.y, this.ship.x, this.ship.y);
      for (let i = 0; i < count; i++) {
        const angle = aim + (i - (count - 1) / 2) * 0.18;
        this.fireEnemyBullet(b.x, b.y + 26, angle, 220 * this.speedScale);
      }
      this.playSound('enemyshoot', { volume: 0.45, detune: -500 });
      b.spreadTimer = (armored ? 2200 : 1400) / this.speedScale;
    }

    // Attack 2: launch two Drones at the player.
    b.summonTimer -= dt;
    if (b.summonTimer <= 0) {
      [-1, 1].forEach((side) => {
        const vx = Phaser.Math.Clamp((this.ship.x - b.x) * 0.5, -120, 120) + side * 60;
        this.spawnLooseDrone(b.x + side * 30, b.y + 30, vx, 210 * this.speedScale);
      });
      b.summonTimer = 6500 / this.speedScale;
    }
  }

  hitBossPart(part) {
    const b = this.boss;
    if (!b || b.state === 'dead') return;

    // Bullets that hit the core while armor remains just glance off.
    if (part.role === 'core' && b.segments.length > 0) {
      burst(this, part.x, part.y + 20, 0x884444, 3, 80);
      return;
    }

    this.flash(part);
    this.playSound('bosshit');

    if (part.role === 'segment') {
      part.hp--;
      if (part.hp <= 0) {
        this.addCombo();
        this.addScore(this.points.segment, part.x, part.y);
        this.playSound('segment');
        burst(this, part.x, part.y, COLORS.boss, 12, 200);
        b.segments = b.segments.filter((s) => s !== part);
        part.destroy();
        if (b.segments.length === 0) {
          // Armor gone: the core lights up and becomes vulnerable.
          b.core.setStrokeStyle(3, COLORS.boss);
          b.core.halo.setScale(2.2);
          this.showMessage('CORE EXPOSED', 1200);
        }
      }
    } else {
      b.coreHp--;
      if (b.coreHp <= 0) this.defeatBoss();
    }
  }

  // Briefly flash a shape white when it takes damage.
  flash(shape) {
    shape.setFillStyle(0xffffff);
    this.time.delayedCall(50, () => {
      if (shape.active) shape.setFillStyle(0x2b0808);
    });
  }

  defeatBoss() {
    const b = this.boss;
    b.state = 'dead';
    this.addCombo();
    this.addScore(this.points.boss, b.x, b.y);

    // A chain of explosions, a screen flash, and the death roar.
    this.playSound('bossdeath');
    this.cameras.main.flash(300, 255, 120, 120);
    this.cameras.main.shake(500, 0.012);
    for (let i = 0; i < 6; i++) {
      this.time.delayedCall(i * 120, () => {
        burst(this, b.x + Phaser.Math.Between(-40, 40), b.y + Phaser.Math.Between(-40, 40),
          i % 2 ? COLORS.boss : 0xffffff, 20, 280);
      });
    }

    // The boss drops an Extra Life (GDD section 4.4).
    this.dropPowerup(b.x, b.y, 'life');
    b.core.destroy();
    Audio.stopMusic();

    // Sector bonus: 1,000 points per remaining life.
    const bonus = 1000 * this.lives;
    this.score += bonus;
    this.time.delayedCall(900, () => {
      if (this.gameEnded) return;
      this.playSound('sector');
      this.showMessage('SECTOR ' + this.sector + ' CLEARED\n\nLIFE BONUS ' + bonus, 2800);
      this.updateHud();
    });

    this.time.delayedCall(3800, () => {
      if (this.gameEnded) return;
      this.boss = null;
      this.enemyBullets.clear(true, true);
      Audio.playMusic(this, 'music_wave');
      this.startNextWave();
    });
    this.updateHud();
  }

  // ------------------------------------------------------------------
  // SCORING
  // ------------------------------------------------------------------
  addCombo() {
    // A kill within the combo window raises the multiplier.
    if (this.comboTimer > 0) {
      this.multiplier = Math.min(this.multiplier + 1, this.maxMultiplier);
    }
    this.comboTimer = this.comboWindow;
  }

  addScore(base, x, y) {
    const gained = base * this.multiplier;
    this.score += gained;
    // Floating score popup.
    const pop = this.add.text(x, y, String(gained), {
      fontFamily: FONT, fontSize: this.multiplier > 1 ? '14px' : '11px', color: '#ffffff'
    }).setOrigin(0.5).setDepth(6).setAlpha(0.85);
    this.tweens.add({ targets: pop, y: y - 30, alpha: 0, duration: 650, onComplete: () => pop.destroy() });
  }

  // ------------------------------------------------------------------
  // POWER-UPS
  // ------------------------------------------------------------------
  dropPowerup(x, y, forcedKind) {
    const kind = forcedKind || Phaser.Utils.Array.GetRandom(['spread', 'coolant', 'shield']);
    const letter = { spread: 'S', coolant: 'C', shield: 'O', life: '+' }[kind];
    const powerup = glowText(this.add.text(x, y, letter, {
      fontFamily: FONT, fontSize: '16px', color: '#1a1400',
      backgroundColor: kind === 'life' ? '#ffffff' : '#ffe14a', padding: { x: 5, y: 2 }
    }).setOrigin(0.5).setDepth(4), '#ffe14a');
    this.powerups.add(powerup);
    powerup.kind = kind;
    powerup.body.setVelocityY(kind === 'life' ? 70 : 90);
  }

  collectPowerup(powerup) {
    if (powerup.kind === 'life') {
      this.lives = Math.min(this.lives + 1, this.maxLives);
      this.playSound('extralife');
      this.showMessage('EXTRA LIFE', 1000);
      this.updateHud();
    } else if (powerup.kind === 'shield') {
      this.playSound('pickup');
      this.shielded = true;
    } else {
      // Spread and Coolant are timed; a new one replaces the old.
      this.playSound('pickup');
      this.activePower = powerup.kind;
      this.powerTimer = this.powerupTime;
    }
    burst(this, powerup.x, powerup.y, COLORS.powerup, 10, 120);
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
      const bullet = this.add.rectangle(this.ship.x, this.ship.y - 18, 3, 12, COLORS.playerBullet).setDepth(4);
      bullet.setAngle(deg + 90);
      this.bullets.add(bullet);                   // add to group first (sets up the body)...
      this.physics.velocityFromAngle(deg, this.bulletSpeed, bullet.body.velocity);   // ...then aim it
    });
    this.shotTimer = 60000 / this.fireRPM;          // ms until the next shot is allowed
    this.playSound('shoot', { volume: 0.22 });

    // Muzzle flash at the ship's nose.
    const muzzle = this.add.image(this.ship.x, this.ship.y - 16, 'glow')
      .setTint(COLORS.ship).setBlendMode(Phaser.BlendModes.ADD).setScale(0.35).setDepth(4);
    this.tweens.add({ targets: muzzle, alpha: 0, scale: 0.1, duration: 90, onComplete: () => muzzle.destroy() });

    this.heat += this.heatPerShot;
    if (this.heat >= 100) {
      this.heat = 100;
      this.overheatTimer = this.overheatLock;
      this.playSound('overheat');
    } else if (this.heat >= this.heatWarnAt && !this.heatWarned) {
      this.heatWarned = true;
      this.playSound('warn');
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
    this.ghostTimer = 0;

    // Dashing vents heat, so a dash can rescue a gun close to overheating.
    // (It doesn't cancel an overheat that has already happened.)
    if (this.overheatTimer <= 0) {
      this.heat = Math.max(0, this.heat - this.dashVent);
    }
    this.playSound('dash');
  }

  // Fading copy of the ship left behind during a dash.
  spawnGhost() {
    const ghost = this.add.triangle(this.ship.x, this.ship.y, 0, 26, 14, 0, 28, 26)
      .setStrokeStyle(2, COLORS.ship).setAngle(this.ship.angle).setAlpha(0.6).setDepth(2);
    this.tweens.add({ targets: ghost, alpha: 0, duration: 220, onComplete: () => ghost.destroy() });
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
      burst(this, this.ship.x, this.ship.y, COLORS.powerup, 16, 180);
      return;
    }

    this.playSound('hit');
    this.cameras.main.shake(220, 0.012);
    burst(this, this.ship.x, this.ship.y, COLORS.ship, 24, 260);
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
    this.ship.halo.setVisible(false);
    this.flame.setVisible(false);
    this.shieldRing.setVisible(false);
    this.showMessage('', 0);
    Audio.stopMusic();
    this.time.delayedCall(1500, () => {
      this.scene.start('GameOverScene', { score: this.score, wave: this.wave, sector: this.sector });
    });
  }

  togglePause() {
    if (this.gameEnded) return;
    this.paused = !this.paused;
    if (this.paused) {
      this.physics.pause();
      this.time.paused = true;
      this.tweens.pauseAll();
      if (Audio.current) Audio.current.pause();
      this.messageText.setVisible(false);
      this.pauseText.setVisible(true);
    } else {
      this.physics.resume();
      this.time.paused = false;
      this.tweens.resumeAll();
      if (Audio.current) Audio.current.resume();
      this.messageText.setVisible(true);
      this.pauseText.setVisible(false);
    }
  }

  // ------------------------------------------------------------------
  // HUD
  // ------------------------------------------------------------------
  createHud() {
    const w = this.scale.width;
    const h = this.scale.height;
    const hud = { fontFamily: FONT, fontSize: '16px', color: '#cfe8f0' };

    this.scoreText = this.add.text(12, 10, '', hud).setDepth(10);
    this.multText = glowText(this.add.text(12, 30, '', { ...hud, fontSize: '15px', color: '#ffffff' }), '#ffe14a').setDepth(10);
    this.livesText = this.add.text(w - 12, 10, '', { ...hud, color: '#33ddff' }).setOrigin(1, 0).setDepth(10);
    this.waveText = this.add.text(w / 2, 10, '', { ...hud, fontSize: '13px', color: '#7f8c99' }).setOrigin(0.5, 0).setDepth(10);
    this.audioText = this.add.text(w - 12, 30, '', { ...hud, fontSize: '11px', color: '#7f8c99' }).setOrigin(1, 0).setDepth(10);
    this.messageText = glowText(this.add.text(w / 2, h / 2, '', {
      fontFamily: FONT, fontSize: '22px', color: '#ffffff', align: 'center'
    }).setOrigin(0.5).setDepth(10), '#33ddff');

    this.pauseText = glowText(this.add.text(w / 2, h / 2,
      'PAUSED\n\nP / ESC   resume\nQ   quit to title\nM   mute all\nN   music on/off', {
        fontFamily: FONT, fontSize: '18px', color: '#ffffff', align: 'center', lineSpacing: 6,
        backgroundColor: '#0d1418cc', padding: { x: 24, y: 18 }
      }).setOrigin(0.5).setDepth(20), '#33ddff').setVisible(false);

    // Heat gauge: an outline with a fill that scales from 0 to full width.
    this.add.rectangle(12, h - 16, 140, 12).setOrigin(0, 0.5).setStrokeStyle(1, 0x6f8a95).setDepth(10);
    this.heatFill = this.add.rectangle(13, h - 16, 138, 10, COLORS.ship).setOrigin(0, 0.5).setDepth(10);
    this.heatLabel = this.add.text(160, h - 16, 'HEAT', { ...hud, fontSize: '13px' }).setOrigin(0, 0.5).setDepth(10);
    this.powerText = glowText(this.add.text(w / 2 + 50, h - 16, '', { ...hud, fontSize: '13px', color: '#ffe14a' }), '#ffe14a')
      .setOrigin(0.5).setDepth(10);

    // Dash meter: fills as the dash recharges.
    this.add.rectangle(w - 60, h - 16, 48, 6).setOrigin(0, 0.5).setStrokeStyle(1, 0x6f8a95).setDepth(10);
    this.dashFill = this.add.rectangle(w - 59, h - 16, 46, 4, COLORS.ship).setOrigin(0, 0.5).setDepth(10);
    this.dashLabel = this.add.text(w - 66, h - 16, 'DASH', { ...hud, fontSize: '13px' }).setOrigin(1, 0.5).setDepth(10);

    this.updateHud();
  }

  showMessage(text, duration) {
    this.messageText.setText(text);
    this.messageTimer = duration;
  }

  updateHud() {
    this.scoreText.setText('SCORE ' + this.score);
    this.multText.setText(this.multiplier > 1 ? 'x' + this.multiplier : '');
    this.livesText.setText('▲ '.repeat(Math.max(this.lives, 0)).trim());
    this.waveText.setText(this.wave > 0 ? 'SECTOR ' + this.sector + ' · WAVE ' + this.waveInSector : '');
    const notes = [];
    if (this.sound.mute) notes.push('MUTED');
    else if (!Audio.musicOn()) notes.push('MUSIC OFF');
    this.audioText.setText(notes.join(' '));
  }

  updateGauges() {
    // Heat: cyan when cool, yellow when warm, red near the limit, flashing white when locked.
    const overheated = this.overheatTimer > 0;
    let color = COLORS.ship;
    if (this.heat >= this.heatWarnAt) color = 0xff4444;
    else if (this.heat >= 50) color = 0xffd23c;
    if (overheated) color = Math.floor(this.overheatTimer / 120) % 2 ? 0xffffff : 0xff4444;
    this.heatFill.setScale(this.heat / 100, 1).setFillStyle(color);
    this.heatLabel.setText(overheated ? 'OVERHEAT' : 'HEAT');
    this.heatLabel.setColor(overheated ? '#ff6a6a' : '#cfe8f0');
    if (this.heat < this.heatWarnAt - 10) this.heatWarned = false;

    const dashReady = 1 - Math.max(0, this.dashCooldownTimer) / this.dashCooldown;
    this.dashFill.setScale(dashReady, 1).setAlpha(dashReady >= 1 ? 1 : 0.45);
    this.dashLabel.setColor(dashReady >= 1 ? '#cfe8f0' : '#55626a');

    const names = { spread: 'SPREAD', coolant: 'COOLANT' };
    this.powerText.setText(this.activePower ? names[this.activePower] + ' ' + Math.ceil(this.powerTimer / 1000) : '');

    this.shieldRing.setVisible(this.shielded).setPosition(this.ship.x, this.ship.y);
  }

  // ------------------------------------------------------------------
  // MAIN LOOP
  // ------------------------------------------------------------------
  update(time, delta) {
    if (this.paused || this.gameEnded) return;
    const dt = delta;

    this.stars.update(dt);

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
      this.ghostTimer -= dt;
      if (this.ghostTimer <= 0) {
        this.spawnGhost();
        this.ghostTimer = 25;
      }
    } else if (left && !right) {
      this.ship.body.setVelocityX(-this.shipSpeed);
    } else if (right && !left) {
      this.ship.body.setVelocityX(this.shipSpeed);
    } else {
      this.ship.body.setVelocityX(0);
    }

    // ---- Ship appearance: tilt into turns, flicker the engine,
    // flash while invulnerable, dim while dashing ----
    const tilt = Phaser.Math.Clamp(this.ship.body.velocity.x / this.shipSpeed * 9, -16, 16);
    this.ship.setAngle(Phaser.Math.Linear(this.ship.angle, tilt, 0.25));
    this.flame.setPosition(this.ship.x, this.ship.y + 19).setScale(1, Phaser.Math.FloatBetween(0.6, 1.25));

    if (this.invulnTimer > 0) {
      this.invulnTimer -= dt;
      this.ship.setAlpha(Math.floor(this.invulnTimer / 100) % 2 ? 0.25 : 1);
    } else {
      this.ship.setAlpha(this.dashTimer > 0 ? 0.5 : 1);
    }
    syncHalo(this.ship);
    this.flame.setAlpha(this.ship.alpha * 0.8);

    // ---- Enemies ----
    this.updateDrones(dt);
    this.updateBoss(dt);

    // ---- Next wave after a short pause ----
    if (this.waveDelay > 0) {
      this.waveDelay -= dt;
      if (this.waveDelay <= 0) this.startNextWave();
    }

    // ---- Cleanup: anything that leaves the screen ----
    const w = this.scale.width;
    const h = this.scale.height;
    this.bullets.getChildren().slice().forEach((b) => {
      if (b.y < -20 || b.x < -20 || b.x > w + 20) b.destroy();
    });
    this.enemyBullets.getChildren().slice().forEach((b) => {
      if (b.y > h + 20 || b.y < -40 || b.x < -20 || b.x > w + 20) b.destroy();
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
    this.finalSector = data.sector || 1;
  }

  create() {
    const w = this.scale.width;
    const h = this.scale.height;
    this.stars = new Starfield(this, 50);
    this.sound.play('gameover', { volume: 0.5 });

    const best = loadNumber('swarmlineHighScore');
    const isNewBest = this.finalScore > best;
    if (isNewBest) saveNumber('swarmlineHighScore', this.finalScore);

    glowText(this.add.text(w / 2, h * 0.27, 'GAME OVER', {
      fontFamily: FONT, fontSize: '46px', color: '#ffb3b3'
    }).setOrigin(0.5), '#ff3b3b');

    this.add.text(w / 2, h * 0.35, 'The line has fallen.', {
      fontFamily: FONT, fontSize: '16px', color: '#8a95a0'
    }).setOrigin(0.5);

    const waveInSector = ((this.finalWave - 1) % 5) + 1;
    const stats = this.add.text(w / 2, h * 0.5,
      'SCORE    ' + this.finalScore + '\n' +
      'REACHED  SECTOR ' + this.finalSector + ' · WAVE ' + waveInSector + '\n\n' +
      (isNewBest ? 'NEW HIGH SCORE!' : 'HIGH SCORE  ' + best), {
        fontFamily: FONT, fontSize: '18px', color: isNewBest ? '#ffffff' : '#cfe8f0',
        align: 'center', lineSpacing: 6
      }).setOrigin(0.5);
    if (isNewBest) glowText(stats, '#ffe14a');

    const prompt = glowText(this.add.text(w / 2, h * 0.72, 'Press ENTER to try again', {
      fontFamily: FONT, fontSize: '20px', color: '#ffffff'
    }).setOrigin(0.5), '#33ddff');
    this.tweens.add({ targets: prompt, alpha: 0.25, duration: 700, yoyo: true, repeat: -1 });

    this.add.text(w / 2, h * 0.79, 'ESC for title screen', {
      fontFamily: FONT, fontSize: '14px', color: '#7f8c99'
    }).setOrigin(0.5);

    this.input.keyboard.once('keydown-ENTER', () => this.scene.start('GameScene', { startWave: 1 }));
    this.input.keyboard.once('keydown-ESC', () => this.scene.start('TitleScene'));
    this.input.keyboard.on('keydown-M', () => Audio.toggleMute(this));
  }

  update(time, delta) {
    this.stars.update(delta);
  }
}

// =====================================================================
// GAME CONFIG
// =====================================================================
const config = {
  type: Phaser.AUTO,
  width: 480,
  height: 720,
  backgroundColor: '#070b10',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH
  },
  physics: {
    default: 'arcade',
    arcade: { debug: false }   // true shows hitboxes
  },
  scene: [BootScene, TitleScene, GameScene, GameOverScene]
};

const game = new Phaser.Game(config);
