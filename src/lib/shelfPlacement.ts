type Point = { x: number; y: number };

export function slotGeometry(width: number, height: number, tilted: boolean) {
    const angle = tilted ? -2 : 0;
    const radians = angle * Math.PI / 180, sin = Math.sin(radians), cos = Math.cos(radians);
    const minX = Math.min(0, height * sin), minY = Math.min(0, width * sin - height * cos);
    const left = -minX;
    // Coordinates relative to the lowest point on the shelf, with y increasing downwards.
    const point = (x: number, y: number): Point => ({ x: left + x * cos - y * sin, y: x * sin + y * cos });
    return { width: width * cos - minX, height: -minY, left, top: -minY - height, angle,
        polygon: [point(0, 0), point(width, 0), point(width, -height), point(0, -height)] };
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
    const top = -Math.min(a.height, b.height);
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
