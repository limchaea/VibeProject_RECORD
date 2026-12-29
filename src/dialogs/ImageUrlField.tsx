import { useState } from 'react';
import { bookImageCandidates, isKnownSpinePlaceholder, validImageUrl } from '../lib/bookImages';
import { CroppedImage } from '../components/CroppedImage';
import { ImageCropEditor } from './ImageCropEditor';
import type { ImageCrop, ImageCrops } from '../types';
import type { CSSProperties, ReactNode } from 'react';

export function ImageUrlField({
    label,
    value,
    original,
    onChange,
    spine = false,
    crops,
    onCropChange,
    physicalRatio,
    cropRatio,
    estimated,
    generatedSpine,
}: {
    label: string;
    value: string;
    original: string;
    onChange: (url: string) => void;
    spine?: boolean;
    crops: ImageCrops;
    onCropChange: (url: string, crop?: ImageCrop) => void;
    physicalRatio?: number;
    cropRatio?: number;
    estimated?: boolean;
    generatedSpine?: ReactNode;
}) {
    const [editing, setEditing] = useState(false);
    const [preview, setPreview] = useState(value);
    const [error, setError] = useState('');
    const [cropping, setCropping] = useState(false);
    const [unusable, setUnusable] = useState<Set<string>>(() => new Set());
    const reject = (url: string) =>
        setUnusable((old) => (old.has(url) ? old : new Set([...old, url])));
    const image = spine
        ? [preview, ...bookImageCandidates({ sideCoverUrl: original }, 'spine')].find(
              (url) => validImageUrl(url) && !unusable.has(url),
          ) || ''
        : preview || original;
    return (
        <div className='imageUrlField'>
            <strong>{label}</strong>
            <div className='imageUrlPreview'>
                {validImageUrl(image) ? (
                    <span
                        className={
                            physicalRatio
                                ? 'physicalCoverFrame previewPhysicalFrame'
                                : 'previewImageFrame'
                        }
                        style={
                            physicalRatio
                                ? ({
                                      '--physical-ratio': physicalRatio,
                                      aspectRatio: physicalRatio,
                                  } as CSSProperties)
                                : undefined
                        }>
                        <CroppedImage
                            key={image}
                            src={image}
                            crop={crops[image]}
                            alt={`${label} preview`}
                            referrerPolicy='no-referrer'
                            onError={() => {
                                if (spine) reject(image);
                                if (!spine || image === preview)
                                    setError('이미지를 불러오지 못했어요.');
                            }}
                            onLoad={(e) => {
                                const crop = crops[image];
                                const { naturalWidth, naturalHeight, currentSrc } = e.currentTarget;
                                if (spine && image !== preview) {
                                    void isKnownSpinePlaceholder(
                                        currentSrc,
                                        naturalWidth,
                                        naturalHeight,
                                    ).then((found) => {
                                        if (found) reject(image);
                                    });
                                }
                                if (
                                    spine &&
                                    image === preview &&
                                    !crop &&
                                    naturalWidth / naturalHeight > 0.5
                                )
                                    setError('책등 이미지의 비율을 확인해 주세요.');
                            }}
                        />
                    </span>
                ) : spine && generatedSpine ? (
                    generatedSpine
                ) : (
                    <span>이미지 없음</span>
                )}
            </div>
            <div className='imageUrlActions'>
                <button type='button' className='modalButton' onClick={() => setEditing(true)}>
                    {image || spine ? 'Change' : 'Add'}
                </button>
                {validImageUrl(image) && (
                    <button type='button' className='modalButton' onClick={() => setCropping(true)}>
                        Crop Image
                    </button>
                )}
                {value && (
                    <button
                        type='button'
                        className='modalButton'
                        onClick={() => {
                            onChange('');
                            setPreview('');
                            setError('');
                            setEditing(false);
                        }}>
                        {original ? 'Restore Original' : 'Remove Image'}
                    </button>
                )}
                {value && original && (
                    <button
                        type='button'
                        className='modalButton'
                        onClick={() => {
                            onChange('');
                            setPreview('');
                            setError('');
                            setEditing(false);
                        }}>
                        Remove Image
                    </button>
                )}
            </div>
            {editing && (
                <label>
                    Image URL
                    <input
                        type='url'
                        value={value}
                        placeholder='https://'
                        onChange={(e) => {
                            onChange(e.target.value);
                            setError('');
                        }}
                        onBlur={() => {
                            const url = value.trim();
                            if (url && !validImageUrl(url)) {
                                setError('HTTP 또는 HTTPS URL을 입력해 주세요.');
                                return;
                            }
                            onChange(url);
                            setPreview(url);
                            setError('');
                            setUnusable((old) => {
                                const next = new Set(old);
                                next.delete(url);
                                return next;
                            });
                        }}
                    />
                </label>
            )}
            {error && (
                <small className='modalFieldError' role='alert'>
                    {error}
                </small>
            )}
            {cropping && (
                <ImageCropEditor
                    url={image}
                    crop={crops[image]}
                    bookRatio={cropRatio}
                    estimated={estimated}
                    onCancel={() => setCropping(false)}
                    onApply={(crop) => {
                        onCropChange(image, crop);
                        setCropping(false);
                    }}
                />
            )}
        </div>
    );
}
