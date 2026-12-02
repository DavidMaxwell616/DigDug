const COLORS = [0x000000, 0x0000aa, 0x00aa00, 0x00aaaa,
    0xaa0000, 0xaa00aa, 0xaa5500, 0xaaaaaa,
    0x555555, 0x5555ff, 0x55ff55, 0x55ffff,
    0xff5555, 0xff55ff, 0xffff55, 0xffffff];

export const WINDUP_MS = 800;

export function cancelFygarWindup(enemy) {
    enemy.fireWindup?.cancel();
}

export function startFygarWindup(scene, enemy, breathe) {
    if (enemy.fireWindup) return;
    enemy.anims.stop();
    const frame = enemy.frame;
    const key = `fygar-red-white-mask-${frame.name}`;
    if (!scene.textures.exists(key)) {
        const mask = scene.textures.createCanvas(key, frame.cutWidth, frame.cutHeight);
        const context = mask.context;
        context.drawImage(frame.source.image, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight,
            0, 0, frame.cutWidth, frame.cutHeight);
        const pixels = context.getImageData(0, 0, frame.cutWidth, frame.cutHeight);
        for (let i = 0; i < pixels.data.length; i += 4) {
            const red = pixels.data[i] > 120 && pixels.data[i + 1] < 100 && pixels.data[i + 2] < 100;
            const white = pixels.data[i] > 200 && pixels.data[i + 1] > 200 && pixels.data[i + 2] > 200;
            if (red || white) pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = 255;
            else pixels.data[i + 3] = 0;
        }
        context.putImageData(pixels, 0, 0);
        mask.refresh();
    }
    const overlay = scene.add.image(enemy.x, enemy.y, key)
        .setOrigin(enemy.originX, enemy.originY).setScale(enemy.scaleX, enemy.scaleY)
        .setFlipX(enemy.flipX).setFlipY(enemy.flipY).setAngle(enemy.angle)
        .setDepth(enemy.depth + 0.1).setTint(COLORS[0]);
    if (enemy.parentContainer) enemy.parentContainer.add(overlay);
    let timer;
    const cancel = () => {
        timer?.remove(false);
        overlay.destroy();
        enemy.fireWindup = null;
        enemy.off('destroy', cancel);
        scene.events.off('shutdown', cancel);
    };
    enemy.fireWindup = { cancel };
    enemy.once('destroy', cancel);
    scene.events.once('shutdown', cancel);
    let index = 0;
    timer = scene.time.addEvent({ delay: WINDUP_MS / COLORS.length, repeat: COLORS.length - 1,
        callback: () => {
            index++;
            if (index < COLORS.length) overlay.setTint(COLORS[index]);
            else {
                cancel();
                if (enemy.active) breathe();
            }
        }
    });
}
