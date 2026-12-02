import { startFygarWindup, cancelFygarWindup, WINDUP_MS } from './FygarWindup.js';
import GameAudio from './GameAudio.js';
import { saveHighScores, recordFinishedGame } from './HighScores.js';
import { WIDTH, HEIGHT, ACTOR_SIZE, WORLD_CELL_SIZE, PLAYER_SPEED, ENEMY_SPEED, COLOR_PALETTE } from './config.js';
import DigDugFont from './DigDugFont.js';
import SoilGrid from './SoilGrid.js';
import SoilEdges from './SoilEdges.js';

const INFLATION_FRAMES = { pooka: [5, 6, 7, 8], fygar: [8, 9, 10, 11] };
const ROCK_SCORES = [0, 1000, 2500, 4000, 6000, 8000, 10000, 12000, 15000];
const TREATS = [
    [1, 400], [2, 600], [6, 800], [3, 1000], [3, 1000],
    [9, 2000], [9, 2000], [5, 3000], [5, 3000], [7, 4000], [7, 4000],
    [4, 5000], [4, 5000], [0, 6000], [0, 6000], [8, 7000], [8, 7000], [10, 8000]
];
const SQUASHED_FRAMES = { pooka: 2, fygar: 2 };
const HOSE_SCALE = ACTOR_SIZE / 15;
const HOSE_RANGE = ACTOR_SIZE / 2 + 32 * HOSE_SCALE;
// Level tunnel centers use both whole and half world cells.
const MOVE_GRID_SIZE = WORLD_CELL_SIZE / 2;

export default class GameScene extends Phaser.Scene {
    constructor() {
        super('Game');
    }

    preload() {
        GameAudio.preload(this);
        if (!this.textures.exists('fygar-fire')) this.load.image('fygar-fire', 'assets/sprites/fygar fire.png');
        this.load.spritesheet('vegetables', 'assets/sprites/plants.png', { frameWidth: 16, frameHeight: 16 });
        this.load.json('levels', 'assets/json/levels.json');
        this.load.spritesheet('digger-hose', 'assets/sprites/digger hose.png', {
            frameWidth: 32, frameHeight: 8
        });
        DigDugFont.preload(this);
        this.load.image('level-rock', 'assets/sprites/rocks.png');
        this.load.spritesheet('level-flowers', 'assets/sprites/flowers.png', {
            frameWidth: 16, frameHeight: 24
        });
        if (!this.textures.exists('digger')) this.load.spritesheet('digger', 'assets/sprites/Digger.png', {
            frameWidth: 16, frameHeight: 16, endFrame: 9
        });
        if (!this.textures.exists('pooka')) this.load.spritesheet('pooka', 'assets/sprites/pooka.png', {
            frameWidth: 26, frameHeight: 23
        });
        if (!this.textures.exists('fygar')) this.load.spritesheet('fygar', 'assets/sprites/Fygar.png', {
            frameWidth: 26, frameHeight: 26
        });
    }

    create(data = {}) {
        this.physics.resume();
        this.audio = new GameAudio(this);
        this.audio.startRound(data.score === undefined);
        this.hurryUp = false;
        this.lastEnemyAt = null;
        this.round = data.round ?? 1;
        const difficulty = Math.max(0, this.round - 1);
        // Preserve the first twelve rounds, then keep increasing difficulty on
        // repeated layouts with diminishing gains toward playable limits.
        const initialDifficulty = Math.min(difficulty, 11);
        const laterPressure = 1 - Math.exp(-Math.max(0, difficulty - 11) / 36);
        const initialSpeed = ENEMY_SPEED * (1 + initialDifficulty * 0.06);
        this.enemySpeed = initialSpeed + (PLAYER_SPEED * 0.9 - initialSpeed) * laterPressure;
        this.ghostDelayMin = Math.round((15000 - initialDifficulty * 500) * (1 - laterPressure) + 2500 * laterPressure);
        this.ghostDelayMax = Math.round((25000 - initialDifficulty * 800) * (1 - laterPressure) + 4500 * laterPressure);
        this.pursuitInterval = Math.max(120, Math.round(500 / (1 + difficulty * 0.035)));
        this.fireCooldown = Math.max(900, Math.round(3000 / (1 + difficulty * 0.025)));
        this.lives = data.lives ?? 3;
        this.playerSquashed = false;
        this.playerDead = false;
        this.gameOver = false;
        this.deathAnimationDone = false;
        this.deathRockLanded = false;
        this.deathRestartScheduled = false;
        this.dugPixels = 0;
        this.fallenRocks = 0;
        this.vegetable = null;
        this.vegetableSpawned = false;
        const levels = this.cache.json.get('levels').levels;
        this.level = levels[(this.round - 1) % levels.length];
        this.font = new DigDugFont(this);
        this.ready = false;
        this.advancingLevel = false;
        this.moveTarget = null;
        this.pumpingUntil = 0;
        this.introPhase = 'waiting';
        this.registry.set('round', this.round);
        this.registry.set('score', data.score ?? 0);
        if (data.score === undefined) this.registry.set('recordCelebrated', false);
        this.createTerrain();
        this.createAnimations();
        this.physics.world.setBounds(0, this.level.groundY - ACTOR_SIZE, WIDTH,
            this.level.bottomY - this.level.groundY + ACTOR_SIZE);
        this.rocks = this.physics.add.staticGroup();
        for (const rock of this.level.rocks) {
            const sprite = this.rocks.create(rock.x, rock.y, 'level-rock')
                .setDisplaySize(ACTOR_SIZE, ACTOR_SIZE).setDepth(3).refreshBody();
            sprite.fallSpeed = 0;
            sprite.falling = false;
            sprite.carriedEnemies = [];
        }
        const spawn = this.round === 1 ? this.level.player : this.level.tunnels[this.level.introTunnel];
        this.player = this.physics.add.sprite(spawn.x, spawn.y, 'digger', 0)
            .setDisplaySize(ACTOR_SIZE, ACTOR_SIZE)
            .setFlipX(this.level.player.facing === 'left')
            .setCollideWorldBounds(true);
        this.previousPlayer = { x: this.player.x, y: this.player.y };
        this.cursors = this.input.keyboard.createCursorKeys();
        this.hose = this.add.sprite(0, 0, 'digger-hose', 0)
            .setOrigin(0, 0.5).setScale(HOSE_SCALE).setDepth(5).setVisible(false);
        this.hose.on('animationcomplete', () => this.hose.setVisible(false));
        const pump = event => {
            if (!event.repeat && this.ready) this.pumpEnemy();
        };
        this.input.keyboard.on('keydown-SPACE', pump);
        this.events.once('shutdown', () => this.input.keyboard.off('keydown-SPACE', pump));
        this.physics.add.collider(this.player, this.rocks);
        this.createEnemies();
        this.createHud();
        const playerPrompt = this.font.add(WIDTH / 2, 256, 'PLAYER 1').setOrigin(0.5);
        const readyPrompt = this.font.add(WIDTH / 2, 344, 'READY').setOrigin(0.5);
        this.time.delayedCall(1800, () => {
            playerPrompt.destroy();
            readyPrompt.destroy();
            if (this.round > 1) {
                this.introPhase = 'complete';
                this.ready = true;
                for (const enemy of this.enemies) enemy.play(`level-${enemy.texture.key}`);
                return;
            }
            this.introPhase = 'walking';
            this.player.setVelocity(-PLAYER_SPEED, 0);
            this.player.setFlipX(true).setAngle(0).play('level-walk');
        });
    }

