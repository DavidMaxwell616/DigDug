const TRACKS = {
    credit: '01. Credit Sound',
    start: '02. Start Music', music: '03. In-Game Music', shot: '04. Dig Dug - Shot',
    pump: '05. Dig Dug - Pumping', burst: '06. Monster - Blow',
    last: '07. Last One Sound', lastMusic: '08. Last One Music', clear: '09. Stage Clear',
    ghost: '11. Monster - Moving', flame: '12. Fygar - Flame',
    rockDrop: '13. Rock - Dropping', rockHit: '14. Rock - Hit', rockBreak: '15. Rock - Broken',
    bonus: '17. Bonus Sound', death: '20. Miss', gameOver: '21. Game Over',
    highScore: '22. High Score', hurry: '18. Hurry-Up Sound', hurryMusic: '19. Hurry-Up Music'
};

export default class GameAudio {
    static preload(scene) {
        for (const [key, file] of Object.entries(TRACKS)) {
            if (!scene.cache.audio.exists(`audio-${key}`)) {
                scene.load.audio(`audio-${key}`, `assets/sounds/${file}.mp3`);
            }
        }
    }

    constructor(scene) {
        this.scene = scene;
        this.effects = new Map();
        this.music = null;
        scene.events.once('shutdown', () => {
            this.stopMusic();
            for (const sound of this.effects.values()) sound.destroy();
            this.effects.clear();
        });
    }

    play(key) {
        // Autoplay is unlocked by Phaser after a keyboard/pointer gesture.
        // Do not queue attract-mode effects to all play at once on unlock.
        if (this.scene.sound.locked || !this.scene.cache.audio.exists(`audio-${key}`)) return;
        let sound = this.effects.get(key);
        if (!sound) {
            sound = this.scene.sound.add(`audio-${key}`, { volume: 0.45 });
            this.effects.set(key, sound);
        }
        if (!sound.isPlaying) sound.play();
        return sound;
    }

    setMusic(key, playing = true) {
        if (this.scene.sound.locked || !this.scene.cache.audio.exists(`audio-${key}`)) return;
        if (this.music?.key !== `audio-${key}`) {
            this.stopMusic();
            this.music = this.scene.sound.add(`audio-${key}`, { loop: true, volume: 0.25 });
        }
        if (playing) {
            if (this.music.isPaused) this.music.resume();
            else if (!this.music.isPlaying) this.music.play();
        } else if (this.music.isPlaying) this.music.pause();
    }

    stopMusic() {
        this.music?.destroy();
        this.music = null;
    }

    stopAll() {
        this.stopMusic();
        for (const sound of this.effects.values()) sound.stop();
    }

    startRound(newGame) {
        const begin = () => {
            if (newGame) {
                const credit = this.play('credit');
                this.scene.time.delayedCall(Math.max(250, (credit?.duration ?? 0) * 1000),
                    () => this.play('start'));
            } else this.play('start');
        };
        if (this.scene.sound.locked) {
            this.scene.sound.once('unlocked', begin);
            this.scene.events.once('shutdown', () => this.scene.sound.off('unlocked', begin));
        } else begin();
    }
}
