import '../css/shelf.css';
import { useState } from 'react';
import type { CSSProperties } from 'react';
import type { Book } from '../../../types';
import { highResolutionBookImage } from '../../../lib/bookImages';
const sizes = [
    [51, 238],
    [66, 226],
    [55, 233],
    [47, 219],
    [68, 253],
    [50, 224],
    [52, 236],
    [48, 213],
    [57, 230],
    [57, 219],
    [49, 247],
    [55, 225],
];
const ink = [
    '#f4efe2',
    '#243c4a',
    '#162c35',
    '#ece1bc',
    '#25372d',
    '#2f2929',
    '#f3ede1',
    '#3c3122',
    '#eae6d5',
    '#343c4b',
    '#eceeee',
    '#302a41',
];
const series = [
    'DEMIAN',
    'NATURE LIBRARY',
    'ATOMIC HABITS',
    'FICTION',
    'SAPIENS',
    'VIRGINIA WOOLF',
    'TRAVEL ESSAY',
    'ALMOND',
    'SMALL THINGS',
    'LITERATURE',
    'HUMAN ACTS',
    'BOOKS & CHANCE',
];
const jacketColors = [
    '#3d6578',
    '#708376',
    '#a46a58',
    '#d3bd82',
    '#526c62',
    '#40383a',
    '#76929a',
    '#796b58',
    '#b17e78',
    '#536987',
    '#76856d',
    '#514660',
];
function titleColumns(title: string) {
    if (title.length < 10) return [title];
    const mid = title.length / 2;
    const breaks = Array.from(title.matchAll(/\s+/g), (match) => match.index ?? 0);
    const nearest =
        breaks.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0] ?? Math.ceil(mid);
    return [title.slice(0, nearest).trim(), title.slice(nearest).trim()];
}
function JacketPrint({ design }: { design: number }) {
    return (
        <svg
            className='jacketPrint'
            viewBox='0 0 64 44'
            preserveAspectRatio='xMidYMid slice'
            aria-hidden='true'
            fill='none'
            stroke='currentColor'
            strokeWidth='.8'>
            {design % 4 === 0 ? (
                Array.from({ length: 11 }, (_, i) => (
                    <circle key={i} cx='4' cy='45' r={9 + i * 4.4} />
                ))
            ) : design % 4 === 1 ? (
                Array.from({ length: 8 }, (_, i) => (
                    <path key={i} d={`M-10 ${12 + i * 4}q13 -18 28 -3t31 0 32 -4`} />
                ))
            ) : design % 4 === 2 ? (
                <>
                    {Array.from({ length: 10 }, (_, i) => (
                        <path key={i} d={`m${i * 8 - 26} 46 37-46`} />
                    ))}
                </>
            ) : (
                <>
                    <circle cx='31' cy='23' r='16' />
                    <circle cx='31' cy='23' r='11' />
                    <path d='M0 36 64 12M0 39 64 15M9 43 58 1' />
                </>
            )}
        </svg>
    );
}
function PrinterMark({ variant }: { variant: number }) {
    return (
        <svg
            className='printerMark'
            width='17'
            height='16'
            viewBox='0 0 22 20'
            aria-hidden='true'
            stroke='currentColor'
            fill='none'
            strokeWidth='1.2'>
            {variant % 4 === 0 ? (
                <>
                    <path d='M2 16L11 2l9 14zM7 16l4-6 4 6' />
                </>
            ) : variant % 4 === 1 ? (
                <>
                    <path d='M2 10q7-10 14 0-7 10-14 0Zm14 0 4-4v8z' />
                    <circle cx='7' cy='9' r='.8' />
                </>
            ) : variant % 4 === 2 ? (
                <>
                    <circle cx='8' cy='11' r='5' />
                    <circle cx='14' cy='8' r='5' />
                </>
            ) : (
                <>
                    <path d='M3 4l8 4 8-4v11l-8 3-8-3zM11 8v10' />
                </>
            )}
        </svg>
    );
}
function isPlaceholderSpine(url: string) {
    try {
        const path = decodeURIComponent(new URL(url).pathname);
        return /(?:^|[/_.-])(?:no[_-]?image|no[_-]?img|no[_-]?cover|no[_-]?photo|placeholder|image[_-]?ready|default[_-]?(?:image|cover|spine))(?:[/_.-]|$)/i.test(path);
    } catch {
        return true;
    }
}
function BookSpine({ book, onSelect }: { book: Book; onSelect: (book: Book) => void }) {
    const [sideCoverFailed, setSideCoverFailed] = useState(false);
    const [sideCoverRatio, setSideCoverRatio] = useState<number | null>(null);
    const [sideCoverNaturalHeight, setSideCoverNaturalHeight] = useState<number | null>(null);
    const design = book.design % 12;
    const [fallbackWidth, fallbackHeight] = sizes[design];
    const physicalHeight = book.coverHeightMm && book.coverHeightMm >= 100 ? book.coverHeightMm : null;
    const physicalThickness = book.thicknessMm && book.thicknessMm >= 5 ? book.thicknessMm : null;
    const physicalDisplayHeight = physicalHeight
        ? Math.round(230 * physicalHeight / 210)
        : fallbackHeight;
    // Use the side-cover image's own height, scaled down to shelf pixels.
    // The ISBN length is a ceiling, so the image sizing cannot enlarge a book.
    const height = sideCoverNaturalHeight
        ? Math.min(Math.round(sideCoverNaturalHeight * 0.4), physicalDisplayHeight)
        : physicalDisplayHeight;
    const width = sideCoverRatio
        ? height * sideCoverRatio
        : physicalThickness
          ? physicalThickness * 2.2
          : fallbackWidth * 0.75;
    const titleSize =
        book.title.length > 10
            ? 1.32
            : book.title.length > 7
              ? 1.55
              : book.title.length < 4
                ? 2.5
                : 1.9;
    const customStyle = {
        '--spine-color': jacketColors[design],
        '--spine-ink': ink[design],
        '--book-width': `${width}px`,
        '--book-height': `${height}px`,
        '--cover-ratio': book.coverWidthMm && book.coverHeightMm
            ? `${book.coverWidthMm} / ${book.coverHeightMm}`
            : '0.7',
        '--title-size': `${titleSize}rem`,
    } as CSSProperties;
    const hasSideCover = Boolean(book.sideCoverUrl) && !isPlaceholderSpine(book.sideCoverUrl) &&
        book.sideCoverUrl !== book.coverUrl && !sideCoverFailed;
    return (
        <button
            className='bookSpine'
            data-design={design}
            data-api-spine={hasSideCover || undefined}
            style={customStyle}
            onClick={() => onSelect(book)}
            title={`${book.title} · ${book.author}`}
            aria-label={`${book.title} — ${book.author}`}>
            {hasSideCover && (
                <img
                    className='bookSpineApiImage'
                    src={highResolutionBookImage(book.sideCoverUrl)}
                    alt=''
                    loading='lazy'
                    referrerPolicy='no-referrer'
                    onLoad={(event) => {
                        const { naturalWidth, naturalHeight } = event.currentTarget;
                        if (!naturalWidth || !naturalHeight || naturalWidth / naturalHeight > 0.5) {
                            setSideCoverFailed(true);
                            return;
                        }
                        if (naturalWidth > 0 && naturalHeight > 0) {
                            setSideCoverRatio(naturalWidth / naturalHeight);
                            setSideCoverNaturalHeight(naturalHeight);
                        }
                    }}
                    onError={() => {
                        setSideCoverRatio(null);
                        setSideCoverNaturalHeight(null);
                        setSideCoverFailed(true);
                    }}
                />
            )}
            {!hasSideCover && (
                <>
                    <span className='spineSeries' aria-hidden='true'>
                        {series[design]}
                    </span>
                    <span className='spineTitle' data-columns={titleColumns(book.title).length}>
                        {titleColumns(book.title).map((part, i) => (
                            <span key={i}>{part}</span>
                        ))}
                    </span>
                    <span className='spineAuthor'>{book.author}</span>
                    <JacketPrint design={design} />
                    <span className='spineImprint'>
                        <PrinterMark variant={design} />
                        <span>{book.publisher}</span>
                    </span>
                </>
            )}
        </button>
    );
}
export default function BookShelf({
    books,
    onSelect,
}: {
    books: Book[];
    onSelect: (book: Book) => void;
}) {
    return (
        <div
            className='bookShelfWrapper bookShelfCompact'
            role='region'
            aria-label='책장. 좌우로 스와이프해 책을 둘러보세요.'
            tabIndex={0}>
            <div className='shelfStage'>
                <div className='bookRow'>
                    {books.map((book) => (
                        <BookSpine key={book.id} book={book} onSelect={onSelect} />
                    ))}
                </div>
                <div className='shelfLedge' aria-hidden='true' />
            </div>
        </div>
    );
}


