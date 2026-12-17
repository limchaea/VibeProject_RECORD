import '../css/shelf.css';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { Book } from '../../../types';
import { bookImageCandidates, highResolutionBookImage, imageCrop } from '../../../lib/bookImages';
import { CroppedImage } from '../../../components/CroppedImage';
import { resolveDimensions, shelfScale } from '../../../lib/bookDimensions';
import { packShelf, shelfTilts, slotGeometry } from '../../../lib/shelfPlacement';
const SHELF_GAP = 1;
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
type ImageSize = { width: number; height: number };
function BookSpine({ book, onSelect, width, height, coverWidth, margin, tilt, spineUrl, coverUrl, onImageSize, onImageError, onPreviewChange }: {
    book: Book; onSelect: (book: Book) => void; width: number; height: number; margin: number;
    coverWidth: number;
    tilt: number;
    spineUrl?: string; coverUrl?: string; onImageSize: (url: string, size: ImageSize) => void; onImageError: (url: string) => void;
    onPreviewChange: (key: string, active: boolean) => void;
}) {
    const design = book.design % 12;
    const [coverRequested, setCoverRequested] = useState(false);
    const [hovered, setHovered] = useState(false);
    const slotRef = useRef<HTMLSpanElement>(null);
    const revealingScroll = useRef(false);
    useEffect(() => {
        if (!hovered) return;
        const onMove = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse') return;
            revealingScroll.current = false;
            const rect = slotRef.current?.getBoundingClientRect();
            if (!rect || event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top - 4 || event.clientY > rect.bottom) {
                setHovered(false);
                onPreviewChange(`${book.id}:hover`, false);
            }
        };
        document.addEventListener('pointermove', onMove);
        return () => document.removeEventListener('pointermove', onMove);
    }, [hovered, book.id, onPreviewChange]);
    useEffect(() => () => {
        onPreviewChange(`${book.id}:hover`, false);
        onPreviewChange(`${book.id}:focus`, false);
    }, [book.id, onPreviewChange]);
    // Only request known YES24 thumbnails near the viewport. Other URLs are loaded on demand.
    useEffect(() => {
        const slot = slotRef.current;
        if (!slot || !coverUrl || !('IntersectionObserver' in window)) return;
        const thumbnail = new URL(coverUrl);
        if (thumbnail.hostname !== 'image.yes24.com' || !/\/(?:S|M|L|XL)$/i.test(thumbnail.pathname)) return;
        thumbnail.pathname = thumbnail.pathname.replace(/\/(?:S|M|L|XL)$/i, '/S');
        let image: HTMLImageElement | undefined;
        const observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            observer.disconnect();
            image = new Image();
            image.referrerPolicy = 'no-referrer';
            image.onload = () => {
                if (image?.naturalWidth && image.naturalHeight) onImageSize(coverUrl, { width: image.naturalWidth, height: image.naturalHeight });
            };
            image.src = thumbnail.toString();
        });
        observer.observe(slot);
        return () => { observer.disconnect(); if (image) image.onload = null; };
    }, [coverUrl, onImageSize]);
    const slot = slotGeometry(width, height, tilt);
    // The open cover is at rotateY(0deg). The spine projects from -90deg.
    const perspective = 460;
    const openGutter = 6;
    const openLeft = openGutter * (1 + width / perspective);
    const openWidth = openLeft + coverWidth + openGutter;
    const titleParts = width < 32 ? [book.title] : titleColumns(book.title);
    const titleFit = Math.min(width * .7, (height - 30) / Math.max(1, Math.ceil(book.title.length / (width >= 32 ? 2 : 1))), 24);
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
        '--title-size': `${titleSize}rem`,
    } as CSSProperties;
    const hasSideCover = Boolean(spineUrl);
    function revealCover() { setCoverRequested(true); }
    return <span ref={slotRef} className='bookSpineSlot' data-hovered={hovered || undefined} style={{ height: slot.height,
        '--packed-margin': `${margin}px`, '--book-pivot': `${slot.pivot}px`,
        '--closed-width': `${slot.width}px`, '--open-width': `${openWidth}px`,
        '--open-left': `${openLeft}px`,
        '--cover-depth-ratio': coverWidth / perspective,
        '--spine-width': `${width}px`, '--cover-width': `${coverWidth}px`,
        '--book-left': `${slot.left}px`, '--book-top': `${slot.top}px`, '--book-angle': `${slot.angle}deg`,
    } as CSSProperties}
        onPointerEnter={event => {
            if (event.pointerType === 'mouse' && matchMedia('(hover: hover) and (pointer: fine)').matches) {
                revealingScroll.current = false;
                setHovered(true);
                onPreviewChange(`${book.id}:hover`, true);
                revealCover();
            }
        }}
        onPointerLeave={() => { if (!revealingScroll.current) { setHovered(false); onPreviewChange(`${book.id}:hover`, false); } }}
        onTransitionEnd={event => {
            if (event.target !== event.currentTarget || event.propertyName !== 'width') return;
            const slotElement = event.currentTarget;
            if (!slotElement.matches('[data-hovered="true"], :has(:focus-visible)')) return;
            const shelf = slotElement.closest<HTMLElement>('.bookShelfWrapper');
            if (!shelf) return;
            const right = slotElement.getBoundingClientRect().right;
            const edge = shelf.getBoundingClientRect().right;
            if (right > edge) {
                revealingScroll.current = true;
                shelf.scrollBy({ left: right - edge + 12, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
            }
        }}>
        <button
            className='bookTurnButton'
            style={customStyle}
            onFocus={event => { if (event.currentTarget.matches(':focus-visible')) { revealCover(); onPreviewChange(`${book.id}:focus`, true); } }}
            onBlur={() => onPreviewChange(`${book.id}:focus`, false)}
            onClick={() => onSelect(book)}
            aria-label={`${book.title} — ${book.author}`}>
          <span className='bookSpine bookSpineFace' aria-hidden='true'
            data-design={design}
            data-narrow={width < 32 || undefined}
            data-tiny={width < 18 || undefined}
            data-api-spine={hasSideCover || undefined}
            style={{ ...customStyle, '--title-fit-size': `${Math.max(4, titleFit)}px` } as CSSProperties}
            >
            {hasSideCover && (
                <CroppedImage
                    className='bookSpineApiImage'
                    src={highResolutionBookImage(spineUrl)}
                    crop={imageCrop(book, 'spine', spineUrl!)}
                    alt=''
                    loading='lazy'
                    referrerPolicy='no-referrer'
                    onLoad={(event) => {
                        const { naturalWidth, naturalHeight } = event.currentTarget;
                        if (!naturalWidth || !naturalHeight) onImageError(spineUrl!);
                        else onImageSize(spineUrl!, { width: naturalWidth, height: naturalHeight });
                    }}
                    onError={() => onImageError(spineUrl!)}
                />
            )}
            {!hasSideCover && (
                <>
                    <span className='spineSeries' aria-hidden='true'>
                        {series[design]}
                    </span>
                    <span className='spineTitle' data-columns={titleParts.length}>
                        {titleParts.map((part, i) => (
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
          </span>
          <span className='bookTurnScene' aria-hidden='true'>
          <span className='bookTurnCover' data-image={coverRequested && !!coverUrl || undefined}>
            {coverRequested && coverUrl ? <CroppedImage className='bookTurnCoverImage'
                src={highResolutionBookImage(coverUrl)} crop={imageCrop(book, 'cover', coverUrl)}
                alt='' referrerPolicy='no-referrer'
                onLoad={event => onImageSize(coverUrl, { width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
                onError={() => onImageError(coverUrl)} /> :
              <span className='bookTurnGeneratedCover'>
                <span>{book.title}</span><small>{book.author}</small><small>{book.publisher}</small>
              </span>}
          </span>
          </span>
        </button>
    </span>;
}
export default function BookShelf({
    books,
    allBooks = books,
    onSelect,
}: {
    books: Book[];
    allBooks?: Book[];
    onSelect: (book: Book) => void;
}) {
    const wrapper = useRef<HTMLDivElement>(null);
    const [imageSizes, setImageSizes] = useState<Record<string, ImageSize>>({});
    const [failedImages, setFailedImages] = useState<Set<string>>(() => new Set());
    const previews = useRef(new Set<string>());
    const pendingSizes = useRef<Record<string, ImageSize>>({});
    const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const onPreviewChange = useCallback((key: string, active: boolean) => {
        if (active) {
            previews.current.add(key);
            if (settleTimer.current) { clearTimeout(settleTimer.current); settleTimer.current = null; }
        } else {
            previews.current.delete(key);
            if (previews.current.size || settleTimer.current || !Object.keys(pendingSizes.current).length) return;
            settleTimer.current = setTimeout(() => {
                const sizes = pendingSizes.current;
                pendingSizes.current = {};
                settleTimer.current = null;
                setImageSizes(old => ({ ...old, ...sizes }));
            }, 950);
        }
    }, []);
    useEffect(() => () => { if (settleTimer.current) clearTimeout(settleTimer.current); }, []);
    const onImageSize = useCallback((url: string, size: ImageSize) => {
        if (!(size.width > 0 && size.height > 0)) return;
        // Keep geometry fixed during a preview and its closing transition.
        if (previews.current.size || settleTimer.current) { pendingSizes.current[url] = size; return; }
        setImageSizes(old => old[url]?.width === size.width && old[url]?.height === size.height ? old : { ...old, [url]: size });
    }, []);
    function onImageError(url: string) {
        setFailedImages(old => old.has(url) ? old : new Set([...old, url]));
    }
    const [layout, setLayout] = useState({ width: 800, height: 220, padding: 28 });
    // A fresh seed on each shelf mount keeps the arrangement stable through renders.
    const [tiltSeed] = useState(() => Math.floor(Math.random() * 4294967296));
    const tilts = useMemo(() => shelfTilts(allBooks.map(b => b.id), tiltSeed), [allBooks, tiltSeed]);
    useLayoutEffect(() => {
        const el = wrapper.current;
        if (!el) return;
        const measure = () => {
            const stage = el.querySelector<HTMLElement>('.shelfStage');
            const row = el.querySelector<HTMLElement>('.bookRow');
            if (!stage || !row) return;
            const padding = parseFloat(getComputedStyle(row).paddingLeft) || 0;
            const next = { width: el.clientWidth, height: stage.clientHeight, padding };
            setLayout(old => old.width === next.width && old.height === next.height && old.padding === next.padding ? old : next);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);
    const dimensions = useMemo(() => resolveDimensions(allBooks), [allBooks]);
    const available = Math.max(1, layout.width - layout.padding * 2);
    const rotatedMax = Math.max(210, ...allBooks.map(b => {
        const d = dimensions.get(b.id)!;
        return slotGeometry(d.thicknessMm, d.coverHeightMm, tilts.get(b.id) ?? 0).height;
    }));
    const scale = Math.min(shelfScale(dimensions.values(), Math.max(0, layout.height - 28)),
        Math.max(0, layout.height - 28) / rotatedMax,
        available / Math.max(1, ...allBooks.map(b => {
            const d = dimensions.get(b.id)!;
            return slotGeometry(d.thicknessMm, d.coverHeightMm, tilts.get(b.id) ?? 0).width;
        })));
    const display = new Map(allBooks.map(book => {
        const d = dimensions.get(book.id)!;
        const url = bookImageCandidates(book, 'spine').find(u => !failedImages.has(u));
        const coverUrl = bookImageCandidates(book, 'cover').find(u => !failedImages.has(u));
        const ratioFor = (kind: 'spine' | 'cover', imageUrl: string | undefined, fallback: number) => {
            const size = imageUrl ? imageSizes[imageUrl] : undefined;
            const crop = imageUrl ? imageCrop(book, kind, imageUrl) : undefined;
            return size ? size.width * (crop?.width ?? 1) / (size.height * (crop?.height ?? 1)) : fallback;
        };
        const spineRatio = ratioFor('spine', url, d.thicknessMm / d.coverHeightMm);
        const coverRatio = ratioFor('cover', coverUrl, d.coverWidthMm / d.coverHeightMm);
        const maxBookHeight = d.coverHeightMm * scale;
        const spineDisplayHeight = Math.min(maxBookHeight, d.thicknessMm * scale / spineRatio);
        const coverDisplayHeight = Math.min(maxBookHeight, d.coverWidthMm * scale / coverRatio);
        const commonHeight = Math.min(spineDisplayHeight, coverDisplayHeight, maxBookHeight,
            available / (spineRatio + coverRatio + Math.abs(Math.sin((tilts.get(book.id) ?? 0) * Math.PI / 180))));
        // Use the same pixel dimensions for the upright slot, both faces and packing.
        const upright = !tilts.get(book.id);
        const height = upright ? Math.round(commonHeight) : commonHeight;
        const width = upright ? Math.round(height * spineRatio) : height * spineRatio;
        const coverWidth = upright ? Math.round(height * coverRatio) : height * coverRatio;
        return [book.id, { url, coverUrl, width, coverWidth, height }];
    }));
    const rows = packShelf(books, b => {
        const d = display.get(b.id)!;
        return slotGeometry(d.width, d.height, tilts.get(b.id) ?? 0);
    }, available, SHELF_GAP);
    return (
        <div
            ref={wrapper}
            style={{ '--shelf-gap': `${SHELF_GAP}px` } as CSSProperties}
            className='bookShelfWrapper bookShelfCompact'
            role='region'
            aria-label='책장. 좌우로 스와이프해 책을 둘러보세요.'
            tabIndex={0}>
            {rows.map((row, index) => <div className='shelfStage' key={index}>
                <div className='bookRow'>
                    {row.map(({ item: book, margin }) => (
                        <BookSpine key={book.id} book={book} onSelect={onSelect}
                            margin={margin} tilt={tilts.get(book.id) ?? 0}
                            width={display.get(book.id)!.width} height={display.get(book.id)!.height}
                            coverWidth={display.get(book.id)!.coverWidth}
                            spineUrl={display.get(book.id)!.url} coverUrl={display.get(book.id)!.coverUrl}
                            onImageSize={onImageSize} onImageError={onImageError} onPreviewChange={onPreviewChange} />
                    ))}
                </div>
                <div className='shelfLedge' aria-hidden='true' />
            </div>)}
        </div>
    );
}


