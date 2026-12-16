import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { CroppedImage } from '../components/CroppedImage';
import type { ImageCrop } from '../types';
import { fitCrop, resizeFitted } from '../lib/imageCrop';
import type { CSSProperties } from 'react';

const full: ImageCrop = { x: 0, y: 0, width: 1, height: 1 };
type Corner = 'move' | 'nw' | 'ne' | 'sw' | 'se';
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function ImageCropEditor({ url, crop, onCancel, onApply, bookRatio, estimated }: {
    url: string; crop?: ImageCrop; onCancel: () => void; onApply: (crop?: ImageCrop) => void;
    bookRatio?: number; estimated?: boolean;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const stage = useRef<HTMLDivElement>(null);
    const drag = useRef<{ x: number; y: number; crop: ImageCrop; corner: Corner }>();
    const [selection, setSelection] = useState<ImageCrop>(crop ?? full);
    const [notice, setNotice] = useState('');
    const [mode, setMode] = useState<'free' | 'fit'>('free');
    const [natural, setNatural] = useState<{ width: number; height: number }>();
    const normalizedRatio = bookRatio && natural ? bookRatio * natural.height / natural.width : undefined;
    function chooseMode(next: 'free' | 'fit') {
        if (next === 'fit' && normalizedRatio) setSelection(fitCrop(selection, normalizedRatio));
        setMode(next);
    }
    useEffect(() => { const el = dialog.current; el?.showModal(); return () => el?.close(); }, []);
    function start(e: PointerEvent<HTMLElement>, corner: Corner) {
        e.preventDefault(); e.stopPropagation();
        drag.current = { x: e.clientX, y: e.clientY, crop: selection, corner };
        stage.current?.setPointerCapture(e.pointerId);
    }
    function move(e: PointerEvent<HTMLDivElement>) {
        const d = drag.current, rect = stage.current?.getBoundingClientRect();
        if (!d || !rect?.width || !rect.height) return;
        const dx = (e.clientX - d.x) / rect.width, dy = (e.clientY - d.y) / rect.height;
        const c = d.crop, min = 0.01;
        if (d.corner === 'move') {
            setSelection({ ...c, x: clamp(c.x + dx, 0, 1 - c.width), y: clamp(c.y + dy, 0, 1 - c.height) });
            return;
        }
        if (mode === 'fit' && normalizedRatio) {
            setSelection(resizeFitted(c, d.corner, dx, dy, normalizedRatio));
            return;
        }
        const left = d.corner.includes('w') ? clamp(c.x + dx, 0, c.x + c.width - min) : c.x;
        const top = d.corner.includes('n') ? clamp(c.y + dy, 0, c.y + c.height - min) : c.y;
        const right = d.corner.includes('e') ? clamp(c.x + c.width + dx, left + min, 1) : c.x + c.width;
        const bottom = d.corner.includes('s') ? clamp(c.y + c.height + dy, top + min, 1) : c.y + c.height;
        setSelection({ x: left, y: top, width: right - left, height: bottom - top });
    }
    async function trim() {
        setNotice('');
        try {
            const img = new Image(); img.crossOrigin = 'anonymous'; img.referrerPolicy = 'no-referrer';
            await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = reject; img.src = url; });
            const scale = Math.min(1, 600 / Math.max(img.naturalWidth, img.naturalHeight));
            const canvas = document.createElement('canvas');
            const w = canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
            const h = canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
            const ctx = canvas.getContext('2d'); if (!ctx) throw Error();
            ctx.drawImage(img, 0, 0, w, h);
            const pixels = ctx.getImageData(0, 0, w, h).data;
            const corners = [0, (w - 1) * 4, (h - 1) * w * 4, (w * h - 1) * 4];
            const base = Array.from(pixels.slice(0, 4));
            const similar = (i: number) => base[3] < 16 ? pixels[i + 3] < 16 :
                pixels[i + 3] > 240 && [0, 1, 2].every(k => Math.abs(pixels[i + k] - base[k]) < 12);
            if (!corners.every(similar)) { setNotice('배경이 균일하지 않아 수동으로 조정해 주세요.'); return; }
            const row = (y: number) => Array.from({ length: w }, (_, x) => (y * w + x) * 4).every(similar);
            const col = (x: number) => Array.from({ length: h }, (_, y) => (y * w + x) * 4).every(similar);
            let l = 0, r = w, t = 0, b = h;
            while (l < w * .2 && col(l)) l++;
            while (r > w * .8 && col(r - 1)) r--;
            while (t < h * .2 && row(t)) t++;
            while (b > h * .8 && row(b - 1)) b--;
            if (l === 0 && r === w && t === 0 && b === h) { setNotice('제거할 균일한 여백을 찾지 못했어요.'); return; }
            setMode('free');
            setSelection({ x: l / w, y: t / h, width: (r - l) / w, height: (b - t) / h });
            setNotice('감지 결과를 확인하고 필요하면 조정해 주세요.');
        } catch { setNotice('픽셀에 접근할 수 없어요. 수동으로 크롭해 주세요.'); }
    }
    return <dialog ref={dialog} className='imageCropDialog' onCancel={e => { e.preventDefault(); onCancel(); }}>
        <h2>Crop Image</h2>
        <div className='imageUrlActions' role='group' aria-label='Crop mode'>
            <button type='button' className='modalButton' aria-pressed={mode === 'free'} onClick={() => chooseMode('free')}>Free Crop</button>
            <button type='button' className='modalButton' aria-pressed={mode === 'fit'} disabled={!normalizedRatio}
                onClick={() => chooseMode('fit')}>Fit to Book</button>
        </div>
        {estimated && <p>규격이 없거나 출처가 불명확하여 권장 비율은 추정값을 사용합니다.</p>}
        <div className='cropStageWrap'><div className='cropStage' ref={stage} onPointerMove={move}
            onPointerUp={() => { drag.current = undefined; }} onPointerCancel={() => { drag.current = undefined; }}>
            <img src={url} alt='Original' referrerPolicy='no-referrer' onLoad={e => setNatural({
                width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight,
            })} />
            <div className='cropSelection' style={{ left: `${selection.x * 100}%`, top: `${selection.y * 100}%`,
                width: `${selection.width * 100}%`, height: `${selection.height * 100}%` }}
                onPointerDown={e => start(e, 'move')}>
                {(['nw', 'ne', 'sw', 'se'] as const).map(c => <span key={c} className={`cropHandle ${c}`}
                    onPointerDown={e => start(e, c)} />)}
            </div>
        </div></div>
        <div className='cropResult'><strong>Preview</strong><div>{mode === 'fit' && bookRatio ?
            <span className='physicalCoverFrame previewPhysicalFrame' style={{ '--physical-ratio': bookRatio, aspectRatio: bookRatio } as CSSProperties}>
                <CroppedImage key={url} src={url} crop={selection} alt='Book fit preview' />
            </span> : <CroppedImage key={url} src={url} crop={selection} alt='Crop preview' />}</div></div>
        {notice && <p role='status'>{notice}</p>}
        <div className='imageUrlActions'>
            <button type='button' className='modalButton' onClick={() => void trim()}>Auto Trim</button>
            <button type='button' className='modalButton' onClick={() => setSelection(mode === 'fit' && normalizedRatio ? fitCrop(full, normalizedRatio) : full)}>Reset</button>
            <button type='button' className='modalButton' onClick={onCancel}>Cancel</button>
            <button type='button' className='modalButton' onClick={() => onApply(
                selection.x === 0 && selection.y === 0 && selection.width === 1 && selection.height === 1 ? undefined : selection
            )}>Apply</button>
        </div>
    </dialog>;
}