    createTerrain() {
        const palette = COLOR_PALETTE[this.level.palette ?? 'LEVEL_1'];
        this.cameras.main.setBackgroundColor('#000000');
        const terrain = this.add.graphics();
        terrain.fillStyle(palette.SKY).fillRect(0, 0, WIDTH, this.level.groundY + 3);
        // Reuse each boundary so adjacent soil polygons meet without seams.
        const boundaries = new Map();
        const boundaryAt = (y) => {
            if (!boundaries.has(y)) {
                const points = [];
                for (let x = 0; x <= WIDTH; x += 16) {
                    const variation = y === this.level.groundY ? 0 : ((x / 16 * 7 + y * 3) % 5) - 2;
                    points.push({ x, y: Math.min(this.level.bottomY, y + variation) });
                }
                boundaries.set(y, points);
            }
            return boundaries.get(y);
        };
        for (const layer of this.level.layers) {
            const points = [...boundaryAt(layer.top), ...boundaryAt(layer.bottom).slice().reverse()];
            const polygon = new Phaser.Geom.Polygon(points);
            terrain.fillStyle(palette[layer.color]).fillPoints(points, true);
            const layerColor = palette[layer.color];
            // Blend each RGB channel 25% toward white.
            const lighten = channel => Math.round(channel + (255 - channel) * 0.25);
            const dotColor = (lighten((layerColor >> 16) & 255) << 16) |
                (lighten((layerColor >> 8) & 255) << 8) | lighten(layerColor & 255);
            terrain.fillStyle(dotColor);
            for (let y = layer.top; y < layer.bottom; y += 8) {
                for (let x = (Math.floor(y / 8) % 2) * 4; x < WIDTH; x += 8) {
                    if (Phaser.Geom.Polygon.Contains(polygon, x, y) &&
                        Phaser.Geom.Polygon.Contains(polygon, x + 2, y + 2)) {
                        terrain.fillRect(x, y, 2, 2);
                    }
                }
            }
        }
        this.tunnel = this.add.renderTexture(0, 0, WIDTH, HEIGHT).setOrigin(0);
        this.soil = new SoilGrid(WIDTH, this.level.groundY, this.level.bottomY);
        this.soilEdges = new SoilEdges(this, this.soil, y => {
            const layer = this.level.layers.find(layer => y >= layer.top && y < layer.bottom);
            return palette[layer?.color ?? 'TOP_LEVEL'];
        });
        for (const tunnel of this.level.tunnels) {
            this.excavate(tunnel.x - tunnel.width / 2, tunnel.y - tunnel.height / 2,
                tunnel.x + tunnel.width / 2, tunnel.y + tunnel.height / 2);
        }
        this.createRoundFlowers();
    }

    createRoundFlowers() {
        // The flower counter freezes at 69 within each hundred-round cycle.
        const count = Math.min(this.round % 100, 69);
        const large = Math.floor(count / 10);
        const small = count % 10;
        for (let index = 0; index < large + small; index++) {
            this.add.image(WIDTH - ACTOR_SIZE / 2 - index * ACTOR_SIZE,
                this.level.groundY, 'level-flowers', index < large ? 6 : 4)
                .setOrigin(0.5, 1).setScale(ACTOR_SIZE / 15);
        }
    }

    createAnimations() {
        for (const [key, frames] of [
            ['digger-squash', [4, 5]], ['digger-death', [6, 7, 8, 9]]
        ]) {
            if (!this.anims.exists(key)) this.anims.create({
                key, frames: this.anims.generateFrameNumbers('digger', { frames }),
                frameRate: 6, repeat: 0
            });
        }
        const fireTexture = this.textures.get('fygar-fire');
        for (const [index, x, width] of [[0, 0, 16], [1, 16, 32], [2, 48, 48]]) {
            if (!fireTexture.has(index)) fireTexture.add(index, 0, x, 0, width, 16);
        }
        if (!this.anims.exists('level-fygar-fire')) this.anims.create({
            key: 'level-fygar-fire',
            frames: this.anims.generateFrameNumbers('fygar-fire', { frames: [0, 1, 2, 1, 0] }),
            frameRate: 6,
            repeat: 0
        });
        if (!this.anims.exists('digger-hose-shoot')) this.anims.create({
            key: 'digger-hose-shoot',
            frames: this.anims.generateFrameNumbers('digger-hose', { start: 0, end: 2 }),
            frameRate: 12,
            repeat: 0
        });
        for (const [key, texture, start, end] of [
            ['level-walk', 'digger', 0, 1], ['level-dig', 'digger', 2, 3],
            ['level-pooka', 'pooka', 0, 1], ['level-fygar', 'fygar', 3, 4],
            ['eyes-pooka', 'pooka', 3, 4], ['eyes-fygar', 'fygar', 6, 7]
        ]) {
            if (!this.anims.exists(key)) this.anims.create({
                key, frames: this.anims.generateFrameNumbers(texture, { start, end }),
                frameRate: 8, repeat: -1
            });
        }
    }

