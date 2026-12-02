import SplashScene from './SplashScene.js';
import CharacterScene from './CharacterScene.js';
import GameScene from './GameScene.js';
import { WIDTH, HEIGHT } from './config.js';
import { loadHighScores } from './HighScores.js';

const config = {
    callbacks: {
        preBoot: game => {
            const saved = loadHighScores();
            game.registry.set('highScore', saved.best);
            game.registry.set('highScores', saved.scores);
        }
    },
    type: Phaser.AUTO,
    parent: 'game',
    width: WIDTH,
    height: HEIGHT,
    pixelArt: true,
    antialias: false,
    antialiasGL: false,
    roundPixels: true,
    physics: {
        default: 'arcade',
        arcade: {
            gravity: { y: 0 },
            debug: false
        }
    },
    // Allow fractional mobile scaling while preserving the native aspect ratio.
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: [SplashScene, CharacterScene, GameScene]
};

new Phaser.Game(config);
