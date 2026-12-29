import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';
import { spineFinish, loadCoverPalette, paletteInk } from '../lib/coverPalette';
import { imageCrop } from '../lib/bookImages';
import '../pages/library/css/shelf.css';

export const ink = [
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
export const jacketColors = [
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

export function useSpinePalette(slot: RefObject<HTMLSpanElement>, url: string | undefined, crop: ReturnType<typeof imageCrop>, enabled: boolean) {
    const key = JSON.stringify([url, crop ?? null]);
    const [result, setResult] = useState<{ key: string; colors: string[] }>();
    useEffect(() => {
        if (!enabled || !url || !slot.current) return;
        let live = true;
        const load = () => {
            void loadCoverPalette(url, crop).then(colors => {
                if (live) setResult({ key, colors });
            });
        };
        if (typeof IntersectionObserver === 'undefined') { load(); return () => { live = false; }; }
        const observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); load(); }
        }, { rootMargin: '100px' });
        observer.observe(slot.current);
        return () => { live = false; observer.disconnect(); };
    }, [slot, url, key, enabled]); // crop is represented by the stable serialized key
    return result?.key === key ? result.colors : [];
}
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

export function GeneratedSpineDetails({ title, author, publisher, design, width }: {
    title: string; author: string; publisher: string; design: number; width: number;
}) {
    const titleParts = width < 32 ? [title] : titleColumns(title);
    return <>
        <span className='spineTitle' data-columns={titleParts.length}>
            {titleParts.map((part, i) => <span key={i}>{part.split(/\s+/).map((word, j) =>
                <span key={j}>{j > 0 && <i className='spineWordSpace' aria-hidden='true' />}{word}</span>
            )}</span>)}
        </span>
        <JacketPrint design={design} />
    </>;
}

export function GeneratedSpinePreview({ title, author, publisher, id, design, color, coverUrl, crop, ratio }: {
    title: string; author: string; publisher: string; id: number; design: number; color?: string;
    coverUrl?: string; crop?: ReturnType<typeof imageCrop>; ratio?: number;
}) {
    const ref = useRef<HTMLSpanElement>(null);
    const palette = useSpinePalette(ref, coverUrl, crop, true);
    const colors = palette.length ? palette : [color && /^#[\da-f]{6}$/i.test(color) && color.toUpperCase() !== '#3E4A87' ? color : jacketColors[design % 12]];
    const width = Math.max(8, Math.min(70, 120 * (ratio || .12)));
    const tone = spineFinish(id) === 'gradient' && colors.length > 1 ? 'gradient' : 'solid';
    return <span ref={ref} className='bookSpine generatedSpinePreview' aria-hidden='true'
        data-design={design % 12} data-narrow={width < 32 || undefined} data-tiny={width < 18 || undefined}
        data-fallback-tone={tone} style={{
            '--book-width': `${width}px`, '--book-height': '120px', '--title-size': '1.4rem',
            '--title-fit-size': `${Math.max(4, Math.min(width * .7, 100 / Math.max(1, title.length)))}px`,
            '--spine-color': colors[0], '--spine-ink': paletteInk(colors),
            '--fallback-start': colors[0], '--fallback-middle': colors[1] || colors[0],
            '--fallback-end': colors[2] || colors[1] || colors[0],
        } as CSSProperties}>
        <GeneratedSpineDetails title={title} author={author} publisher={publisher} design={design % 12} width={width} />
    </span>;
}
