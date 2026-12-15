import { kindLabels } from '../../../types';

export default function ArchiveToolbar({
    kind,
    onKindChange,
}: {
    kind: string;
    onKindChange: (kind: string) => void;
}) {
    return (
        <div className='archiveControlRow'>
            <div className='archiveTabs' role='group' aria-label='기록 종류'>
                {Object.entries({ all: '전체 기록', ...kindLabels }).map(([key, label]) => (
                    <button
                        type='button'
                        key={key}
                        onClick={() => onKindChange(key)}
                        aria-pressed={kind === key}>
                        {label}
                    </button>
                ))}
            </div>
        </div>
    );
}
