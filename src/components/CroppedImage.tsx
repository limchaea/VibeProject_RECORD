import { useState } from 'react';
import type { CSSProperties, ImgHTMLAttributes } from 'react';
import type { ImageCrop } from '../types';

type Props = ImgHTMLAttributes<HTMLImageElement> & { src: string; crop?: ImageCrop };

// The original remains the image source. The viewport clips it without reading pixels.
export function CroppedImage({ crop, src, className, style, onLoad, ...props }: Props) {
    const [size, setSize] = useState<{ width: number; height: number }>();
    if (!crop) return <img decoding='async' {...props} src={src} className={className} style={style} onLoad={onLoad} />;
    const width = size ? size.width * crop.width : 1;
    const height = size ? size.height * crop.height : 1;
    return <span className={`croppedImage ${className ?? ''}`} style={{ ...style, '--crop-width': `${width}px`, '--crop-ratio': width / height, aspectRatio: `${width} / ${height}` } as CSSProperties}>
        <img decoding='async' {...props} src={src} onLoad={event => {
            setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight });
            onLoad?.(event);
        }} style={{ width: `${100 / crop.width}%`, height: `${100 / crop.height}%`,
            left: `${-100 * crop.x / crop.width}%`, top: `${-100 * crop.y / crop.height}%` }} />
    </span>;
}
