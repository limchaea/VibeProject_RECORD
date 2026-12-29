type Point = { x: number; y: number };

export const TILT_GROUP_SIZE = 7;

export function shelfTilts(ids: number[], seed: number) {
    let state = seed >>> 0;
    const random = () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let n = Math.imul(state ^ (state >>> 15), 1 | state);
        n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
        return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    };
    const tilts = new Map<number, number>();
    for (let start = 0; start < ids.length; start += TILT_GROUP_SIZE) {
        const group = ids.slice(start, start + TILT_GROUP_SIZE);
        const count = Math.min(group.length, random() < .5 ? 1 : 2);
        for (let i = 0; i < count; i++) {
            const index = i + Math.floor(random() * (group.length - i));
            [group[i], group[index]] = [group[index], group[i]];
            tilts.set(group[i], (random() < .5 ? -1 : 1) * (3 + random() * 9));
        }
    }
    return tilts;
}

export function slotGeometry(width: number, height: number, tilted: boolean | number, artwork = { width, height }) {
    const angle = typeof tilted === 'number' ? tilted : tilted ? -2 : 0;
    const radians = angle * Math.PI / 180, sin = Math.sin(radians), cos = Math.cos(radians);
    const pivot = angle > 0 ? width : 0;
    const rotate = (x: number, y: number): Point => ({
        x: (x - pivot) * cos - y * sin, y: (x - pivot) * sin + y * cos,
    });
    const corners = [rotate(0, 0), rotate(width, 0), rotate(width, -height), rotate(0, -height)];
    const minX = Math.min(...corners.map(p => p.x)), maxX = Math.max(...corners.map(p => p.x));
    const minY = Math.min(...corners.map(p => p.y));
    // Upright books sit directly on the shelf. For a tilt, the lowest rotated
    // corner defines the shelf line and the unrotated face is offset from it.
    const slotHeight = angle === 0 ? height : -minY;
    return { width: maxX - minX, height: slotHeight, left: -minX - pivot,
        top: slotHeight - height, pivot, angle,
        polygon: [
            rotate(width - artwork.width, 0), rotate(width, 0),
            rotate(width, -artwork.height), rotate(width - artwork.width, -artwork.height),
        ].map(p => ({ x: p.x - minX, y: p.y })) };
}
type Slot = ReturnType<typeof slotGeometry>;

function edgesAt(points: Point[], y: number) {
    const xs: number[] = [];
    for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length];
        if (y < Math.min(a.y, b.y) - 1e-7 || y > Math.max(a.y, b.y) + 1e-7) continue;
        if (Math.abs(a.y - b.y) < 1e-7) xs.push(a.x, b.x);
        else xs.push(a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y));
    }
    return xs.length ? { left: Math.min(...xs), right: Math.max(...xs) } : undefined;
}

// Bounding boxes of leaning books can overlap while their actual faces remain separated.
export function requiredOffset(a: Slot, b: Slot) {
    const top = Math.max(Math.min(...a.polygon.map(p => p.y)), Math.min(...b.polygon.map(p => p.y)));
    const ys = [top, 0, ...a.polygon.map(p => p.y), ...b.polygon.map(p => p.y)]
        .filter(y => y >= top - 1e-7 && y <= 1e-7);
    let offset = -Infinity;
    for (const y of ys) {
        const ae = edgesAt(a.polygon, y), be = edgesAt(b.polygon, y);
        if (ae && be) offset = Math.max(offset, ae.right - be.left);
    }
    return Number.isFinite(offset) ? offset : a.width;
}

export function packShelf<T>(items: T[], geometry: (item: T) => Slot, available: number, gap: number) {
    type Entry = { item: T; slot: Slot; x: number; margin: number };
    const rows: Entry[][] = [[]];
    let right = 0;
    for (const item of items) {
        const slot = geometry(item);
        let row = rows[rows.length - 1];
        let x = Math.max(0, ...row.map(previous => previous.x + requiredOffset(previous.slot, slot) + gap));
        if (row.length && Math.max(right, x + slot.width) > available + 1e-6) {
            row = []; rows.push(row); right = 0; x = 0;
        }
        const last = row[row.length - 1];
        row.push({ item, slot, x, margin: last ? x - (last.x + last.slot.width + gap) : 0 });
        right = Math.max(right, x + slot.width);
    }
    return rows;
}
