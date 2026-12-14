import './css/archive.css';
import { useMemo, useState } from 'react';
import RecordCard from '../records/components/RecordCard';
import ReadingCalendar, { groupReadingDays } from '../calendar/components/ReadingCalendar';
import { kindLabels, type Workspace, type Dialog } from '../../types';
import ArchiveToolbar from './components/ArchiveToolbar';
export default function Archive({
    data,
    onDialog,
}: {
    data: Workspace;
    onDialog: (dialog: Dialog) => void;
}) {
    const [kind, setKind] = useState('all');
    const [view, setView] = useState<'log' | 'calendar'>('log');
    const [calendarOpened, setCalendarOpened] = useState(false);
    const entries = useMemo(
        () => (kind === 'all' ? data.entries : data.entries.filter((entry) => kind === entry.kind)),
        [data.entries, kind],
    );
    const groups = useMemo(() => groupReadingDays(entries), [entries]);
    const books = useMemo(() => new Map(data.books.map((book) => [book.id, book])), [data.books]);
    return (
        <>
            <header className='pageIntro'>
                <div className='sectionKicker'>
                    <span />
                    READING JOURNAL
                </div>
                <div className='introLine'>
                    <h1>
                        Archive<span>.</span>
                    </h1>
                    <button
                        className='primaryAction'
                        onClick={() =>
                            onDialog(data.books.length ? { type: 'entry' } : { type: 'bookForm' })
                        }>
                        <Icon name='plus' size={16} />
                        기록 추가
                    </button>
                </div>
                <p>책과 함께한 순간을 시간의 흐름에 따라 다시 읽어요.</p>
            </header>
            <ArchiveToolbar
                kind={kind}
                onKindChange={setKind}
                view={view}
                onViewChange={setView}
                onCalendarOpen={() => setCalendarOpened(true)}
            />
            {view === 'log' ? (
                <section aria-label='날짜별 독서 기록'>
                    {[...groups].map(([day, daily]) => (
                        <div className='dateGroup' key={day}>
                            <h2>
                                <span />
                                <time dateTime={day}>{day.replace(/-/g, '. ')}</time>
                            </h2>
                            <div className='archiveGrid'>
                                {daily.map((e) => (
                                    <RecordCard
                                        key={e.id}
                                        entry={e}
                                        book={books.get(e.bookId)}
                                        onSelect={() =>
                                            onDialog({ type: 'entry', id: e.id, bookId: e.bookId })
                                        }
                                    />
                                ))}
                            </div>
                        </div>
                    ))}
                    {!entries.length && (
                        <div className='emptyPanel'>
                            <Icon name='note' size={25} />
                            <h3>
                                {kind === 'all'
                                    ? '아직 남겨진 기록이 없어요.'
                                    : '선택한 종류의 기록이 없어요.'}
                            </h3>
                            <p>
                                {kind === 'all'
                                    ? '상단의 기록 추가로 독서의 순간을 남겨보세요.'
                                    : '다른 종류를 선택하면 해당 기록을 볼 수 있어요.'}
                            </p>
                        </div>
                    )}
                </section>
            ) : null}
            {calendarOpened && (
                <div hidden={view !== 'calendar'}>
                    <ReadingCalendar entries={entries} books={data.books} onDialog={onDialog} />
                </div>
            )}
        </>
    );
}