    createEnemies() {
        const tunnelCounts = new Map();
        const tunnelSlots = new Map();
        for (const spawn of this.level.enemies) {
            tunnelCounts.set(spawn.tunnel, (tunnelCounts.get(spawn.tunnel) ?? 0) + 1);
        }
        this.enemies = this.level.enemies.map(spawn => {
            const enemy = this.add.sprite(spawn.x, spawn.y, spawn.texture, spawn.texture === 'fygar' ? 3 : 0)
                .setOrigin(0.5, 1).setScale(ACTOR_SIZE / 15);
            // Sheets include padding above the feet; align the visible sprite to the tunnel floor.
            enemy.y += ACTOR_SIZE / 2;
            const slot = tunnelSlots.get(spawn.tunnel) ?? 0;
            tunnelSlots.set(spawn.tunnel, slot + 1);
            enemy.patrol = { ...spawn, direction: slot % 2 ? -1 : 1, position: spawn[spawn.axis] };
            enemy.spawnSeparation = tunnelCounts.get(spawn.tunnel) > 1 ? ACTOR_SIZE / 2 : 0;
            enemy.inflation = 0;
            enemy.bursting = false;
            enemy.ghosting = false;
            enemy.nextGhostAt = this.time.now + Phaser.Math.Between(this.ghostDelayMin, this.ghostDelayMax);
            if (spawn.texture === 'fygar') {
                enemy.fire = this.add.sprite(0, 0, 'fygar-fire', 0)
                    .setScale(ACTOR_SIZE / 15).setDepth(4).setVisible(false);
                enemy.fireClip = this.make.graphics({ x: 0, y: 0 }, false);
                enemy.fireMask = enemy.fireClip.createGeometryMask();
                enemy.fire.setMask(enemy.fireMask);
                enemy.fire.on('animationupdate', () => this.clipFygarFire(enemy));
                enemy.fireReadyAt = this.time.now + this.fireCooldown;
                enemy.nextFireAt = this.time.now + Phaser.Math.Between(
                    Math.round(this.fireCooldown * 4 / 3), Math.round(this.fireCooldown * 8 / 3));
                enemy.fire.on('animationcomplete', () => {
                    this.stopFygarFire(enemy);
                    if (enemy.active && !enemy.inflation && !enemy.bursting && !enemy.squashed) {
                        enemy.play('level-fygar');
                    }
                });
                enemy.once('destroy', () => {
                    enemy.fire.destroy();
                    enemy.fireMask.destroy();
                    enemy.fireClip.destroy();
                });
            }
            return enemy;
        });
    }

    createHud() {
        for (const [x, label, value] of [
            [WIDTH / 6, '1UP', String(this.registry.get('score')).padStart(2, '0')],
            [WIDTH / 2, 'HIGH SCORE', this.registry.get('highScore') ?? 0]
        ]) {
            this.font.add(x, 0, label).setOrigin(0.5, 0).setTint(0xff0000);
            const display = this.font.add(x, 16, value).setOrigin(0.5, 0).setTint(0xffffff);
            if (label === '1UP') this.scoreText = display;
            else this.highScoreText = display;
        }
        for (let i = 0; i < this.lives - 1; i++) {
            this.add.image(14 + i * 32, HEIGHT - 18, 'digger', 0).setDisplaySize(ACTOR_SIZE, ACTOR_SIZE);
        }
        this.font.add(WIDTH - 16, HEIGHT - 32, 'ROUND').setOrigin(1, 0);
        this.font.add(WIDTH - 16, HEIGHT - 16, String(this.round)).setOrigin(1, 0);
    }

    updateIntro() {
        if (this.introPhase === 'waiting') return;
        if (this.introPhase === 'walking' && this.player.x <= WIDTH / 2) {
            this.player.setX(WIDTH / 2);
            this.player.setFlipX(false).setAngle(90).setVelocity(0, PLAYER_SPEED);
            this.introPhase = 'digging';
        }
        if (this.introPhase === 'digging') {
            this.player.play(this.player.y >= this.level.groundY ? 'level-dig' : 'level-walk', true);
            const cavity = this.level.tunnels[this.level.introTunnel];
            if (this.player.y >= cavity.y) {
                this.player.setY(cavity.y).setVelocity(0, 0).setAngle(0);
                this.player.anims.stop();
                this.player.setFrame(0);
                this.introPhase = 'complete';
                this.ready = true;
                for (const enemy of this.enemies) enemy.play(`level-${enemy.texture.key}`);
            }
        }
        this.digTunnel();
    }

    pumpEnemy() {
        const angle = this.player.angle * Math.PI / 180;
        const sign = this.player.flipX ? -1 : 1;
        const direction = { x: Math.round(Math.cos(angle) * sign), y: Math.round(Math.sin(angle) * sign) };
        const target = this.findPumpTarget(direction);

        this.pumpingUntil = this.time.now + 250;
        this.player.setVelocity(0, 0);
        this.player.anims.stop();
        this.player.setFrame(0);
        this.hose.setPosition(this.player.x + direction.x * ACTOR_SIZE / 2,
            this.player.y + direction.y * ACTOR_SIZE / 2)
            .setAngle(Math.atan2(direction.y, direction.x) * 180 / Math.PI)
            .setVisible(true).play('digger-hose-shoot');

        this.audio.play('shot');
        if (target) this.audio.play('pump');
        if (!target) return;
        target.ghosting = false;
        this.stopFygarFire(target);
        target.anims.stop();
        const frames = INFLATION_FRAMES[target.texture.key];
        target.setFrame(frames[target.inflation]);
        target.inflation++;
        if (target.inflation === frames.length) {
            target.bursting = true;
            this.startLastEnemyEscape();
            target.pumpHorizontal = direction.x !== 0;
            // Leave the burst frame visible before replacing the enemy with its score.
            this.time.delayedCall(250, () => this.burstEnemy(target));
        }
    }

    findPumpTarget(direction) {
        let target = null;
        let nearest = Infinity;
        for (const enemy of this.enemies) {
            if (!enemy.active || enemy.bursting || enemy.squashed) continue;
            const dx = enemy.x - this.player.x;
            const dy = enemy.y - ACTOR_SIZE / 2 - this.player.y;
            const forward = dx * direction.x + dy * direction.y;
            const across = Math.abs(dx * direction.y - dy * direction.x);
            if (forward <= 0 || forward > HOSE_RANGE || across > ACTOR_SIZE / 2 || forward >= nearest) continue;
            const endX = this.player.x + direction.x * forward;
            const endY = this.player.y + direction.y * forward;
            const blocked = this.rocks.getChildren().some(rock =>
                Math.max(this.player.x, endX) >= rock.x - rock.displayWidth / 2 &&
                Math.min(this.player.x, endX) <= rock.x + rock.displayWidth / 2 &&
                Math.max(this.player.y, endY) >= rock.y - rock.displayHeight / 2 &&
                Math.min(this.player.y, endY) <= rock.y + rock.displayHeight / 2);
            if (!blocked) {
                nearest = forward;
                target = enemy;
            }
        }
        return target;
    }

