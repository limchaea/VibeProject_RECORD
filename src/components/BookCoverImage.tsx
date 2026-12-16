import { useState } from 'react';
import type { ImgHTMLAttributes, ReactNode } from 'react';
import type { CSSProperties } from 'react';
import { bookImageCandidates, highResolutionBookImage, imageCrop } from '../lib/bookImages';
import { CroppedImage } from './CroppedImage';

type ImageBook = Parameters<typeof bookImageCandidates>[0];
type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { book: ImageBook; fallback?: ReactNode };

function CoverCandidates({ urls, book, fallback, ...props }: Props & { urls: string[] }) {
    const [index, setIndex] = useState(0);
    return index < urls.length ? <CroppedImage key={urls[index]} {...props} src={highResolutionBookImage(urls[index])}
        crop={imageCrop(book, 'cover', urls[index])}
        onError={() => setIndex(i => i + 1)} /> : <>{fallback}</>;
}

export function BookCoverImage({ book, physicalRatio, ...props }: Props & { physicalRatio?: number }) {
    const urls = bookImageCandidates(book, 'cover');
    const image = <CoverCandidates key={urls.join('\n')} urls={urls} book={book} {...props} />;
    return physicalRatio && urls.length ? <span className='physicalCoverFrame'
        style={{ '--physical-ratio': physicalRatio, aspectRatio: physicalRatio } as CSSProperties}>{image}</span> : image;
}
