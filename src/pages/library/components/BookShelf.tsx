import '../css/shelf.css';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { Book, ImageCrop } from '../../../types';
import {
    bookImageCandidates,
    highResolutionBookImage,
    imageCrop,
    isKnownSpinePlaceholder,
} from '../../../lib/bookImages';
import { paletteInk, spineFinish } from '../../../lib/coverPalette';
import {
    ink,
    jacketColors,
    useSpinePalette,
    GeneratedSpineDetails,
} from '../../../components/GeneratedBookSpine';
import { CroppedImage } from '../../../components/CroppedImage';
import { resolveDimensions, shelfScale, shelfBookSize } from '../../../lib/bookDimensions';
import { packShelf, requiredOffset, shelfTilts, slotGeometry } from '../../../lib/shelfPlacement';
const SHELF_GAP = 2;
const OPEN_GAP = 30;
function artworkRatio(
    sourceRatio: number | undefined,
    crop: ImageCrop | undefined,
    fallback: number,
) {
    const ratio = (sourceRatio ?? 0) * ((crop?.width ?? 1) / (crop?.height ?? 1));
    return Number.isFinite(ratio) && ratio > 0 ? ratio : fallback;
}

function BookSpine({
    book,
    onSelect,
    width,
    height,
    coverWidth,
    margin,
    previous,
    next,
    afterOpenMargin,
    tilt,
    spineUrl,
    coverUrl,
    artwork,
    coverArtworkWidth,
    onImageLoad,
    onImageError,
}: {
    book: Book;
    onSelect: (book: Book) => void;
    width: number;
    height: number;
    margin: number;
    coverWidth: number;
    tilt: number;
    artwork: { width: number; height: number };
    coverArtworkWidth: number;
    previous?: ReturnType<typeof slotGeometry>;
    next?: ReturnType<typeof slotGeometry>;
    afterOpenMargin: number;
    onImageLoad: (url: string, width: number, height: number) => void;
    spineUrl?: string;
    coverUrl?: string;
    onImageError: (url: string) => void;
}) {
    const design = book.design % 12;
    const [coverRequested, setCoverRequested] = useState(false);
    const [hovered, setHovered] = useState(false);
    const spineCrop = spineUrl ? imageCrop(book, 'spine', spineUrl) : undefined;
    const coverCrop = coverUrl ? imageCrop(book, 'cover', coverUrl) : undefined;
    const slotRef = useRef<HTMLSpanElement>(null);
    const coverPalette = useSpinePalette(slotRef, coverUrl, coverCrop, !spineUrl);
    const savedColor =
        book.color && /^#[\da-f]{6}$/i.test(book.color) && book.color.toUpperCase() !== '#3E4A87'
            ? book.color
            : undefined;
    const fallbackColors = coverPalette.length
        ? coverPalette
        : [savedColor || jacketColors[design]];
    const finish = spineFinish(book.id);
    const tone = finish === 'gradient' && fallbackColors.length > 1 ? 'gradient' : 'solid';
    const revealingScroll = useRef(false);
    useEffect(() => {
        if (!hovered) return;
        const onMove = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse') return;
            revealingScroll.current = false;
            const rect = slotRef.current?.getBoundingClientRect();
            if (
                !rect ||
                event.clientX < rect.left ||
                event.clientX > rect.right ||
                event.clientY < rect.top - 4 ||
                event.clientY > rect.bottom
            ) {
                setHovered(false);
            }
        };
        document.addEventListener('pointermove', onMove);
        return () => document.removeEventListener('pointermove', onMove);
    }, [hovered]);
    const slot = slotGeometry(width, height, tilt);
    // The open cover is at rotateY(0deg). The spine projects from -90deg.
    const perspective = 460;
    const openLeft = OPEN_GAP - (previous ? SHELF_GAP : 0);
    const openRight = OPEN_GAP - (next ? SHELF_GAP : 0);
    const openWidth = openLeft + coverArtworkWidth + openRight;
    const openFace = slotGeometry(coverArtworkWidth, artwork.height, 0);
    const openMargin = previous ? requiredOffset(previous, openFace) - previous.width : 0;
    const titleFit = Math.min(
        width * 0.7,
        (height - 30) / Math.max(1, Math.ceil(book.title.length / (width >= 32 ? 2 : 1))),
        24,
    );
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
        '--spine-art-width': `${artwork.width}px`,
        '--spine-art-height': `${artwork.height}px`,
        '--cover-art-width': `${coverArtworkWidth}px`,
        '--title-size': `${titleSize}rem`,
        '--fallback-start': fallbackColors[0],
        '--fallback-middle': fallbackColors[1] || fallbackColors[0],
        '--fallback-end': fallbackColors[2] || fallbackColors[1] || fallbackColors[0],
        ...(!spineUrl
            ? { '--spine-color': fallbackColors[0], '--spine-ink': paletteInk(fallbackColors) }
            : {}),
    } as CSSProperties;
    const hasSideCover = Boolean(spineUrl);
    function revealCover() {
        setCoverRequested(true);
    }
    return (
        <span
            ref={slotRef}
            className='bookSpineSlot'
            data-hovered={hovered || undefined}
            style={
                {
                    height: slot.height,
                    '--packed-margin': `${margin}px`,
                    '--book-pivot': `${slot.pivot}px`,
                    '--open-margin': `${openMargin}px`,
                    '--after-open-margin': `${afterOpenMargin}px`,
                    '--closed-width': `${slot.width}px`,
                    '--open-width': `${openWidth}px`,
                    '--open-left': `${openLeft}px`,
                    '--cover-depth-ratio': coverWidth / perspective,
                    '--spine-width': `${width}px`,
                    '--cover-width': `${coverWidth}px`,
                    '--book-left': `${slot.left}px`,
                    '--book-top': `${slot.top}px`,
                    '--book-angle': `${slot.angle}deg`,
                } as CSSProperties
            }
            onPointerEnter={(event) => {
                if (
                    event.pointerType === 'mouse' &&
                    matchMedia('(hover: hover) and (pointer: fine)').matches
                ) {
                    revealingScroll.current = false;
                    setHovered(true);
                    revealCover();
                }
            }}
            onPointerLeave={() => {
                if (!revealingScroll.current) setHovered(false);
            }}
            onTransitionEnd={(event) => {
                if (event.target !== event.currentTarget || event.propertyName !== 'width') return;
                const slotElement = event.currentTarget;
                if (!slotElement.matches('[data-hovered="true"], :has(:focus-visible)')) return;
                const shelf = slotElement.closest<HTMLElement>('.bookShelfWrapper');
                if (!shelf) return;
                const right = slotElement.getBoundingClientRect().right;
                const edge = shelf.getBoundingClientRect().right;
                if (right > edge) {
                    revealingScroll.current = true;
                    shelf.scrollBy({
                        left: right - edge + 12,
                        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
                            ? 'instant'
                            : 'smooth',
                    });
                }
            }}>
            <button
                className='bookTurnButton'
                style={customStyle}
                onFocus={(event) => {
                    if (event.currentTarget.matches(':focus-visible')) revealCover();
                }}
                onClick={() => onSelect(book)}
                aria-label={`${book.title} — ${book.author}`}>
                <span
                    className='bookSpine bookSpineFace'
                    aria-hidden='true'
                    data-design={design}
                    data-narrow={width < 32 || undefined}
                    data-tiny={width < 18 || undefined}
                    data-api-spine={hasSideCover || undefined}
                    data-fallback-tone={!hasSideCover ? tone : undefined}
                    style={
                        {
                            ...customStyle,
                            '--title-fit-size': `${Math.max(4, titleFit)}px`,
                        } as CSSProperties
                    }>
                    {hasSideCover && (
                        <CroppedImage
                            key={spineUrl}
                            className='bookSpineApiImage'
                            src={highResolutionBookImage(spineUrl)}
                            crop={spineCrop}
                            alt=''
                            loading='lazy'
                            referrerPolicy='no-referrer'
                            onLoad={(event) => {
                                const { naturalWidth, naturalHeight } = event.currentTarget;
                                if (!naturalWidth || !naturalHeight) {
                                    onImageError(spineUrl!);
                                    return;
                                }
                                onImageLoad(spineUrl!, naturalWidth, naturalHeight);
                                void isKnownSpinePlaceholder(
                                    event.currentTarget.currentSrc,
                                    naturalWidth,
                                    naturalHeight,
                                ).then((placeholder) => {
                                    if (placeholder) onImageError(spineUrl!);
                                });
                            }}
                            onError={() => onImageError(spineUrl!)}
                        />
                    )}
                    {!hasSideCover && (
                        <GeneratedSpineDetails
                            title={book.title}
                            author={book.author}
                            publisher={book.publisher}
                            design={design}
                            width={width}
                        />
                    )}
                </span>
                <span className='bookTurnScene' aria-hidden='true'>
                    <span
                        className='bookTurnCover'
                        data-image={(coverRequested && !!coverUrl) || undefined}>
                        {coverRequested && coverUrl ? (
                            <CroppedImage
                                key={coverUrl}
                                className='bookTurnCoverImage'
                                src={highResolutionBookImage(coverUrl)}
                                crop={coverCrop}
                                alt=''
                                referrerPolicy='no-referrer'
                                onLoad={({ currentTarget }) =>
                                    onImageLoad(
                                        coverUrl,
                                        currentTarget.naturalWidth,
                                        currentTarget.naturalHeight,
                                    )
                                }
                                onError={() => onImageError(coverUrl)}
                            />
                        ) : (
                            <span className='bookTurnGeneratedCover' data-fallback-tone={tone}>
                                <span>{book.title}</span>
                            </span>
                        )}
                    </span>
                </span>
            </button>
        </span>
    );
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
    const [failedImages, setFailedImages] = useState<Set<string>>(() => new Set());
    const [imageRatios, setImageRatios] = useState(() => new Map<string, number>());
    function onImageLoad(url: string, width: number, height: number) {
        if (width <= 0 || height <= 0) return;
        const ratio = width / height;
        setImageRatios((old) => (old.get(url) === ratio ? old : new Map(old).set(url, ratio)));
    }
    function onImageError(url: string) {
        setFailedImages((old) => (old.has(url) ? old : new Set([...old, url])));
    }
    const [layout, setLayout] = useState({ width: 800, height: 220, padding: 28 });
    // A fresh seed on each shelf mount keeps the arrangement stable through renders.
    const [tiltSeed] = useState(() => Math.floor(Math.random() * 4294967296));
    const tilts = useMemo(
        () =>
            shelfTilts(
                allBooks.map((b) => b.id),
                tiltSeed,
            ),
        [allBooks, tiltSeed],
    );
    useLayoutEffect(() => {
        const el = wrapper.current;
        if (!el) return;
        const measure = () => {
            const stage = el.querySelector<HTMLElement>('.shelfStage');
            const row = el.querySelector<HTMLElement>('.bookRow');
            if (!stage || !row) return;
            const padding = parseFloat(getComputedStyle(row).paddingLeft) || 0;
            const next = { width: el.clientWidth, height: stage.clientHeight, padding };
            setLayout((old) =>
                old.width === next.width &&
                old.height === next.height &&
                old.padding === next.padding
                    ? old
                    : next,
            );
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);
    const dimensions = useMemo(() => resolveDimensions(allBooks), [allBooks]);
    const available = Math.max(1, layout.width - layout.padding * 2);
    const rotatedMax = Math.max(
        210,
        ...allBooks.map((b) => {
            const d = dimensions.get(b.id)!;
            return slotGeometry(d.thicknessMm, d.coverHeightMm, tilts.get(b.id) ?? 0).height;
        }),
    );
    const scale = Math.min(
        shelfScale(dimensions.values(), Math.max(0, layout.height - 28)),
        Math.max(0, layout.height - 28) / rotatedMax,
        available /
            Math.max(
                1,
                ...allBooks.map((b) => {
                    const d = dimensions.get(b.id)!;
                    return slotGeometry(d.thicknessMm, d.coverHeightMm, tilts.get(b.id) ?? 0).width;
                }),
            ),
    );
    const display = useMemo(
        () =>
            new Map(
                allBooks.map((book) => {
                    const d = dimensions.get(book.id)!;
                    const url = bookImageCandidates(book, 'spine').find(
                        (u) => !failedImages.has(u),
                    );
                    const coverUrl = bookImageCandidates(book, 'cover').find(
                        (u) => !failedImages.has(u),
                    );
                    const size = shelfBookSize(d, scale);
                    const spineRatio = url
                        ? artworkRatio(
                              imageRatios.get(url),
                              imageCrop(book, 'spine', url),
                              d.thicknessMm / d.coverHeightMm,
                          )
                        : d.thicknessMm / d.coverHeightMm;
                    const coverRatio = coverUrl
                        ? artworkRatio(
                              imageRatios.get(coverUrl),
                              imageCrop(book, 'cover', coverUrl),
                              d.coverWidthMm / d.coverHeightMm,
                          )
                        : d.coverWidthMm / d.coverHeightMm;
                    const artworkHeight = Math.min(
                        size.height,
                        size.width / spineRatio,
                        size.coverWidth / coverRatio,
                    );
                    const artwork = {
                        width: Math.min(size.width, artworkHeight * spineRatio),
                        height: artworkHeight,
                    };
                    const coverArtworkWidth = Math.min(size.coverWidth, artworkHeight * coverRatio);
                    return [book.id, { url, coverUrl, ...size, artwork, coverArtworkWidth }];
                }),
            ),
        [allBooks, dimensions, failedImages, imageRatios, scale],
    );
    const rows = packShelf(
        books,
        (b) => {
            const d = display.get(b.id)!;
            return slotGeometry(d.width, d.height, tilts.get(b.id) ?? 0);
        },
        available,
        SHELF_GAP,
    );
    return (
        <div
            ref={wrapper}
            style={{ '--shelf-gap': `${SHELF_GAP}px` } as CSSProperties}
            className='bookShelfWrapper bookShelfCompact'
            role='region'
            aria-label='책장. 좌우로 스와이프해 책을 둘러보세요.'
            tabIndex={0}>
            {rows.map((row, index) => {
                const [packed] = packShelf(
                    row.map(({ item }) => item),
                    (book) => {
                        const d = display.get(book.id)!;
                        return slotGeometry(d.width, d.height, tilts.get(book.id) ?? 0, d.artwork);
                    },
                    Infinity,
                    SHELF_GAP,
                );
                return (
                    <div className='shelfStage' key={index}>
                        <div className='bookRow'>
                            {packed.map(({ item: book, margin, slot }, i) => {
                                const previous = packed[i - 1];
                                const previousDisplay = previous && display.get(previous.item.id)!;
                                const afterOpenMargin = previousDisplay
                                    ? requiredOffset(
                                          slotGeometry(
                                              previousDisplay.coverArtworkWidth,
                                              previousDisplay.artwork.height,
                                              0,
                                          ),
                                          slot,
                                      ) - previousDisplay.coverArtworkWidth
                                    : 0;
                                return (
                                    <BookSpine
                                        key={book.id}
                                        book={book}
                                        onSelect={onSelect}
                                        previous={packed[i - 1]?.slot}
                                        next={packed[i + 1]?.slot}
                                        afterOpenMargin={afterOpenMargin}
                                        margin={margin}
                                        tilt={tilts.get(book.id) ?? 0}
                                        width={display.get(book.id)!.width}
                                        height={display.get(book.id)!.height}
                                        coverWidth={display.get(book.id)!.coverWidth}
                                        spineUrl={display.get(book.id)!.url}
                                        coverUrl={display.get(book.id)!.coverUrl}
                                        artwork={display.get(book.id)!.artwork}
                                        coverArtworkWidth={display.get(book.id)!.coverArtworkWidth}
                                        onImageLoad={onImageLoad}
                                        onImageError={onImageError}
                                    />
                                );
                            })}
                        </div>
                        <div className='shelfLedge' aria-hidden='true' />
                    </div>
                );
            })}
        </div>
    );
}