    pumpPoints(enemy) {
        const y = enemy.y - ACTOR_SIZE / 2;
        const layer = Math.max(0, this.level.layers.findIndex(layer => y < layer.bottom));
        return (200 + layer * 100) * (enemy.texture.key === 'fygar' && enemy.pumpHorizontal ? 2 : 1);
    }

    addScore(points, x, y) {
        const score = this.registry.get('score') + points;
        const previousBest = this.registry.get('highScore') ?? 0;
        const highScore = Math.max(previousBest, score);
        this.registry.set('score', score);
        this.registry.set('highScore', highScore);
        this.scoreText.setText(String(score).padStart(2, '0'));
        this.highScoreText.setText(String(highScore));
        if (score > previousBest) {
            saveHighScores(this.registry);
            if (!this.registry.get('recordCelebrated')) {
                this.registry.set('recordCelebrated', true);
                this.audio.play('highScore');
                this.highScoreText.setTint(0xffff00);
            }
        }
        if (x === undefined) return;
        const popup = this.font.add(x, y, points).setOrigin(0.5).setTint(0x55cddd).setDepth(6);
        this.tweens.add({
            targets: popup, y: y - 16, alpha: 0, delay: 450, duration: 450,
            onComplete: () => popup.destroy()
        });
    }

    burstEnemy(enemy, crushed = false) {
        if (!enemy.active || (enemy.squashed && !crushed)) return;
        if (!crushed) this.audio.play('burst');
        if (!crushed) this.addScore(this.pumpPoints(enemy), enemy.x, enemy.y - ACTOR_SIZE / 2);
        this.enemies = this.enemies.filter(candidate => candidate !== enemy);
        enemy.destroy();
        this.startLastEnemyEscape();
        if (this.enemies.length === 0 && !this.playerDead) this.advanceLevel();
    }

    spawnVegetable() {
        if (this.vegetableSpawned) return;
        this.vegetableSpawned = true;
        const [frame, points] = TREATS[Math.min(this.round - 1, TREATS.length - 1)];
        const cavity = this.level.tunnels[this.level.introTunnel];
        // The supplied produce sheet omits the Galaxian bonus used in rounds 16–17.
        const galaxian = this.round === 16 || this.round === 17;
        if (galaxian && !this.textures.exists('bonus-galaxian')) {
            const art = this.make.graphics({ x: 0, y: 0 }, false);
            const pixels = ['.......Y.......', '......YYY......', '..R...YYY...R..',
                '..RR..YYY..RR..', '..RRR.YYY.RRR..', '...RRYYYYYRR...',
                '....YYYYYYY....', '...YYBBYBBYY...', '..YY.BBYBB.YY..',
                '.YY..BBYBB..YY.', '.....BB.BB.....'];
            const colors = { Y: 0xffff00, R: 0xff3030, B: 0x4090ff };
            pixels.forEach((row, y) => [...row].forEach((pixel, x) => {
                if (colors[pixel]) art.fillStyle(colors[pixel]).fillRect(x, y + 2, 1, 1);
            }));
            art.generateTexture('bonus-galaxian', 16, 16);
            art.destroy();
        }
        this.vegetable = this.add.sprite(cavity.x, cavity.y, galaxian ? 'bonus-galaxian' : 'vegetables', galaxian ? 0 : frame)
            .setDisplaySize(ACTOR_SIZE, ACTOR_SIZE).setDepth(2);
        this.vegetable.points = points;
        this.time.delayedCall(10000, () => {
            this.vegetable?.destroy();
            this.vegetable = null;
        });
    }

    collectVegetable() {
        const treat = this.vegetable;
        if (!treat || Math.abs(this.player.x - treat.x) >= ACTOR_SIZE ||
            Math.abs(this.player.y - treat.y) >= ACTOR_SIZE) return;
        this.audio.play('bonus');
        this.addScore(treat.points, treat.x, treat.y);
        treat.destroy();
        this.vegetable = null;
    }

    advanceLevel() {
        if (this.advancingLevel) return;
        this.audio.stopMusic();
        const clearSound = this.audio.play('clear');
        this.advancingLevel = true;
        this.ready = false;
        this.moveTarget = null;
        this.player.setVelocity(0, 0);
        this.player.anims.stop();
        this.hose.setVisible(false);
        // Allow the last burst's score popup to finish before rebuilding the world.
        this.time.delayedCall(Math.max(1100, (clearSound?.duration ?? 0) * 1000 + 100), () => {
            this.scene.restart({ round: this.round + 1, score: this.registry.get('score'), lives: this.lives });
        });
    }

    movePlayer(delta) {
        if (this.time.now < this.pumpingUntil) return;
        const { left, right, up, down } = this.cursors;
        if (!this.moveTarget) {
            const dx = left.isDown ? -1 : right.isDown ? 1 : 0;
            const dy = dx ? 0 : up.isDown ? -1 : down.isDown ? 1 : 0;
            if (dx || dy) {
                const x = this.player.x + dx * MOVE_GRID_SIZE;
                const y = this.player.y + dy * MOVE_GRID_SIZE;
                const half = ACTOR_SIZE / 2;
                const sweep = {
                    left: Math.min(x, this.player.x) - half,
                    right: Math.max(x, this.player.x) + half,
                    top: Math.min(y, this.player.y) - half,
                    bottom: Math.max(y, this.player.y) + half
                };
                const hitsRock = this.rocks.getChildren().some(rock =>
                    sweep.left < rock.x + rock.displayWidth / 2 &&
                    sweep.right > rock.x - rock.displayWidth / 2 &&
                    sweep.top < rock.y + rock.displayHeight / 2 &&
                    sweep.bottom > rock.y - rock.displayHeight / 2);
                if (!hitsRock && sweep.left >= 0 && sweep.right <= WIDTH &&
                    sweep.top >= this.level.groundY - ACTOR_SIZE && sweep.bottom <= this.level.bottomY) {
                    this.moveTarget = { x, y };
                    this.player.setFlipX(dx < 0).setAngle(dy < 0 ? -90 : dy > 0 ? 90 : 0);
                }
            }
        }
        if (this.moveTarget) {
            const dx = this.moveTarget.x - this.player.x;
            const dy = this.moveTarget.y - this.player.y;
            const distance = Math.abs(dx) + Math.abs(dy);
            const step = Math.min(distance, PLAYER_SPEED * delta / 1000);
            // Complete each half-cell before turning to reach every authored tunnel center.
            this.player.body.reset(this.player.x + Math.sign(dx) * step,
                this.player.y + Math.sign(dy) * step);
            this.player.play(this.player.y >= this.level.groundY ? 'level-dig' : 'level-walk', true);
            if (step >= distance) this.moveTarget = null;
        } else {
            this.player.setVelocity(0, 0);
            this.player.anims.stop();
            this.player.setFrame(0);
        }
    }

