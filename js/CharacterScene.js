import { startFygarWindup, cancelFygarWindup, WINDUP_MS } from './FygarWindup.js';
import GameAudio from './GameAudio.js';
import { WIDTH, HEIGHT, ACTOR_SIZE } from './config.js';
import DigDugFont from './DigDugFont.js';

const ACTOR_Y = 340;
const POOKA_X = 128;
const FYGAR_X = 368;
const DIGGER_X = 248;

export default class CharacterScene extends Phaser.Scene {
    constructor() {
        super('Characters');
    }

    preload() {
        GameAudio.preload(this);
        this.load.spritesheet('character-hose', 'assets/sprites/digger hose.png', {
            frameWidth: 32, frameHeight: 8
        });
    }

    create() {
        this.audio = new GameAudio(this);
        this.cameras.main.setBackgroundColor('#000000');
        this.font = new DigDugFont(this);
        for (const [x, label, value] of [
            [WIDTH / 6, '1UP', this.registry.get('score') ?? 0],
            [WIDTH / 2, 'HIGH SCORE', this.registry.get('highScore') ?? 0]
        ]) {
            this.font.add(x, 0, label).setOrigin(0.5, 0).setTint(0xff0000);
            this.font.add(x, 16, String(value).padStart(2, '0')).setOrigin(0.5, 0);
        }
        const title = this.add.image(WIDTH / 2, 124, 'title').setOrigin(0.5, 0);
        title.setDisplaySize(WIDTH * 0.84, 100);
        this.font.add(WIDTH / 2, 258, 'CHARACTER').setOrigin(0.5, 0).setTint(0xffff00);
        this.font.add(POOKA_X, 372, 'POOKA').setOrigin(0.5, 0).setTint(0xffff00);
        this.font.add(FYGAR_X, 372, 'FYGAR').setOrigin(0.5, 0).setTint(0xffff00);
        this.font.add(WIDTH / 2 + 12, 454, '1982 NAMCO LTD').setOrigin(0.5, 0);
        // The supplied bitmap font has no copyright or punctuation glyphs.
        this.add.graphics().lineStyle(2, 0xffffff).strokeCircle(96, 462, 8)
            .fillStyle(0xffffff).fillRect(398, 466, 4, 4);
        this.font.add(96, 462, 'C', 10).setOrigin(0.5);
        const namco = this.add.image(WIDTH / 2 + 20, 494, 'namco');
        namco.setDisplaySize(124, 20);
        this.font.add(16, HEIGHT - 26, `CREDIT  ${this.registry.get('credits') ?? 0}`);
        this.font.add(WIDTH - 16, HEIGHT - 26, `ROUND ${this.registry.get('round') ?? 1}`)
            .setOrigin(1, 0);

        this.pooka = this.add.sprite(POOKA_X, ACTOR_Y + ACTOR_SIZE / 2, 'pooka', 0)
            .setOrigin(0.5, 1).setScale(ACTOR_SIZE / 15).setVisible(false);
        this.fygar = this.add.sprite(FYGAR_X, ACTOR_Y + ACTOR_SIZE / 2, 'fygar', 3)
            .setOrigin(0.5, 1).setScale(ACTOR_SIZE / 15).setFlipX(true).setVisible(false);
        this.digger = this.add.sprite(DIGGER_X, ACTOR_Y, 'digger', 0)
            .setDisplaySize(ACTOR_SIZE, ACTOR_SIZE).setVisible(false);
        this.hose = this.add.sprite(0, ACTOR_Y, 'character-hose', 0)
            .setOrigin(0, 0.5).setVisible(false);
        this.fygarInflating = false;
        this.fireReadyAt = this.time.now + 3000;
        this.nextFireAt = this.time.now + Phaser.Math.Between(4000, 8000);
        this.fire = this.add.sprite(FYGAR_X - ACTOR_SIZE / 2, ACTOR_Y, 'fygar-fire', 0)
            .setOrigin(1, 0.5).setScale(ACTOR_SIZE / 15).setFlipX(true).setVisible(false);
        this.fire.on('animationcomplete', () => {
            this.stopFygarFire();
            if (this.fygar.visible && !this.fygarInflating) this.fygar.play('fygar-march');
        });
        this.time.delayedCall(1500, () => {
            this.pooka.setVisible(true).play('pooka-march');
            this.fygar.setVisible(true).play('fygar-march');
        });
        this.time.delayedCall(3000, () => this.digger.setVisible(true).setFlipX(true));
        this.time.delayedCall(4000, () => this.demonstratePump(this.pooka, [5, 6, 7, 8], '200', '500'));
        this.time.delayedCall(8000, () => this.demonstratePump(this.fygar, [8, 9, 10, 11], '400', '1000'));
        this.time.delayedCall(14000, () => this.scene.start('Splash'));

        const start = () => this.scene.start('Game');
        this.input.keyboard.once('keydown-SPACE', start);
        this.input.keyboard.once('keydown-ENTER', start);
        this.input.once('pointerdown', start);
        this.events.once('shutdown', () => {
            this.input.keyboard.off('keydown-SPACE', start);
            this.input.keyboard.off('keydown-ENTER', start);
            this.input.off('pointerdown', start);
        });
    }

