import type { ImageCrop } from '../types';

// ratio is in normalized image coordinates, accounting for the original pixel aspect ratio.
export function fitCrop(bounds: ImageCrop, ratio: number): ImageCrop {
    const width = Math.min(bounds.width, bounds.height * ratio);
    const height = width / ratio;
    return { x: bounds.x + (bounds.width - width) / 2, y: bounds.y + (bounds.height - height) / 2, width, height };
}

export function resizeFitted(crop: ImageCrop, corner: string, dx: number, dy: number, ratio: number): ImageCrop {
    const west = corner.includes('w'), north = corner.includes('n');
    const ax = west ? crop.x + crop.width : crop.x;
    const ay = north ? crop.y + crop.height : crop.y;
    const wantedW = crop.width + (west ? -dx : dx);
    const wantedH = crop.height + (north ? -dy : dy);
    const desired = Math.abs(dx) >= Math.abs(dy * ratio) ? wantedW : wantedH * ratio;
    const limit = Math.min(west ? ax : 1 - ax, (north ? ay : 1 - ay) * ratio);
    const width = Math.min(limit, Math.max(Math.min(.001, limit), desired));
    const height = width / ratio;
    return { x: west ? ax - width : ax, y: north ? ay - height : ay, width, height };
}
