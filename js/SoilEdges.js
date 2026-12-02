// Decorative three-pixel teeth follow the exposed soil, without changing collisions.
export default class SoilEdges {
    constructor(scene, soil, colorAt) {
        this.soil = soil;
        this.colorAt = colorAt;
        this.graphics = scene.add.graphics();
        this.revision = -1;
        this.redraw = () => this.draw();
        scene.events.on('postupdate', this.redraw);
        scene.events.once('shutdown', () => scene.events.off('postupdate', this.redraw));
        this.draw();
    }

    draw() {
        const soil = this.soil;
        if (this.revision === soil.revision) return;
        this.revision = soil.revision;
        const graphics = this.graphics.clear();
        const solid = (x, y) => y >= soil.groundY && y < soil.bottomY &&
            x >= 0 && x < soil.width && !soil.dug[y * soil.width + x];
        // Scan crossings instead of outlining each excavated rectangle, so joined
        // tunnels have no leftover seams and the pattern stays fixed while digging.
        for (let x = 2; x < soil.width - 2; x += 8) {
            for (let y = soil.groundY; y < soil.bottomY; y++) {
                if (!solid(x, y) || !solid(x + 1, y) || !solid(x + 2, y)) continue;
                if (!solid(x, y - 1) && !solid(x + 1, y - 1) && !solid(x + 2, y - 1)) {
                    graphics.fillStyle(this.colorAt(y)).fillRect(x, y - 3, 3, 3);
                }
                if (y + 1 < soil.bottomY && !solid(x, y + 1) && !solid(x + 1, y + 1) && !solid(x + 2, y + 1)) {
                    graphics.fillStyle(this.colorAt(y)).fillRect(x, y + 1, 3, 3);
                }
            }
        }
        for (let y = soil.groundY + 2; y < soil.bottomY - 2; y += 8) {
            graphics.fillStyle(this.colorAt(y));
            for (let x = 0; x < soil.width; x++) {
                if (!solid(x, y) || !solid(x, y + 1) || !solid(x, y + 2)) continue;
                if (x > 0 && !solid(x - 1, y) && !solid(x - 1, y + 1) && !solid(x - 1, y + 2)) graphics.fillRect(x - 3, y, 3, 3);
                if (x + 1 < soil.width && !solid(x + 1, y) && !solid(x + 1, y + 1) && !solid(x + 1, y + 2)) {
                    graphics.fillRect(x + 1, y, 3, 3);
                }
            }
        }
    }
}