    stopFygarFire(enemy) {
        if (!enemy.fire || (!enemy.fire.visible && !enemy.fireWindup)) return;
        cancelFygarWindup(enemy);
        enemy.fire.anims.stop();
        enemy.fire.setVisible(false);
        enemy.fireReadyAt = this.time.now + this.fireCooldown;
        enemy.nextFireAt = this.time.now + Phaser.Math.Between(
            Math.round(this.fireCooldown * 4 / 3), Math.round(this.fireCooldown * 8 / 3));
    }

    clipFygarFire(enemy) {
        const fire = enemy.fire;
        const direction = fire.flipX ? -1 : 1;
        const top = Math.round(fire.y - ACTOR_SIZE / 2);
        const bottom = Math.round(fire.y + ACTOR_SIZE / 2);
        const mouth = Math.round(fire.x);
        let reach = 0;
        for (let step = 0; step < Math.floor(fire.displayWidth); step++) {
            const x = direction > 0 ? mouth + step : mouth - step - 1;
            let blocked = false;
            for (let y = top; y < bottom; y++) {
                if (!this.soil.rowIsOpen(x, x + 1, y)) { blocked = true; break; }
            }
            if (blocked) break;
            reach++;
        }
        const left = direction > 0 ? mouth : mouth - reach;
        enemy.fireBounds = reach ? { left, right: left + reach, top, bottom } : null;
        enemy.fireClip.clear();
        if (reach) enemy.fireClip.fillStyle(0xffffff).fillRect(left, top, reach, bottom - top);
    }

    updateFygarFire(enemy, time) {
        if (!enemy.fire) return false;
        if (enemy.fire.visible) {
            this.clipFygarFire(enemy);
            return true;
        }
        if (enemy.fireWindup) return true;
        if (time < enemy.fireReadyAt) return false;
        const direction = enemy.flipX ? -1 : 1;
        const forward = (this.player.x - enemy.x) * direction;
        const facingDigger = forward > 0 && forward <= ACTOR_SIZE / 2 + 48 * enemy.scaleX &&
            Math.abs(this.player.y - (enemy.y - ACTOR_SIZE / 2)) <= ACTOR_SIZE / 2;
        if (!facingDigger && time < enemy.nextFireAt) return false;
        startFygarWindup(this, enemy, () => {
            enemy.anims.stop();
            enemy.fire.setPosition(enemy.x + direction * ACTOR_SIZE / 2, enemy.y - ACTOR_SIZE / 2)
                .setOrigin(direction > 0 ? 0 : 1, 0.5).setFlipX(enemy.flipX)
                .setVisible(true).play('level-fygar-fire');
            this.clipFygarFire(enemy);
            this.audio.play('flame');
        });
        return true;
    }

    updateEnemyGhost(enemy, time, delta) {
        if (!enemy.ghosting) {
            if (time < enemy.nextGhostAt || enemy.fire?.visible || enemy.fireWindup) return false;
            const cavity = this.level.tunnels[this.level.introTunnel];
            // Keep a fixed destination for each crossing so the eyes do not jitter
            // or chase forever when Digger changes direction.
            const target = Phaser.Math.Between(0, 1) ? this.player : cavity;
            enemy.ghostTarget = {
                x: target.x,
                y: Math.max(this.level.groundY + ACTOR_SIZE / 2,
                    Math.min(this.level.bottomY - ACTOR_SIZE / 2, target.y))
            };
            this.audio.play('ghost');
            enemy.ghosting = true;
            enemy.tunnelRoute = [];
            enemy.ghostEnteredSoil = false;
            enemy.ghostStartedAt = time;
            this.stopFygarFire(enemy);
            enemy.play(`eyes-${enemy.texture.key}`);
        }
        const half = ACTOR_SIZE / 2;
        let remaining = this.enemySpeed * 0.75 * Math.min(delta, 100) / 1000;
        while (remaining > 0) {
            const y = enemy.y - half;
            const dx = enemy.ghostTarget.x - enemy.x;
            const dy = enemy.ghostTarget.y - y;
            const distance = Math.hypot(dx, dy);
            if (distance < 0.1) break;
            const step = Math.min(1, remaining, distance);
            const nextX = enemy.x + dx / distance * step;
            const nextY = y + dy / distance * step;
            const clearOfRocks = (x, cy) => !this.rocks.getChildren().some(rock =>
                Math.abs(rock.x - x) < ACTOR_SIZE && Math.abs(rock.y - cy) < ACTOR_SIZE);
            if (clearOfRocks(nextX, nextY)) enemy.setPosition(nextX, nextY + half);
            else if (dx && clearOfRocks(nextX, y)) enemy.x = nextX;
            else if (dy && clearOfRocks(enemy.x, nextY)) enemy.y = nextY + half;
            else break;
            if (dx) enemy.setFlipX(dx < 0);
            remaining -= step;
            const open = this.enemyCanOccupy(enemy.x, enemy.y - half);
            if (!open) enemy.ghostEnteredSoil = true;
            if (open && enemy.ghostEnteredSoil) break;
        }
        const open = this.enemyCanOccupy(enemy.x, enemy.y - half);
        const arrived = Math.hypot(enemy.x - enemy.ghostTarget.x,
            enemy.y - half - enemy.ghostTarget.y) < 1;
        if (open && (enemy.ghostEnteredSoil || arrived || time - enemy.ghostStartedAt > 4000)) {
            enemy.ghosting = false;
            enemy.nextGhostAt = time + Phaser.Math.Between(this.ghostDelayMin, this.ghostDelayMax);
            const dx = this.player.x - enemy.x;
            const dy = this.player.y - (enemy.y - half);
            enemy.patrol.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
            enemy.patrol.position = enemy.patrol.axis === 'x' ? enemy.x : enemy.y - half;
            enemy.patrol.direction = Math.sign(enemy.patrol.axis === 'x' ? dx : dy) || 1;
            enemy.play(`level-${enemy.texture.key}`);
        } else if (time - enemy.ghostStartedAt > 6000) {
            const cavity = this.level.tunnels[this.level.introTunnel];
            enemy.ghostTarget = { x: cavity.x, y: cavity.y };
        }
        return true;
    }

