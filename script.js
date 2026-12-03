/* jshint esversion: 6 */
/* globals Phaser, EasyStar */
/*
 Final Project
 Version 0.1
 James Pierce, Michael Pearson

 Prototype goal: test the core player actions, moving the ship
 and firing at a formation. Everything is a plain gray shape
 (greybox); the neon art style comes later.
*/

class TitleScene extends Phaser.Scene {
  constructor() {
    super('TitleScene');
  }

  create() {
    const w = this.scale.width;
    const h = this.scale.height;
    const font = { fontFamily: 'monospace', color: '#ffffff' };

    this.add.text(w / 2, h * 0.3, 'SWARMLINE', { ...font, fontSize: '48px' })
      .setOrigin(0.5);

    this.add.text(w / 2, h * 0.5,
      '← / →  or  A / D   move\nSPACE (tap)   fire', {
        ...font, fontSize: '18px', color: '#aaaaaa', align: 'center'
      }).setOrigin(0.5);

    const prompt = this.add.text(w / 2, h * 0.7, 'Press ENTER to start',
      { ...font, fontSize: '20px' }).setOrigin(0.5);

    // Pulse the prompt so the screen doesn't look frozen.
    this.tweens.add({
      targets: prompt, alpha: 0.2, duration: 700, yoyo: true, repeat: -1
    });

    // Enter starts the game. (Not Space, so the first shot isn't fired
    // by the same key press.)
    this.input.keyboard.once('keydown-ENTER', () => {
      this.scene.start('GameScene');
    });
  }
}

// =====================================================================
// GAME SCENE: the prototype itself
// =====================================================================
class GameScene extends Phaser.Scene {
  constructor() {
    super('GameScene');
  }

  create() {
    const w = this.scale.width;
    const h = this.scale.height;

    // Tuning values, gathered here so they're easy to adjust in playtests.
    this.shipSpeed = 320;     // pixels per second
    this.bulletSpeed = 650;   // pixels per second
    this.minShotGap = 80;     // ms; stops key-repeat/macro spam, unnoticeable to a human
    this.lastShot = 0;
    this.score = 0;

    // ---- Player ship: an upward-pointing gray triangle ----
    // Shape objects are drawn directly; no textures needed.
    this.ship = this.add.triangle(w / 2, h - 40, 0, 24, 20, 0, 40, 24, 0xaaaaaa);
    this.physics.add.existing(this.ship);
    this.ship.body.setCollideWorldBounds(true);

    // ---- Bullets: a physics group, filled as the player fires ----
    this.bullets = this.physics.add.group();

    // ---- Targets: 6 x 2 formation of gray diamonds (stand-ins for Drones) ----
    this.drones = this.physics.add.staticGroup();
    this.buildFormation();

    // ---- HUD ----
    this.scoreText = this.add.text(12, 10, 'SCORE 0',
      { fontFamily: 'monospace', fontSize: '16px', color: '#cccccc' });
    this.add.text(w - 12, 10, 'PROTOTYPE',
      { fontFamily: 'monospace', fontSize: '16px', color: '#666666' }).setOrigin(1, 0);
    this.clearedText = this.add.text(w / 2, h / 2, '', {
      fontFamily: 'monospace', fontSize: '20px', color: '#ffffff', align: 'center'
    }).setOrigin(0.5);

    // ---- Controls ----
    this.cursors = this.input.keyboard.createCursorKeys();
    this.keys = this.input.keyboard.addKeys('A,D,R');

    // Firing: one shot per tap. Listening for the keydown event catches
    // every press, even very fast ones. e.repeat is true for the
    // auto-repeat a held key produces, so holding Space doesn't autofire.
    this.input.keyboard.on('keydown-SPACE', (e) => {
      if (!e.repeat && this.time.now > this.lastShot + this.minShotGap) {
        this.fire(this.time.now);
      }
    });

    // ---- Collisions: bullet hits drone ----
    this.physics.add.overlap(this.bullets, this.drones, (bullet, drone) => {
      bullet.destroy();
      drone.destroy();
      this.score += 100;
      this.scoreText.setText('SCORE ' + this.score);

      if (this.drones.countActive() === 0) {
        this.clearedText.setText('FORMATION CLEARED\n\nPress R to reset');
      }
    });
  }

  // Lay out the target formation, centered across the top of the screen.
  buildFormation() {
    const cols = 6;
    const rows = 2;
    const spacing = 60;
    const startX = this.scale.width / 2 - ((cols - 1) * spacing) / 2;  // = 90 at 480 wide

    for (let col = 0; col < cols; col++) {
      for (let row = 0; row < rows; row++) {
        // A square rotated 45 degrees reads as a diamond.
        const drone = this.add.rectangle(startX + col * spacing, 120 + row * spacing,
          22, 22, 0x777777).setAngle(45);
        this.drones.add(drone);
      }
    }
  }

  fire(time) {
    const bullet = this.add.rectangle(this.ship.x, this.ship.y - 18, 4, 12, 0xffffff);
    this.bullets.add(bullet);            // add to the group first: it sets up the body...
    bullet.body.setVelocityY(-this.bulletSpeed);  // ...then give it speed (negative = up)
    this.lastShot = time;
  }

  update() {
    // ---- Movement: arrows or A/D ----
    const left = this.cursors.left.isDown || this.keys.A.isDown;
    const right = this.cursors.right.isDown || this.keys.D.isDown;

    if (left && !right) {
      this.ship.body.setVelocityX(-this.shipSpeed);
    } else if (right && !left) {
      this.ship.body.setVelocityX(this.shipSpeed);
    } else {
      this.ship.body.setVelocityX(0);
    }

    // ---- Cleanup: remove bullets that leave the top of the screen ----
    this.bullets.getChildren().slice().forEach((bullet) => {
      if (bullet.y < -20) {
        bullet.destroy();
      }
    });

    // ---- Reset for playtesting ----
    if (Phaser.Input.Keyboard.JustDown(this.keys.R)) {
      this.scene.restart();
    }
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
    mode: Phaser.Scale.FIT,               // shrink/grow to fit the window
    autoCenter: Phaser.Scale.CENTER_BOTH  // keep it centered
  },
  physics: {
    default: 'arcade',
    arcade: { debug: false }   // true shows hitboxes
  },
  scene: [TitleScene, GameScene]
};

const game = new Phaser.Game(config);