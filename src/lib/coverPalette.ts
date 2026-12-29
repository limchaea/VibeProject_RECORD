import type { ImageCrop } from '../types';

function colorDistance(a: string, b: string): number {
    return Math.hypot(...[1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));
}

function colorFromBucket(dominant: { r: number; g: number; b: number; count: number }): string {
    let r = Math.round(dominant.r / dominant.count);
    let g = Math.round(dominant.g / dominant.count);
    let b = Math.round(dominant.b / dominant.count);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    let h = 0;
    let s = max === 0 ? 0 : delta / max;
    let l = (max + min) / 510;

    if (delta) {
        if (max === r) h = ((g - b) / delta) % 6;
        else if (max === g) h = (b - r) / delta + 2;
        else h = (r - g) / delta + 4;
        h *= 60;
        if (h < 0) h += 360;
    }

    s = Math.min(0.5, Math.max(0.2, s * 0.72));
    l = Math.min(0.76, Math.max(0.52, l + 0.18));
    const chroma = (1 - Math.abs(2 * l - 1)) * s;
    const x = chroma * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - chroma / 2;
    const [rr, gg, bb] =
        h < 60 ? [chroma, x, 0] : h < 120 ? [x, chroma, 0] : h < 180 ? [0, chroma, x] : h < 240 ? [0, x, chroma] : h < 300 ? [x, 0, chroma] : [chroma, 0, x];
    r = Math.round((rr + m) * 255);
    g = Math.round((gg + m) * 255);
    b = Math.round((bb + m) * 255);
    return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}

export function extractCoverPalette(image: HTMLImageElement, crop?: ImageCrop): string[] {
    try {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return [];

        canvas.width = 32;
        canvas.height = 32;
        const region = crop ?? { x: 0, y: 0, width: 1, height: 1 };
        context.drawImage(image, region.x * image.naturalWidth, region.y * image.naturalHeight,
            region.width * image.naturalWidth, region.height * image.naturalHeight, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        const buckets = new Map<string, { r: number; g: number; b: number; count: number; score: number }>();

        for (let i = 0; i < pixels.length; i += 4) {
            if (pixels[i + 3] < 128) continue;
            const r = pixels[i];
            const g = pixels[i + 1];
            const b = pixels[i + 2];
            const high = Math.max(r, g, b);
            const low = Math.min(r, g, b);
            const saturation = high ? (high - low) / high : 0;
            const lightness = (high + low) / 2;
            if (lightness < 30 || lightness > 242) continue;

            const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
            const bucket = buckets.get(key) ?? { r: 0, g: 0, b: 0, count: 0, score: 0 };
            bucket.r += r;
            bucket.g += g;
            bucket.b += b;
            bucket.count += 1;
            bucket.score += 1 + saturation * 1.5;
            buckets.set(key, bucket);
        }

        const ranked = [...buckets.values()].sort((a, b) => b.score - a.score);
        const colors: string[] = [];
        for (const dominant of ranked) {
            const color = colorFromBucket(dominant);
            if (!colors.some(existing => colorDistance(existing, color) < 35)) colors.push(color);
            if (colors.length === 3) break;
        }
        return colors;
    } catch {
        // Cross-origin images without CORS permission cannot be sampled by canvas.
        return [];
    }
}


export function extractCoverColor(image: HTMLImageElement, crop?: ImageCrop): string | null {
    return extractCoverPalette(image, crop)[0] ?? null;
}

/** Stable per-record assignment, independent of ISBN and list order. */
export function spineFinish(id: number): 'solid' | 'gradient' {
    let hash = id | 0;
    hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
    hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
    hash ^= hash >>> 16;
    return (hash >>> 0) / 4294967296 < 0.3 ? 'gradient' : 'solid';
}

export function paletteInk(colors: string[]): string {
    const luminances = colors.map(color => {
        const [r, g, b] = [1, 3, 5].map(i => {
            const v = parseInt(color.slice(i, i + 2), 16) / 255;
            return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
        });
        return .2126 * r + .7152 * g + .0722 * b;
    });
    const darkContrast = Math.min(...luminances.map(l => (l + .05) / .05));
    const lightContrast = Math.min(...luminances.map(l => 1.05 / (l + .05)));
    return darkContrast >= lightContrast ? '#10232b' : '#ffffff';
}

const paletteLoads = new Map<string, Promise<string[]>>();
const queue: Array<() => void> = [];
let activeLoads = 0;

/** Limit concurrent probes; cache failures too, so CORS errors do not trigger retries on render. */
export function loadCoverPalette(url: string, crop?: ImageCrop): Promise<string[]> {
    const key = JSON.stringify([url, crop ?? null]);
    const cached = paletteLoads.get(key);
    if (cached) return cached;
    const result = new Promise<string[]>(resolve => {
        const start = () => {
            activeLoads++;
            const image = new Image();
            let finished = false;
            const finish = (colors: string[]) => {
                if (finished) return;
                finished = true;
                clearTimeout(timer);
                image.onload = null;
                image.onerror = null;
                activeLoads--;
                resolve(colors);
                queue.shift()?.();
            };
            const timer = setTimeout(() => finish([]), 10000);
            image.crossOrigin = 'anonymous';
            image.referrerPolicy = 'no-referrer';
            image.onload = () => finish(image.naturalWidth ? extractCoverPalette(image, crop) : []);
            image.onerror = () => finish([]);
            image.src = url;
        };
        if (activeLoads < 4) start();
        else queue.push(start);
    });
    paletteLoads.set(key, result);
    return result;
}