    startLastEnemyEscape() {
        const survivors = this.enemies.filter(enemy => enemy.active && !enemy.bursting && !enemy.squashed);
        if (survivors.length !== 1 || survivors[0].fleeing) return;
        const enemy = survivors[0];
        this.audio.play('last');
        this.lastEnemyAt = this.time.now;
        enemy.fleeing = true;
        enemy.ghosting = false;
        this.stopFygarFire(enemy);
    }

    updateEnemyEscape(enemy, delta) {
        const half = ACTOR_SIZE / 2;
        const surfaceY = this.level.groundY - half;
        let remaining = this.enemySpeed * Math.min(delta, 100) / 1000;
        const canMove = (x, y) => x >= half && x <= WIDTH - half &&
            !this.rocks.getChildren().some(rock =>
                Math.abs(rock.x - x) < ACTOR_SIZE && Math.abs(rock.y - y) < ACTOR_SIZE);
        while (remaining > 0) {
            const step = Math.min(1, remaining);
            const y = enemy.y - half;
            if (y > surfaceY) {
                const nextY = Math.max(surfaceY, y - step);
                if (canMove(enemy.x, nextY)) enemy.y = nextY + half;
                else if (canMove(enemy.x - step, y)) enemy.x -= step;
                else if (canMove(enemy.x + step, y)) enemy.x += step;
                else break;
            } else {
                enemy.x -= step;
            }
            remaining -= step;
        }
        const y = enemy.y - half;
        const inSoil = y > surfaceY && !this.soil.areaIsOpen(
            enemy.x - half, Math.max(this.level.groundY, y - half),
            enemy.x + half, y + half);
        enemy.ghosting = inSoil;
        enemy.setFlipX(true).play(`${inSoil ? 'eyes' : 'level'}-${enemy.texture.key}`, true);
        if (enemy.x + half < 0 && y <= surfaceY) {
            this.enemies = this.enemies.filter(candidate => candidate !== enemy);
            enemy.destroy();
            // Escape has no score award; pending rock/burst scores still finish normally.
            if (this.enemies.length === 0 && !this.playerDead) this.advanceLevel();
        }
    }

    update(time, delta) {
        if (this.advancingLevel || this.gameOver) return;
        if (this.playerDead) {
            this.updateRocks(delta);
            return;
        }
        if (!this.ready) {
            this.updateIntro();
            return;
        }
        const previousX = this.player.x;
        const previousY = this.player.y;
        this.movePlayer(delta);
        const fleeing = this.enemies.some(enemy => enemy.fleeing && !enemy.bursting && !enemy.squashed);
        if (fleeing && !this.hurryUp && this.lastEnemyAt !== null && time - this.lastEnemyAt >= 10000) {
            this.hurryUp = true;
            this.audio.play('hurry');
        }
        this.audio.setMusic(fleeing ? (this.hurryUp ? 'hurryMusic' : 'lastMusic') : 'music',
            fleeing || this.player.x !== previousX || this.player.y !== previousY);
        this.digTunnel(true);
        this.collectVegetable();
        this.startLastEnemyEscape();
        for (const enemy of this.enemies) {
            if (enemy.inflation > 0 || enemy.bursting || enemy.squashed) continue;
            if (enemy.fleeing) {
                this.updateEnemyEscape(enemy, delta);
                continue;
            }
            if (enemy.spawnSeparation > 0) {
                const x = enemy.x;
                const y = enemy.y;
                this.patrolEnemy(enemy, Math.min(enemy.spawnSeparation, this.enemySpeed * Math.min(delta, 100) / 1000));
                const moved = Math.abs(enemy.x - x) + Math.abs(enemy.y - y);
                enemy.spawnSeparation = moved ? Math.max(0, enemy.spawnSeparation - moved) : 0;
                continue;
            }
            if (this.updateEnemyGhost(enemy, time, delta)) continue;
            if (this.updateFygarFire(enemy, time)) continue;
            this.pursuePlayer(enemy, time, delta);
        }
        this.updateRocks(delta);
        this.checkPlayerContacts();
    }

    enemyCanTraverse(from, to) {
        const half = ACTOR_SIZE / 2;
        const left = Math.min(from.x, to.x) - half;
        const right = Math.max(from.x, to.x) + half;
        const top = Math.min(from.y, to.y) - half;
        const bottom = Math.max(from.y, to.y) + half;
        return this.soil.areaIsOpen(left, top, right, bottom) &&
            !this.rocks.getChildren().some(rock => left < rock.x + half && right > rock.x - half &&
                top < rock.y + half && bottom > rock.y - half);
    }

