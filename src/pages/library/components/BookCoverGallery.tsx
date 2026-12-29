import { useState } from 'react';
import type { CSSProperties } from 'react';
import type { Book } from '../../../types';
import Icon from '../../../components/Icon';
import { BookCoverImage } from '../../../components/BookCoverImage';
import { bookImageCandidates, highResolutionBookImage, imageCrop } from '../../../lib/bookImages';
import { api } from '../../../lib/api';
import type { ImageCrop } from '../../../types';
import { extractCoverColor } from '../../../lib/coverPalette';
import '../css/book-cover-gallery.css';

const panelColors = [
    '#f3c8d4', '#75aeb5', '#bddcf3', '#91aac8',
    '#68add5', '#30363b', '#81d4df', '#63a7a1',
    '#e9c889', '#b8a8ce', '#8da98f', '#dca58e',
];

const defaultColor = '#3E4A87';
const colorCache = new Map<string, string>();
const savedKeys = new Set<string>();
const colorKey = (url: string, crop?: ImageCrop) => JSON.stringify([url, crop ?? null]);
const savedColor = (color?: string) => color && /^#[\da-f]{6}$/i.test(color) &&
    color.toUpperCase() !== defaultColor ? color : undefined;

function titleInk(color: string) {
    const channels = [1, 3, 5].map(i => {
        const n = parseInt(color.slice(i, i + 2), 16) / 255;
        return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
    });
    const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    return luminance > 0.3 ? '#10232b' : '#ffffff';
}


function CoverCard({ book, onSelect }: { book: Book; onSelect: (book: Book) => void }) {
    const urls = bookImageCandidates(book, 'cover');
    const primary = urls[0];
    const primaryKey = primary ? colorKey(primary, imageCrop(book, 'cover', primary)) : '';
    const [coverColor, setCoverColor] = useState<string | undefined>(() =>
        savedColor(book.color) ?? colorCache.get(primaryKey));
    const panelColor = coverColor ?? panelColors[Math.abs(book.design) % panelColors.length];
    const panelStyle = {
        '--cover-panel-color': panelColor,
        '--cover-title-color': titleInk(panelColor),
    } as CSSProperties;

    return (
        <button
            className='bookCoverCard'
            type='button'
            onClick={() => onSelect(book)}
            style={panelStyle}
            title={`${book.title} · ${book.author}`}
            aria-label={`${book.title} 표지 보기`}>
                    <BookCoverImage book={book}
                        className='bookCoverCardImage'
                        alt={`${book.title} 표지`}
                        loading='lazy'
                        referrerPolicy='no-referrer'
                        onLoad={(event) => {
                            const source = event.currentTarget;
                            const url = urls.find(candidate => highResolutionBookImage(candidate) === source.getAttribute('src'));
                            if (!url) return;
                            const crop = imageCrop(book, 'cover', url);
                            const key = colorKey(url, crop);
                            const persist = (color: string) => {
                                const savedKey = JSON.stringify([book.id, key]);
                                if (url !== primary || savedColor(book.color) || savedKeys.has(savedKey)) return;
                                savedKeys.add(savedKey);
                                void api(`books/${book.id}/cover-color`, {
                                    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ url, crop: crop ?? null, color }),
                                }).then(response => { if (!response.ok) savedKeys.delete(savedKey); })
                                    .catch(() => { savedKeys.delete(savedKey); });
                            };
                            const existing = url === primary ? savedColor(book.color) ?? colorCache.get(key) : colorCache.get(key);
                            if (existing) { setCoverColor(existing); persist(existing); return; }
                            const probe = new Image();
                            probe.crossOrigin = 'anonymous';
                            probe.onload = () => {
                                const color = extractCoverColor(probe, crop);
                                if (!color) return;
                                colorCache.set(key, color);
                                setCoverColor(color);
                                // A failed custom image may recover later; persist only the primary.
                                persist(color);
                            };
                            probe.src = highResolutionBookImage(url);
                        }}
                        fallback={<span className='bookCoverCardFallback' aria-hidden='true'>
                        <Icon name='book' size={25} />
                    </span>}
                    />
            <span className='bookCoverCardTitle' aria-hidden='true'><span>{book.title}</span></span>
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
                    <CoverCard key={JSON.stringify([book.id, book.coverUrl, book.customCoverUrl, book.coverCrops])}
                        book={book} onSelect={onSelect} />
                ))}
            </div>
        </section>
    );
}
