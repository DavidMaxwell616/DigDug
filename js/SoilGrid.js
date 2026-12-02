// Pixel occupancy shared by digging and falling rocks; independent of rendering.
export default class SoilGrid {
    constructor(width, groundY, bottomY) {
        this.width = width;
        this.groundY = groundY;
        this.bottomY = bottomY;
        this.dug = new Uint8Array(width * bottomY);
        this.revision = 0;
    }

    clear(left, top, right, bottom) {
        left = Math.max(0, Math.round(left));
        right = Math.min(this.width, Math.round(right));
        let changed = 0;
        for (let y = Math.max(this.groundY, Math.round(top)); y < Math.min(this.bottomY, Math.round(bottom)); y++) {
            for (let x = left; x < right; x++) {
                const index = y * this.width + x;
                if (!this.dug[index]) {
                    this.dug[index] = 1;
                    changed++;
                }
            }
        }
        if (changed) this.revision++;
        return changed;
    }

    rowIsOpen(left, right, y) {
        if (left < 0 || right > this.width || y >= this.bottomY) return false;
        if (y < this.groundY) return true;
        for (let x = left; x < right; x++) {
            if (!this.dug[y * this.width + x]) return false;
        }
        return true;
    }

    areaIsOpen(left, top, right, bottom) {
        left = Math.round(left);
        top = Math.round(top);
        right = Math.round(right);
        bottom = Math.round(bottom);
        if (left < 0 || right > this.width || top < this.groundY || bottom > this.bottomY) return false;
        for (let y = top; y < bottom; y++) {
            if (!this.rowIsOpen(left, right, y)) return false;
        }
        return true;
    }

    fallBottom(left, right, bottom, maxSliver) {
        left = Math.round(left);
        right = Math.round(right);
        let y = Math.round(bottom);
        while (y < this.bottomY) {
            if (this.rowIsOpen(left, right, y)) {
                y++;
                continue;
            }
            let thickness = 0;
            while (thickness <= maxSliver && y + thickness < this.bottomY &&
                !this.rowIsOpen(left, right, y + thickness)) thickness++;
            // A thin strip breaks only if there is an open cavity immediately beneath it.
            if (thickness > maxSliver || y + thickness >= this.bottomY) break;
            y += thickness;
        }
        return y;
    }
}
