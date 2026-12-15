import { useState } from 'react';
import type { CSSProperties } from 'react';
import type { Book } from '../../../types';
import Icon from '../../../components/Icon';
import { highResolutionBookImage } from '../../../lib/bookImages';
import '../css/book-cover-gallery.css';

const panelColors = [
    '#f3c8d4', '#75aeb5', '#bddcf3', '#91aac8',
    '#68add5', '#30363b', '#81d4df', '#63a7a1',
    '#e9c889', '#b8a8ce', '#8da98f', '#dca58e',
];

function extractCoverColor(image: HTMLImageElement): string | null {
    try {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return null;

        canvas.width = 32;
        canvas.height = 32;
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        const buckets = new Map<string, { r: number; g: number; b: number; count: number; score: number }>();

        for (let i = 0; i < pixels.length; i += 4) {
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

        const dominant = [...buckets.values()].sort((a, b) => b.score - a.score)[0];
        if (!dominant) return null;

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
        return `rgb(${r} ${g} ${b})`;
    } catch {
        // Cross-origin images without CORS permission cannot be sampled by canvas.
        return null;
    }
}

function CoverCard({ book, onSelect }: { book: Book; onSelect: (book: Book) => void }) {
    const [failed, setFailed] = useState(false);
    const [coverColor, setCoverColor] = useState<string | null>(null);
    const cover = highResolutionBookImage(book.coverUrl);
    const panelStyle = {
        '--cover-panel-color': coverColor ?? panelColors[Math.abs(book.design) % panelColors.length],
    } as CSSProperties;

    return (
        <button
            className='bookCoverCard'
            type='button'
            onClick={() => onSelect(book)}
            style={panelStyle}
            title={`${book.title} · ${book.author}`}
            aria-label={`${book.title} 표지 보기`}>
                {cover && !failed ? (
                    <img
                        className='bookCoverCardImage'
                        src={cover}
                        alt={`${book.title} 표지`}
                        loading='lazy'
                        referrerPolicy='no-referrer'
                        onLoad={(event) => {
                            const source = event.currentTarget;
                            const probe = new Image();
                            probe.crossOrigin = 'anonymous';
                            probe.onload = () => setCoverColor(extractCoverColor(probe));
                            probe.src = source.currentSrc || source.src;
                        }}
                        onError={() => setFailed(true)}
                    />
                ) : (
                    <span className='bookCoverCardFallback' aria-hidden='true'>
                        <Icon name='book' size={25} />
                    </span>
                )}
        </button>
    );
}

export default function BookCoverGallery({
    books,
    onSelect,
}: {
    books: Book[];
    onSelect: (book: Book) => void;
}) {
    if (!books.length) return null;

    return (
        <section className='bookCoverGallery' aria-label='등록된 책 표지'>
            <div className='bookCoverGalleryGrid'>
                {books.map((book) => (
                    <CoverCard key={book.id} book={book} onSelect={onSelect} />
                ))}
            </div>
        </section>
    );
}
