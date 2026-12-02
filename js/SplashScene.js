import { startFygarWindup, cancelFygarWindup, WINDUP_MS } from './FygarWindup.js';
import GameAudio from './GameAudio.js';
import { WIDTH, HEIGHT, ACTOR_SIZE, WORLD_CELL_SIZE } from './config.js';
import DigDugFont from './DigDugFont.js';
import SoilGrid from './SoilGrid.js';
import SoilEdges from './SoilEdges.js';

const GROUND_Y = 96; // Bottom of the blue sky strip in splash.png.
const SURFACE_Y = GROUND_Y - ACTOR_SIZE / 2;
const TUNNEL_LEFT = WORLD_CELL_SIZE * 1.5;
const TUNNEL_RIGHT = WIDTH - WORLD_CELL_SIZE * 1.5;
const TUNNEL_DEPTH = WORLD_CELL_SIZE * 3.5;
const FALL_GRAVITY = 420; // Pixels per second squared.

export default class SplashScene extends Phaser.Scene {
    constructor() {
        super('Splash');
    }

    preload() {
        GameAudio.preload(this);
        this.load.image('splash', 'assets/images/splash.png');
        this.load.image('title', 'assets/images/title.png');
        this.load.image('namco', 'assets/images/namco.png');
        this.load.image('fygar-fire', 'assets/sprites/fygar fire.png');
        this.load.spritesheet('fygar', 'assets/sprites/Fygar.png', {
            frameWidth: 26, frameHeight: 26
        });
        this.load.spritesheet('pooka', 'assets/sprites/pooka.png', {
            frameWidth: 26, frameHeight: 23
        });
        this.load.spritesheet('digger', 'assets/sprites/Digger.png', {
            frameWidth: 16,
            frameHeight: 16,
            endFrame: 9
        });
        DigDugFont.preload(this);
    }

