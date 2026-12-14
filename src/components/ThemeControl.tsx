import './themeControl.css';
interface Props {
    dark: boolean;
    disabled: boolean;
    onToggle: () => void;
}
export default function ThemeControl({ dark, disabled, onToggle }: Props) {
    return (
        <button
            className='themeToggle'
            type='button'
            role='switch'
            aria-label='다크 모드'
            aria-checked={dark}
            disabled={disabled}
            onClick={onToggle}
            title={dark ? '라이트 모드로 전환' : '다크 모드로 전환'}>
            <svg className='toggleLandscape' viewBox='0 0 70 32' aria-hidden='true'>
                <g className='dayClouds' fill='#e3ebff'>
                    <path
                        opacity='.52'
                        d='M42 28a6 6 0 0 1 0-12 7 7 0 0 1 14-2 7 7 0 0 1 10 9v7z'
                    />
                    <path d='M39 32a6 6 0 0 1 7-8 8 8 0 0 1 11-8 11 11 0 0 1 15 12v5z' />
                </g>
                <g className='nightStars'>
                    <path
                        fill='#8762db'
                        opacity='.8'
                        d='M4 32v-7a5 5 0 0 1 8-5 6 6 0 0 1 9-6 7 7 0 0 1 13 4v14z'
                    />
                    <path fill='#5036be' d='M0 32v-8a8 8 0 0 1 14-3 6 6 0 0 1 8 4 7 7 0 0 1 9 7z' />
                    <path
                        fill='#f8eeff'
                        d='m11 6 .6 1.6 1.6.55-1.6.65L11 10.4l-.5-1.6-1.7-.65 1.7-.55zm15 6 .8 2.4 2.4.8-2.4.7-.8 2.4-.8-2.4-2.4-.7 2.4-.8zm-10 14 .4 1.1 1.2.5-1.2.4-.4 1.1-.4-1.1-1.1-.4 1.1-.5z'
                    />
                    <circle cx='34' cy='6' r='.8' fill='white' />
                    <circle cx='6' cy='21' r='.65' fill='white' />
                </g>
            </svg>
            <span className='toggleThumb' aria-hidden='true' />
        </button>
    );
}