    findTunnelRoute(enemy) {
        const start = { x: enemy.x, y: enemy.y - ACTOR_SIZE / 2 };
        const grid = MOVE_GRID_SIZE;
        const queue = [];
        const visited = new Map();
        // Join the shared grid from patrol spawns or a fractional ghost exit.
        for (const x of new Set([Math.floor(start.x / grid) * grid, Math.ceil(start.x / grid) * grid])) {
            for (const y of new Set([Math.floor(start.y / grid) * grid, Math.ceil(start.y / grid) * grid])) {
                for (const corner of [{ x, y: start.y }, { x: start.x, y }]) {
                    const end = { x, y };
                    if (!this.enemyCanTraverse(start, corner) || !this.enemyCanTraverse(corner, end)) continue;
                    const key = `${x},${y}`;
                    if (!visited.has(key)) {
                        const node = { x, y, parent: null, entry: [corner, end] };
                        visited.set(key, node);
                        queue.push(node);
                    }
                    break;
                }
            }
        }
        let best = null;
        let connection = [];
        for (let index = 0; index < queue.length; index++) {
            const node = queue[index];
            const distance = Math.abs(node.x - this.player.x) + Math.abs(node.y - this.player.y);
            if (distance <= grid * 2) {
                const target = { x: this.player.x, y: this.player.y };
                for (const corner of [{ x: target.x, y: node.y }, { x: node.x, y: target.y }]) {
                    if (this.enemyCanTraverse(node, corner) && this.enemyCanTraverse(corner, target)) {
                        best = node;
                        connection = [corner, target];
                        break;
                    }
                }
                if (best) break;
            }
            for (const [dx, dy] of [[grid, 0], [-grid, 0], [0, grid], [0, -grid]]) {
                const next = { x: node.x + dx, y: node.y + dy, parent: node };
                const key = `${next.x},${next.y}`;
                if (visited.has(key) || !this.enemyCanTraverse(node, next)) continue;
                visited.set(key, next);
                queue.push(next);
            }
        }
        if (!best) return [];
        const route = [];
        while (best.parent) { route.unshift({ x: best.x, y: best.y }); best = best.parent; }
        return [...best.entry, ...route, ...connection];
    }

    pursuePlayer(enemy, time, delta) {
        let distance = this.enemySpeed * Math.min(delta, 100) / 1000;
        while (distance > 0) {
            if (!enemy.tunnelRoute?.length) {
                if (time < (enemy.routeReadyAt ?? 0)) {
                    if (enemy.tunnelDisconnected) this.patrolEnemy(enemy, distance);
                    break;
                }
                enemy.tunnelRoute = this.findTunnelRoute(enemy);
                enemy.routeReadyAt = time + this.pursuitInterval;
                enemy.tunnelDisconnected = !enemy.tunnelRoute.length;
                if (enemy.tunnelDisconnected) {
                    this.patrolEnemy(enemy, distance);
                    break;
                }
            }
            const target = enemy.tunnelRoute[0];
            const from = { x: enemy.x, y: enemy.y - ACTOR_SIZE / 2 };
            const dx = target.x - from.x;
            const dy = target.y - from.y;
            const remaining = Math.hypot(dx, dy);
            if (remaining < 0.01) {
                enemy.tunnelRoute.shift();
                if (time >= enemy.routeReadyAt) enemy.tunnelRoute = [];
                continue;
            }
            const step = Math.min(distance, remaining);
            const next = { x: from.x + dx / remaining * step, y: from.y + dy / remaining * step };
            if (!this.enemyCanTraverse(from, next)) {
                enemy.tunnelRoute = [];
                break;
            }
            enemy.setPosition(next.x, next.y + ACTOR_SIZE / 2);
            enemy.patrol.axis = dx ? 'x' : 'y';
            enemy.patrol.direction = Math.sign(dx || dy);
            if (dx) enemy.setFlipX(dx < 0);
            distance -= step;
        }
    }

    patrolEnemy(enemy, distance) {
        const patrol = enemy.patrol;
        while (distance > 0) {
            const step = Math.min(1, distance);
            const x = enemy.x + (patrol.axis === 'x' ? patrol.direction * step : 0);
            const y = enemy.y - ACTOR_SIZE / 2 + (patrol.axis === 'y' ? patrol.direction * step : 0);
            if (!this.enemyCanOccupy(x, y)) {
                patrol.direction *= -1;
                break;
            }
            enemy.setPosition(x, y + ACTOR_SIZE / 2);
            distance -= step;
        }
        patrol.position = patrol.axis === 'x' ? enemy.x : enemy.y - ACTOR_SIZE / 2;
        if (patrol.axis === 'x') enemy.setFlipX(patrol.direction < 0);
    }

    enemyCanOccupy(x, y) {
        const half = ACTOR_SIZE / 2;
        if (!this.soil.areaIsOpen(x - half, y - half, x + half, y + half)) return false;
        return !this.rocks.getChildren().some(rock =>
            Math.abs(rock.x - x) < half + rock.displayWidth / 2 &&
            Math.abs(rock.y - y) < half + rock.displayHeight / 2);
    }

    updateRocks(delta) {
        const half = ACTOR_SIZE / 2;
        const rocks = this.rocks.getChildren().slice().sort((a, b) => b.y - a.y);
        for (const rock of rocks) {
            const oldBottom = rock.y + half;
            let floor = this.soil.fallBottom(rock.x - half, rock.x + half,
                oldBottom, WORLD_CELL_SIZE - ACTOR_SIZE);
            for (const other of rocks) {
                if (other !== rock && other.y > rock.y && Math.abs(other.x - rock.x) < ACTOR_SIZE) {
                    floor = Math.min(floor, other.y - half);
                }
            }
            if (floor > oldBottom + 0.01) {
                const playerUnderneath = !this.playerDead &&
                    Math.abs(this.player.x - rock.x) < ACTOR_SIZE &&
                    this.player.y + half >= oldBottom && this.player.y - half < floor;
                // A newly unsupported rock waits for Digger to leave its fall path.
                // Once in motion, it no longer grants this protection.
                if (!rock.falling && playerUnderneath) continue;
                if (!rock.falling) this.audio.play('rockDrop');
                rock.falling = true;
                const dt = Math.min(delta / 1000, 0.05);
                rock.fallSpeed = Math.min(300, rock.fallSpeed + 600 * dt);
                const nextBottom = Math.min(floor, oldBottom + rock.fallSpeed * dt);
                rock.setY(nextBottom - half).refreshBody();
                this.excavate(rock.x - half, oldBottom - ACTOR_SIZE, rock.x + half, nextBottom);
                if (playerUnderneath && this.player.y - half <= nextBottom) {
                    this.squashPlayer(rock);
                }
                for (const enemy of this.enemies) {
                    if (!enemy.active || enemy.squashed || enemy.bursting) continue;
                    const enemyTop = enemy.y - ACTOR_SIZE;
                    if (Math.abs(enemy.x - rock.x) < ACTOR_SIZE &&
                        enemy.y >= oldBottom && enemyTop <= nextBottom) {
                        this.audio.play('rockHit');
                        enemy.squashed = true;
                        this.startLastEnemyEscape();
                        this.stopFygarFire(enemy);
                        enemy.anims.stop();
                        enemy.setFrame(SQUASHED_FRAMES[enemy.texture.key]).setDepth(4);
                        rock.carriedEnemies.push(enemy);
                    }
                }
            }
            for (const enemy of rock.carriedEnemies) {
                enemy.setPosition(rock.x, rock.y + half);
            }
            if (rock.carryingPlayer) this.player.setPosition(rock.x, rock.y);
            if (rock.falling && rock.y + half >= floor - 0.01) {
                this.audio.play('rockBreak');
                rock.falling = false;
                rock.fallSpeed = 0;
                if (!rock.countedFall) {
                    rock.countedFall = true;
                    this.fallenRocks++;
                    if (this.fallenRocks === 2) this.spawnVegetable();
                }
                const crushed = rock.carriedEnemies.splice(0);
                if (crushed.length) {
                    this.time.delayedCall(350, () => {
                        const victims = crushed.filter(enemy => enemy.active);
                        if (victims.length) {
                            this.addScore(ROCK_SCORES[Math.min(victims.length, 8)],
                                victims[0].x, victims[0].y - ACTOR_SIZE / 2);
                        }
                        for (const enemy of victims) this.burstEnemy(enemy, true);
                    });
                }
                if (rock.carryingPlayer) {
                    rock.carryingPlayer = false;
                    this.deathRockLanded = true;
                    this.finishPlayerDeath();
                }
            }
        }
    }