    create() {
        this.audio = new GameAudio(this);
        this.processionStarted = false;
        this.processionFrozen = false;
        this.pitCollapsed = false;
        this.font = new DigDugFont(this);
        this.createPlaceholderTextures();

        this.add.image(WIDTH / 2, HEIGHT / 2, 'splash')
            .setDisplaySize(WIDTH, HEIGHT);
        // Keep excavated pixels behind Digger and the foreground text.
        this.tunnel = this.add.renderTexture(0, 0, WIDTH, HEIGHT).setOrigin(0);
        this.soil = new SoilGrid(WIDTH, GROUND_Y, HEIGHT);
        const soilColor = this.textures.getPixel(10, 300, 'splash').color;
        this.soilEdges = new SoilEdges(this, this.soil, () => soilColor);
        this.createScoreDisplay();
        this.createCreditAndRoundDisplay();

        const title = this.add.image(WIDTH / 2, GROUND_Y, 'title').setOrigin(0.5, 0);
        title.setScale(WIDTH * 0.7 / title.width);
        this.title = title;
        this.createWalkingDigger();

        this.font.add(WIDTH / 2, HEIGHT * 0.85,
            'PRESS SPACE ENTER OR CLICK TO START\n\n\ARROW KEYS TO MOVE', 16)
            .setScale(0.7, 1)
            .setCenterAlign()
            .setOrigin(0.5);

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

    createWalkingDigger() {
        if (!this.anims.exists('digger-walk-left')) {
            this.anims.create({
                key: 'digger-walk-left',
                frames: this.anims.generateFrameNumbers('digger', { start: 0, end: 1 }),
                frameRate: 8,
                repeat: -1
            });
        }

        if (!this.anims.exists('digger-dig')) {
            this.anims.create({
                key: 'digger-dig',
                frames: this.anims.generateFrameNumbers('digger', { start: 2, end: 3 }),
                frameRate: 8,
                repeat: -1
            });
        }

        this.digger = this.physics.add.sprite(WIDTH - WORLD_CELL_SIZE / 2, SURFACE_Y, 'digger', 0)
            .setDisplaySize(ACTOR_SIZE, ACTOR_SIZE)
            .setFlipX(true)
            .setVelocity(-60, 0)
            .play('digger-walk-left');
        this.previousDiggerPosition = { x: this.digger.x, y: this.digger.y };
    }

    startProcession() {
        this.processionStarted = true;
        for (const [key, texture, start, end] of [
            ['fygar-march', 'fygar', 3, 4],
            ['pooka-march', 'pooka', 0, 1]
        ]) {
            if (!this.anims.exists(key)) {
                this.anims.create({
                    key,
                    frames: this.anims.generateFrameNumbers(texture, { start, end }),
                    frameRate: 8,
                    repeat: -1
                });
            }
        }

        const gap = WORLD_CELL_SIZE;
        const logoWidth = WORLD_CELL_SIZE * 3.5;
        const logoX = ACTOR_SIZE / 2 + gap + logoWidth / 2;
        const pookaX = logoX + logoWidth / 2 + gap + ACTOR_SIZE / 2;
        const procession = this.add.container(WIDTH - WORLD_CELL_SIZE / 2, GROUND_Y);
        const fygar = this.add.sprite(0, 0, 'fygar', 3)
            .setOrigin(0.5, 1)
            .setScale(ACTOR_SIZE / 15)
            .setFlipX(true)
            .play('fygar-march');
        const logo = this.add.image(logoX, 0, 'namco').setOrigin(0.5, 1);
        logo.setScale(logoWidth / logo.width);
        const pooka = this.add.sprite(pookaX, 0, 'pooka', 0)
            .setOrigin(0.5, 1)
            .setScale(ACTOR_SIZE / 15)
            .setFlipX(true)
            .play('pooka-march');
        procession.add([fygar, logo, pooka]);

        const fireTexture = this.textures.get('fygar-fire');
        for (const [index, x, width] of [[0, 0, 16], [1, 16, 32], [2, 48, 48]]) {
            if (!fireTexture.has(index)) fireTexture.add(index, 0, x, 0, width, 16);
        }
        if (!this.anims.exists('fygar-breathe-fire')) {
            this.anims.create({
                key: 'fygar-breathe-fire',
                frames: this.anims.generateFrameNumbers('fygar-fire', { frames: [0, 1, 2, 1] }),
                frameRate: 6,
                repeat: 1 // Two complete breaths.
            });
        }
        const fire = this.add.sprite(-ACTOR_SIZE / 2, -ACTOR_SIZE / 2, 'fygar-fire', 0)
            .setOrigin(1, 0.5)
            .setScale(fygar.scaleX, fygar.scaleY)
            .setFlipX(fygar.flipX)
            .setVisible(false);
        procession.add(fire);
        this.procession = procession;
        this.processionFygar = fygar;
        this.processionPooka = pooka;
        this.processionFire = fire;
        // Center the whole group naturally, with Namco between the two enemies.
        this.processionEndX = WIDTH / 2 - logoX;
        const diggerBottom = GROUND_Y + TUNNEL_DEPTH;
        const remainingDistance = Math.max(0, diggerBottom - this.digger.y) +
            (TUNNEL_RIGHT - this.digger.x) + (diggerBottom - SURFACE_Y);
        const fireSeconds = 2 * 4 / 6 + WINDUP_MS / 1000;
        // Arrive just before resurfacing, allowing for frame timing at the turns.
        const marchingSeconds = Math.max(1, remainingDistance / 60 - fireSeconds - 0.4);
        this.processionSpeed = (procession.x - this.processionEndX) / marchingSeconds;

        this.tweens.add({
            targets: procession,
            x: WIDTH / 2,
            duration: (procession.x - WIDTH / 2) / this.processionSpeed * 1000,
            ease: 'Linear',
            onComplete: () => {
                fygar.anims.stop();
                pooka.anims.stop();
                fire.once('animationcomplete', () => this.resumeProcession());
                startFygarWindup(this, fygar, () => {
                    fire.setVisible(true).play('fygar-breathe-fire');
                    this.audio.play('flame');
                });
            }
        });
    }

    resumeProcession() {
        if (this.processionFrozen) return;
        this.processionFire.anims.stop();
        this.processionFire.setVisible(false);
        this.processionFygar.play('fygar-march');
        this.processionPooka.play('pooka-march');
        const procession = this.procession;
        this.tweens.add({
            targets: procession,
            x: this.processionEndX,
            duration: (procession.x - this.processionEndX) / this.processionSpeed * 1000,
            ease: 'Linear',
            onComplete: () => this.freezeProcession()
        });
    }

    freezeProcession() {
        this.processionFrozen = true;
        if (!this.procession?.active) return;
        this.tweens.killTweensOf(this.procession);
        cancelFygarWindup(this.processionFygar);
        this.processionFygar.anims.pause();
        this.processionPooka.anims.pause();
        this.processionFire.anims.pause();
    }

    collapseTitlePit() {
        if (this.pitCollapsed) return;
        this.pitCollapsed = true;
        this.time.delayedCall(2800, () => this.scene.start('Characters'));
        this.freezeProcession();

        const pitLeft = TUNNEL_LEFT - ACTOR_SIZE / 2;
        const pitRight = TUNNEL_RIGHT + ACTOR_SIZE / 2;
        const pitBottom = GROUND_Y + TUNNEL_DEPTH + ACTOR_SIZE / 2;
        this.tunnel.fill(0x000000, 1, pitLeft, GROUND_Y,
            pitRight - pitLeft, pitBottom - GROUND_Y);
        this.soil.clear(pitLeft, GROUND_Y, pitRight, pitBottom);

        if (this.procession?.active) this.processionFire.setVisible(false);
        this.tweens.add({
            targets: this.title,
            y: pitBottom - this.title.displayHeight,
            duration: 650,
            ease: 'Quad.easeIn',
            onComplete: () => this.dropEnemiesOntoTitle(pitLeft, pitRight, pitBottom)
        });
    }

    dropEnemiesOntoTitle(pitLeft, pitRight, pitBottom) {
        this.audio.play('rockHit');
        if (this.procession?.active) {
            this.processionFire.setVisible(false);
            const titleTop = pitBottom - this.title.displayHeight;
            // Land on the settled title first, then rebound into the gaps beside it.
            // Enemy feet and all tween positions are local to the procession.
            for (const [enemy, direction, landingX] of [
                [this.processionFygar, -1, pitLeft + ACTOR_SIZE / 2],
                [this.processionPooka, 1, pitRight - ACTOR_SIZE / 2]
            ]) {
                enemy.setFlipX(direction < 0);
                this.animateEnemyFall(enemy, titleTop - this.procession.y, 0, enemy.x, 0, () => {
                    const bounceVelocity = -Math.sqrt(2 * FALL_GRAVITY * ACTOR_SIZE * 0.35);
                    this.animateEnemyFall(enemy, pitBottom - this.procession.y, bounceVelocity,
                        landingX - this.procession.x, direction * 360);
                });
            }
        }
    }

    animateEnemyFall(enemy, floorY, velocityY, landingX, spin, onComplete) {
        const gravity = FALL_GRAVITY;
        const startX = enemy.x;
        const startY = enemy.y;
        const startAngle = enemy.angle;
        const distance = Math.max(0, floorY - startY);
        const seconds = (-velocityY + Math.sqrt(velocityY * velocityY + 2 * gravity * distance)) / gravity;
        this.tweens.addCounter({
            from: 0,
            to: seconds,
            duration: Math.max(1, seconds * 1000),
            ease: 'Linear',
            onUpdate: tween => {
                const elapsed = tween.getValue();
                const progress = seconds > 0 ? elapsed / seconds : 1;
                enemy.setPosition(startX + (landingX - startX) * progress,
                    startY + velocityY * elapsed + 0.5 * gravity * elapsed * elapsed);
                enemy.setAngle(startAngle + spin * progress);
            },
            onComplete: () => {
                enemy.setPosition(landingX, floorY).setAngle(startAngle + spin);
                if (onComplete) onComplete();
            }
        });
    }

    update() {
        if (this.digger.x <= TUNNEL_LEFT && this.digger.body.velocity.x < 0) {
            this.digger.setAngle(-90);
            this.digger.setVelocity(0, 60);
        } else if (this.digger.body.velocity.y > 0 && this.digger.y >= GROUND_Y + TUNNEL_DEPTH) {
            this.digger.setAngle(0);
            this.digger.setFlipX(false);
            this.digger.setVelocity(60, 0);
        } else if (this.digger.body.velocity.x > 0 && this.digger.x >= TUNNEL_RIGHT && this.digger.y >= GROUND_Y) {
            this.digger.setAngle(-90);
            this.digger.setFlipX(false);
            this.digger.setVelocity(0, -60);
        } else if (this.digger.body.velocity.y < 0 && this.digger.y <= SURFACE_Y) {
            this.freezeProcession();
            this.digger.setY(SURFACE_Y);
            this.digger.setAngle(0);
            this.digger.setFlipX(false);
            this.digger.setVelocity(60, 0);
        } else if (this.digger.body.velocity.x > 0 && this.digger.y < GROUND_Y &&
            this.digger.x >= WIDTH - WORLD_CELL_SIZE / 2) {
            this.digger.setX(WIDTH - WORLD_CELL_SIZE / 2);
            this.digger.setVelocity(0, 0);
            this.digger.setFlipX(true);
            this.digger.anims.stop();
            this.digger.setFrame(0);
            this.collapseTitlePit();
        }
        const digging = this.digger.y >= GROUND_Y;
        if (this.digger.body.velocity.x !== 0 || this.digger.body.velocity.y !== 0) {
            this.digger.play(digging ? 'digger-dig' : 'digger-walk-left', true);
        }
        if (digging) {
            if (!this.processionStarted) this.startProcession();
            const halfWidth = this.digger.displayWidth / 2;
            const halfHeight = this.digger.displayHeight / 2;
            const previous = this.previousDiggerPosition;
            const left = Math.max(0, Math.round(Math.min(previous.x, this.digger.x) - halfWidth));
            const right = Math.min(WIDTH, Math.round(Math.max(previous.x, this.digger.x) + halfWidth));
            const top = Math.max(GROUND_Y, Math.round(Math.min(previous.y, this.digger.y) - halfHeight));
            const bottom = Math.min(HEIGHT, Math.round(Math.max(previous.y, this.digger.y) + halfHeight));
            if (right > left && bottom > top) {
                this.tunnel.fill(0x000000, 1, left, top, right - left, bottom - top);
                this.soil.clear(left, top, right, bottom);
            }
        }
        this.previousDiggerPosition.x = this.digger.x;
        this.previousDiggerPosition.y = this.digger.y;
    }

    createScoreDisplay() {
        const score = this.registry.get('score') ?? 0;
        const highScore = this.registry.get('highScore') ?? 0;

        for (const [x, label, value] of [
            [WIDTH / 6, '1UP', score],
            [WIDTH / 2, 'HIGH SCORE', highScore]
        ]) {
            this.font.add(x, 0, label)
                .setOrigin(0.5, 0)
                .setTint(0xff0000);
            this.font.add(x, 24, String(value).padStart(2, '0'))
                .setOrigin(0.5, 0)
                .setTint(0xffffff);
        }
    }

    createCreditAndRoundDisplay() {
        const credits = this.registry.get('credits') ?? 0;
        const round = this.registry.get('round') ?? 1;

        this.font.add(32, HEIGHT - 32, 'CREDIT')
            .setTint(0xff0000);
        this.font.add(160, HEIGHT - 32, credits)
            .setTint(0xffffff);

        this.font.add(WIDTH - 56, HEIGHT - 32, 'ROUND')
            .setOrigin(1, 0)
            .setTint(0xff0000);
        this.font.add(WIDTH - 16, HEIGHT - 32, round)
            .setOrigin(1, 0)
            .setTint(0xffffff);
    }

    createPlaceholderTextures() {
        // Temporary textures until individual frames from the supplied sheets are mapped.
        const graphics = this.make.graphics({ x: 0, y: 0 }, false);
        for (const [key, color] of [
            ['player', 0xffffff], ['rock', 0x888888], ['enemy', 0xe84838]
        ]) {
            if (this.textures.exists(key)) continue;
            graphics.clear();
            graphics.fillStyle(color);
            graphics.fillRect(0, 0, 32, 32);
            graphics.generateTexture(key, 32, 32);
        }
        graphics.destroy();
    }
}