    update(time) {
        if (!this.fygar.visible || this.fygarInflating || this.fire.visible || this.fygar.fireWindup || time < this.fireReadyAt) return;
        const direction = this.fygar.flipX ? -1 : 1;
        const facingDigger = this.digger.visible && (this.digger.x - this.fygar.x) * direction > 0 &&
            Math.abs(this.digger.y - (this.fygar.y - ACTOR_SIZE / 2)) <= ACTOR_SIZE / 2;
        if (!facingDigger && time < this.nextFireAt) return;
        startFygarWindup(this, this.fygar, () => {
            this.fygar.anims.stop();
            this.fire.setPosition(this.fygar.x + direction * ACTOR_SIZE / 2, this.fygar.y - ACTOR_SIZE / 2)
                .setOrigin(direction > 0 ? 0 : 1, 0.5).setFlipX(this.fygar.flipX)
                .setVisible(true).play('fygar-breathe-fire');
            this.audio.play('flame');
        });
    }

    stopFygarFire() {
        cancelFygarWindup(this.fygar);
        this.fire.anims.stop();
        this.fire.setVisible(false);
        this.fireReadyAt = this.time.now + 3000;
        this.nextFireAt = this.time.now + Phaser.Math.Between(4000, 8000);
    }

    demonstratePump(enemy, frames, minimum, maximum) {
        if (enemy === this.fygar) {
            this.fygarInflating = true;
            this.stopFygarFire();
        }
        const direction = enemy.x < DIGGER_X ? -1 : 1;
        this.digger.setFlipX(direction < 0);
        enemy.anims.stop();
        const reach = Math.abs(enemy.x - DIGGER_X) - ACTOR_SIZE;
        this.hose.setPosition(DIGGER_X + direction * ACTOR_SIZE / 2, ACTOR_Y)
            .setAngle(direction < 0 ? 180 : 0).setDisplaySize(reach, 8 * ACTOR_SIZE / 15);
        frames.forEach((frame, index) => {
            this.time.delayedCall(index * 600, () => {
                this.audio.play('shot');
                this.audio.play(index === frames.length - 1 ? 'burst' : 'pump');
                enemy.setFrame(frame);
                this.digger.setFrame(index % 2);
                this.hose.setFrame(0).setVisible(true);
                this.time.delayedCall(80, () => this.hose.setFrame(1));
                this.time.delayedCall(160, () => this.hose.setFrame(2));
                this.time.delayedCall(280, () => {
                    this.hose.setVisible(false);
                    this.digger.setFrame(0);
                });
            });
        });
        this.time.delayedCall(2200, () => {
            enemy.setVisible(false);
            this.showScoreRange(enemy.x, minimum, maximum);
        });
    }

    showScoreRange(x, minimum, maximum) {
        const color = 0x55cddd;
        this.font.add(x - 12, ACTOR_Y, minimum, 14).setOrigin(1, 0.5).setTint(color);
        this.font.add(x + 12, ACTOR_Y, maximum, 14).setOrigin(0, 0.5).setTint(color);
        this.add.graphics().lineStyle(2, 0xffffff).beginPath()
            .moveTo(x - 8, ACTOR_Y + 2).lineTo(x - 4, ACTOR_Y - 2)
            .lineTo(x + 4, ACTOR_Y + 2).lineTo(x + 8, ACTOR_Y - 2).strokePath();
    }
}
