/* jshint esversion: 6 */
/* globals Phaser, EasyStar */
/*
 Final Project
 Version 0.1
 James Pierce, Michael Pearson
*/

class TitleScene extends Phaser.Scene {
    constructor() {
        super({ key: 'TitleScene' });
    }

    create() {
      const w = this.scale.width;
      const h = this.scale.height;

      this.add.text(w / 2, h * 0.3, 'SWARMLINE', {
         fontSize: '40px', 
         color: '#ffffff' 
        }).setOrigin(0.5);

      this.add.text(w / 2, h * 0.5,
        '←/→ or A/D to move, SPACE to shoot', {
          fontSize: '18px',
          color: '#ffffff',
          align: 'center'
        }).setOrigin(0.5);

      this.add.text(w / 2, h * 0.7,
        'Press SPACE to start', {
          fontSize: '20px',
          color: '#ffffff',
        }).setOrigin(0.5);

      this.input.keyboard.once('keydown-SPACE', () => {
        this.scene.start('GameScene');
      });
    }
  }

 class GameScene extends Phaser.Scene {
    constructor() {
      super({ key: 'GameScene' });
    }

    create() {

      const g = this.add.graphics();

      g.fillStyle(0xaaaaaa);
      g.fillTriangle(20, 0, 40, 24, 0, 24);
      g.generateTexture('lance', 40, 24);
      g.clear();

      g.fillStyle(0xffffff);
      g.fillRect(0, 0, 4, 12);
      g.generateTexture('bullet', 4, 12);
      g.clear();

      g.fillStyle(0x777777);
      g.fillPoints([
        { x: 15, y: 0 },   
        { x: 30, y: 15 },  
        { x: 15, y: 30 },  
        { x: 0,  y: 15 }   
      ], true);
      g.generateTexture('drone', 30, 30);

      g.destroy();

      this.lance = this.physics.add.sprite(this.scale.width /2, this.scale.height - 40, 'lance');
      this.lance.setCollideWorldBounds(true);

      this.bullet = this.physics.add.group({
        defaultKey: 'bullet',
        maxSize: 20
    });

      this.drone = this.physics.add.staticGroup();
      for (let col = 0; col < 6; col++) {
        for (let row = 0; row < 2; row++) {
          this.drone.create(90 + col * 60, 120 + row * 60, 'drone');
        }
      }

      this.cursor = this.input.keyboard.createCursorKeys();
      this.keys = this.input.keyboard.addKeys('A,D');

      this.lastshot = 0;
      this.shotDelay = 60;
    }
  }

  const config = {
    type: Phaser.AUTO,
    width: 480,
    height: 720,
    backgroundColor: '#000',
    physics: {
      default: 'arcade',
    },
    scene: [TitleScene, GameScene]
  };

  new Phaser.Game(config)