    checkPlayerContacts() {
        if (this.playerDead || !this.ready) return;
        const half = ACTOR_SIZE / 2;
        for (const enemy of this.enemies) {
            if (!enemy.active || enemy.inflation > 0 || enemy.bursting || enemy.squashed) continue;
            const touchesEnemy = Math.abs(this.player.x - enemy.x) < ACTOR_SIZE &&
                Math.abs(this.player.y - (enemy.y - half)) < ACTOR_SIZE;
            if (enemy.fire?.visible) this.clipFygarFire(enemy);
            const flame = enemy.fire?.visible ? enemy.fireBounds : null;
            const touchesFire = flame && this.player.x + half > flame.left &&
                this.player.x - half < flame.right && this.player.y + half > flame.top &&
                this.player.y - half < flame.bottom;
            if (touchesEnemy || touchesFire) {
                this.killPlayer();
                return;
            }
        }
    }

    squashPlayer(rock) {
        this.killPlayer(rock);
    }

    killPlayer(rock = null) {
        if (this.playerDead) return;
        this.audio.stopMusic();
        this.audio.play(rock ? 'rockHit' : 'death');
        if (rock) this.audio.play('death');
        this.playerDead = true;
        this.playerSquashed = !!rock;
        this.deathRockLanded = !rock;
        for (const enemy of this.enemies) {
            this.stopFygarFire(enemy);
            enemy.anims.stop();
        }
        this.ready = false;
        this.moveTarget = null;
        this.lives--;
        this.player.setVelocity(0, 0);
        this.player.body.enable = false;
        this.player.setAngle(0).setFlipX(false).setDepth(4);
        this.hose.anims.stop();
        this.hose.setVisible(false);
        if (rock) rock.carryingPlayer = true;
        const animation = rock ? 'digger-squash' : 'digger-death';
        this.player.once(`animationcomplete-${animation}`, () => {
            this.deathAnimationDone = true;
            this.finishPlayerDeath();
        });
        this.player.play(animation);
    }

    finishPlayerDeath() {
        if (!this.deathAnimationDone || !this.deathRockLanded || this.deathRestartScheduled) return;
        this.deathRestartScheduled = true;
        // Keep the final frame visible and let pending rock-combo points settle.
        this.time.delayedCall(1000, () => {
            if (this.lives > 0) {
                this.scene.restart({ round: this.round, score: this.registry.get('score'), lives: this.lives });
            } else {
                this.showGameOver();
            }
        });
    }

    showGameOver() {
        if (this.gameOver) return;
        this.gameOver = true;
        this.ready = false;
        this.physics.pause();
        this.audio.stopAll();
        const scores = recordFinishedGame(this.registry, this.registry.get('score'), this.round);
        this.add.rectangle(WIDTH / 2, HEIGHT / 2 + 70, 352, 220, 0x000000, 0.95).setDepth(9);
        this.font.add(WIDTH / 2, HEIGHT / 2, 'GAME OVER', 24)
            .setOrigin(0.5).setTint(0xff3030).setDepth(10);
        this.font.add(WIDTH / 2, HEIGHT / 2 + 36, 'HIGH SCORES', 16)
            .setOrigin(0.5).setTint(0xffff00).setDepth(10);
        scores.forEach((entry, index) => {
            const label = `${index + 1}  ${String(entry.score).padStart(7, ' ')}  R${entry.round}`;
            this.font.add(WIDTH / 2, HEIGHT / 2 + 64 + index * 22, label, 16)
                .setOrigin(0.5).setDepth(10);
        });
        const sound = this.audio.play('gameOver');
        const pause = Math.max(5000, (sound?.duration ?? 0) * 1000 + 250);
        this.time.delayedCall(pause, () => this.scene.start('Splash'));
    }

    excavate(left, top, right, bottom) {
        if (right <= left || bottom <= top) return 0;
        this.tunnel.fill(0x000000, 1, left, top, right - left, bottom - top);
        return this.soil.clear(left, top, right, bottom);
    }

    digTunnel(scoreDirt = false) {
        const half = ACTOR_SIZE / 2;
        const left = Math.max(0, Math.round(Math.min(this.previousPlayer.x, this.player.x) - half));
        const right = Math.min(WIDTH, Math.round(Math.max(this.previousPlayer.x, this.player.x) + half));
        const top = Math.max(this.level.groundY, Math.round(Math.min(this.previousPlayer.y, this.player.y) - half));
        const bottom = Math.min(this.level.bottomY, Math.round(Math.max(this.previousPlayer.y, this.player.y) + half));
        const removed = this.excavate(left, top, right, bottom);
        if (scoreDirt) {
            // One square is one movement cell of freshly cut, actor-width tunnel.
            const square = ACTOR_SIZE * WORLD_CELL_SIZE;
            this.dugPixels += removed;
            const squares = Math.floor(this.dugPixels / square);
            if (squares) {
                this.addScore(squares * 10);
                this.dugPixels %= square;
            }
        }
        this.previousPlayer.x = this.player.x;
        this.previousPlayer.y = this.player.y;
    }
}
