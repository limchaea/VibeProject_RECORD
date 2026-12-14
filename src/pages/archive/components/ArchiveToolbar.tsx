import Icon from '../../../components/Icon';
import { kindLabels } from '../../../types';

export default function ArchiveToolbar({
    kind,
    onKindChange,
    view,
    onViewChange,
    onCalendarOpen,
}: {
    kind: string;
    onKindChange: (kind: string) => void;
    view: 'log' | 'calendar';
    onViewChange: (view: 'log' | 'calendar') => void;
    onCalendarOpen: () => void;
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
            <div className='readingSegment' role='group' aria-label='기록 보기 방식'>
                <button type='button' onClick={() => onViewChange('log')} aria-pressed={view === 'log'}>
                    <Icon name='list' size={15} /> 목록
                </button>
                <button
                    type='button'
                    onClick={() => {
                        onCalendarOpen();
                        onViewChange('calendar');
                    }}
                    aria-pressed={view === 'calendar'}>
                    <Icon name='grid' size={14} /> 달력
                </button>
            </div>
        </div>
    );
}
