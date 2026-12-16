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

