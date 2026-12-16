import { useState } from 'react';
import { validImageUrl } from '../lib/bookImages';
import { CroppedImage } from '../components/CroppedImage';
import { ImageCropEditor } from './ImageCropEditor';
import type { ImageCrop, ImageCrops } from '../types';
import type { CSSProperties } from 'react';

export function ImageUrlField({ label, value, original, onChange, spine = false, crops, onCropChange, physicalRatio, cropRatio, estimated }: {
    label: string; value: string; original: string; onChange: (url: string) => void; spine?: boolean;
    crops: ImageCrops; onCropChange: (url: string, crop?: ImageCrop) => void;
    physicalRatio?: number;
    cropRatio?: number; estimated?: boolean;
}) {
    const [editing, setEditing] = useState(false);
    const [preview, setPreview] = useState(value);
    const [error, setError] = useState('');
    const [cropping, setCropping] = useState(false);
    const image = preview || original;
    return <div className='imageUrlField'>
        <strong>{label}</strong>
        <div className='imageUrlPreview'>
            {validImageUrl(image) ? <span className={physicalRatio ? 'physicalCoverFrame previewPhysicalFrame' : 'previewImageFrame'}
                style={physicalRatio ? { '--physical-ratio': physicalRatio, aspectRatio: physicalRatio } as CSSProperties : undefined}>
                <CroppedImage key={image} src={image} crop={crops[image]} alt={`${label} preview`}
                referrerPolicy='no-referrer' onError={() => setError('이미지를 불러오지 못했어요.')}
                onLoad={e => {
                    const crop = crops[image];
                    if (spine && !crop && e.currentTarget.naturalWidth / e.currentTarget.naturalHeight > 0.5)
                        setError('책등 이미지의 비율을 확인해 주세요.');
                }} /></span> : <span>이미지 없음</span>}
        </div>
        <div className='imageUrlActions'>
            <button type='button' className='modalButton' onClick={() => setEditing(true)}>{image ? 'Change Image' : 'Add Image'}</button>
            {validImageUrl(image) && <button type='button' className='modalButton' onClick={() => setCropping(true)}>Crop Image</button>}
            {value && <button type='button' className='modalButton' onClick={() => {
                onChange(''); setPreview(''); setError(''); setEditing(false);
            }}>{original ? 'Restore Original' : 'Remove Image'}</button>}
            {value && original && <button type='button' className='modalButton' onClick={() => {
                onChange(''); setPreview(''); setError(''); setEditing(false);
            }}>Remove Image</button>}
        </div>
        {editing && <label>Image URL
            <input type='url' value={value} placeholder='https://'
                onChange={e => { onChange(e.target.value); setError(''); }}
                onBlur={() => {
                    const url = value.trim();
                    if (url && !validImageUrl(url)) { setError('HTTP 또는 HTTPS URL을 입력해 주세요.'); return; }
                    onChange(url); setPreview(url); setError('');
                }} />
        </label>}
        {error && <small className='modalFieldError' role='alert'>{error}</small>}
        {cropping && <ImageCropEditor url={image} crop={crops[image]} bookRatio={cropRatio} estimated={estimated} onCancel={() => setCropping(false)}
            onApply={crop => { onCropChange(image, crop); setCropping(false); }} />}
    </div>;
}
