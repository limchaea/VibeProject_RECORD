import type { ImageCrop, ImageCrops } from '../types';

/** Prefer YES24's high resolution product image while keeping other providers' URLs intact. */
export function highResolutionBookImage(url: string | undefined | null): string {
    if (!url) return '';
    try {
        const parsed = new URL(url);
        if (parsed.hostname === 'image.yes24.com') {
            parsed.pathname = parsed.pathname.replace(/\/(?:S|M|L|XL)$/i, '/XL');
            return parsed.toString();
        }
    } catch {
        // Keep non-URL image references untouched.
    }
    return url;
}
type ImageBook = { coverUrl?: string; sideCoverUrl?: string; customCoverUrl?: string; customSideCoverUrl?: string; coverCrops?: ImageCrops; sideCoverCrops?: ImageCrops };

export function imageCrop(book: ImageBook, kind: 'cover' | 'spine', url: string): ImageCrop | undefined {
    return (kind === 'cover' ? book.coverCrops : book.sideCoverCrops)?.[url];
}

export function validImageUrl(value?: string | null): string {
    const url = value?.trim() ?? '';
    try {
        const parsed = new URL(url);
        return /^https?:$/.test(parsed.protocol) && parsed.hostname && !parsed.username && !parsed.password && !/\s/.test(url) ? url : '';
    } catch { return ''; }
}
export function bookImageCandidates(book: ImageBook, kind: 'cover' | 'spine'): string[] {
    const candidates = kind === 'cover' ? [book.customCoverUrl, book.coverUrl] : [book.customSideCoverUrl, book.sideCoverUrl];
    return [...new Set(candidates.map(validImageUrl).filter(url => {
        if (!url) return false;
        const path = new URL(url).pathname;
        if (/(?:^|[/_.-])(?:no[_-]?image|no[_-]?img|no[_-]?cover|no[_-]?photo|placeholder|image[_-]?ready|default[_-]?(?:image|cover|spine))(?:[/_.-]|$)/i.test(path)) return false;
        return kind !== 'spine' || ![book.coverUrl, book.customCoverUrl].includes(url);
    }))];
}

export function checkImageUrl(url: string, spine = false): Promise<boolean> {
    if (!validImageUrl(url)) return Promise.resolve(false);
    return new Promise(resolve => {
        const image = new Image();
        const finish = (ok: boolean) => { clearTimeout(timer); image.onload = null; image.onerror = null; resolve(ok); };
        const timer = setTimeout(() => finish(false), 8000);
        image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0 && (!spine || image.naturalWidth / image.naturalHeight <= 0.5));
        image.onerror = () => finish(false);
        image.referrerPolicy = 'no-referrer';
        image.src = url;
    });
}

const yesSpineHashes = new Set([
    '8ce49c510667331380923946071031f929a28b028fe337d095861f6d840d0a6e',
    '3bc59d18c1dc61bc6c4d1358f8d4d61bfebf438a006b149341f183619213d680',
    'd71273c3aed47eea3d6593d52d72ebb77c5b0fa01403120a5e8839fb05f72fc2',
]);
const placeholderChecks = new Map<string, Promise<boolean>>();

/** Verify known provider placeholders by content. A failed CORS check is inconclusive. */
export function isKnownSpinePlaceholder(url: string, width: number, height: number): Promise<boolean> {
    let parsed: URL;
    try { parsed = new URL(url); } catch { return Promise.resolve(false); }
    if (parsed.hostname !== 'image.yes24.com' || !/^\/goods\/\d+\/SIDE\/(?:S|M|L|XL)$/i.test(parsed.pathname)
        || !height || Math.abs(width / height - 0.7) > 0.02) return Promise.resolve(false);
    const cached = placeholderChecks.get(url);
    if (cached) return cached;
    const check = (async () => {
        try {
            const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
            if (!response.ok || !globalThis.crypto?.subtle) return false;
            const digest = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
            const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
            return yesSpineHashes.has(hash);
        } catch { return false; }
    })();
    placeholderChecks.set(url, check);
    return check;
}
