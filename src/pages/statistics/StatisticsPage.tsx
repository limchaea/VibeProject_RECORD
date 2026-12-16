import './css/statistics.css';
import { useId, useMemo, useState } from 'react';
import Icon from '../../components/Icon';
import {
    groupReadingDays,
    ReadingEntryRows,
    ReadingMonthTable,
    readingDateLabel,
    shiftReadingMonth,
    todayInSeoul,
} from '../calendar/components/ReadingCalendar';
import type { Dialog, Workspace } from '../../types';
import ReadingMetrics from './components/ReadingMetrics';
import BookShelf from '../library/components/BookShelf';
type Scale = 'month' | 'year';

function heatmapDays(month: string) {
    const [year, monthNumber] = month.split('-').map(Number);
    const dayCount = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    return Array.from(
        { length: dayCount },
        (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`,
    );
}
export default function Statistics({
    data,
    onDialog,
}: {
    data: Workspace;
    onDialog: (dialog: Dialog) => void;
}) {
    const heatmapId = useId();
    const timelineId = useId();
    const currentMonth = todayInSeoul().slice(0, 7);
    const [scale, setScale] = useState<Scale>('month');
    const [month, setMonth] = useState(() => {
        if (data.entries.some((entry) => entry.date.startsWith(`${currentMonth}-`)))
            return currentMonth;
        return groupReadingDays(data.entries).keys().next().value?.slice(0, 7) ?? currentMonth;
    });
    const year = month.slice(0, 4);
    const period = scale === 'year' ? year : month;
    const size = scale === 'year' ? 12 : 1;
    const prev = shiftReadingMonth(month, -size);
    const next = shiftReadingMonth(month, size);
    const periodLabel = scale === 'year' ? '해' : '달';
    const entries = useMemo(
        () => data.entries.filter((entry) => entry.date.startsWith(`${period}-`)),
        [data.entries, period],
    );
    const days = useMemo(() => groupReadingDays(entries), [entries]);
    const bookMap = useMemo(() => new Map(data.books.map((book) => [book.id, book])), [data.books]);
    const readBookDates = useMemo(() => {
        const dates = new Map<number, string>();
        if (scale === 'year') {
            data.books.forEach((book) => {
                const isFinished = book.status === 'finished' || book.finished;
                if (isFinished && Number(book.year) === Number(year)) {
                    dates.set(book.id, `${year}-${book.endDate?.slice(5) || '01-01'}`);
                }
            });
            return dates;
        }
        const addBookDate = (bookId: number, date: string) => {
            if (!date.startsWith(period)) return;
            const previous = dates.get(bookId);
            if (!previous || date < previous) dates.set(bookId, date);
        };
        entries
            .filter((entry) => entry.kind === 'session')
            .forEach((entry) => addBookDate(entry.bookId, entry.date));
        data.readingTracker.forEach((entry) => addBookDate(entry.bookId, entry.date));
        data.books.forEach((book) => {
            if (book.status === 'finished' && book.endDate) addBookDate(book.id, book.endDate);
        });
        return dates;
    }, [scale, year, entries, data.readingTracker, data.books, period]);
    const readBooks = useMemo(
        () =>
            data.books
                .filter((book) => readBookDates.has(book.id))
                .sort(
                    (a, b) =>
                        (readBookDates.get(a.id) ?? '').localeCompare(readBookDates.get(b.id) ?? '') ||
                        a.title.localeCompare(b.title, 'ko-KR'),
                ),
        [data.books, readBookDates],
    );
    const sessionCounts = new Map<string, number>();
    let sessions = 0;
    let quotes = 0;
    let thoughts = 0;
    for (const entry of entries) {
        if (entry.kind === 'session') {
            sessions += 1;
            sessionCounts.set(entry.date, (sessionCounts.get(entry.date) ?? 0) + 1);
        } else if (entry.kind === 'quote') quotes += 1;
        else if (entry.kind === 'thought') thoughts += 1;
    }
    const readingDays = sessionCounts.size;
    const metrics = [
        { label: '독서 세션', value: sessions, unit: '회', note: '저장한 세션 기록' },
        { label: '독서한 날', value: readingDays, unit: '일', note: '세션이 있는 날짜, 중복 제외' },
        { label: '저장한 문장', value: quotes, unit: '건', note: '문장 유형 기록' },
        { label: '저장한 생각', value: thoughts, unit: '건', note: '생각 유형 기록' },
    ];
    const months =
        scale === 'month'
            ? [month]
            : Array.from(
                  { length: 12 },
                  (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`,
              );
    const label = readingDateLabel(period);
    return (
        <div className='readingStats'>
            <header className='pageIntro'>
                <div className='sectionKicker'>
                    <span />
                    06 / READING REVIEW
                </div>
                <div className='introLine'>
                    <h1>
                        Statistics<span>.</span>
                    </h1>
                </div>
                <p>독서 세션과 남겨둔 문장, 생각을 월별·연별로 돌아봐요.</p>
            </header>
            <div className='readingStatsToolbar'>
                <div className='readingSegment' role='group' aria-label='결산 기간 단위'>
                    <button
                        type='button'
                        aria-pressed={scale === 'month'}
                        onClick={() => setScale('month')}>
                        월별
                    </button>
                    <button
                        type='button'
                        aria-pressed={scale === 'year'}
                        onClick={() => setScale('year')}>
                        연별
                    </button>
                </div>
                <div className='readingStatsPeriod'>
                    <div className='readingPeriodActions'>
                        <button
                            className='readingNavButton'
                            data-direction='previous'
                            type='button'
                            disabled={!prev}
                            aria-label={`이전 ${periodLabel}`}
                            onClick={() => prev && setMonth(prev)}>
                            <Icon name='chevron' size={17} />
                        </button>
                        <strong aria-live='polite' aria-atomic='true'>
                            {label}
                        </strong>
                        <button
                            className='readingNavButton'
                            type='button'
                            disabled={!next}
                            aria-label={`다음 ${periodLabel}`}
                            onClick={() => next && setMonth(next)}>
                            <Icon name='chevron' size={17} />
                        </button>
                    </div>
                    <button
                        className='readingJumpButton'
                        type='button'
                        onClick={() => setMonth(currentMonth)}>
                        {scale === 'year' ? '올해' : '이번 달'}
                    </button>
                </div>
            </div>
            <section
                className='readingEditorial readingEditorialWithBooks'
                aria-label={`${label} 독서 결산`}>
                <div className='readingEditorialBookcase'>
                    <div className='readingEditorialBookcaseHead'>
                        <span>01 / FIELD NOTES</span>
                        <span>{readBooks.length}권</span>
                    </div>
                    <BookShelf
                        books={readBooks}
                        onSelect={(book) => onDialog({ type: 'book', id: book.id })}
                    />
                </div>
                <span className='readingEditorialIndex' aria-hidden='true'>
                    VOL. {period.replace('-', '.')}
                </span>
            </section>
            <ReadingMetrics metrics={metrics} label={label} />
            <section className='readingHeatmap' aria-labelledby={heatmapId}>
                <header className='readingSectionHead'>
                    <div>
                        <span className='readingOverline'>02 / READING RHYTHM</span>
                        <h2 id={heatmapId}>독서 세션 히트맵</h2>
                    </div>
                    <p>한국 시간 기준 · 문장과 생각은 제외해요.</p>
                </header>
                <ul className='readingHeatLegend' aria-label='하루 세션 횟수 범례' role='list'>
                    {[0, 1, 2, 3, 4].map((value) => (
                        <li key={value}>
                            <i
                                className='readingHeatSwatch'
                                data-intensity={value}
                                aria-hidden='true'
                            />
                            {value === 4 ? '4회 이상' : `${value}회`}
                        </li>
                    ))}
                </ul>
                <div className={`readingHeatMonths${scale === 'year' ? ' readingHeatYear' : ''}`}>
                    {months.map((value) => (
                        <div className='readingHeatMonth' key={value}>
                            {scale === 'year' && <h3>{Number(value.slice(-2))}월</h3>}
                            {scale === 'month' ? (
                                <ReadingMonthTable
                                    month={value}
                                    caption={`${readingDateLabel(value)} 일별 독서 세션 수`}
                                    renderDay={(day) => {
                                        const count = sessionCounts.get(day) ?? 0;
                                        return (
                                            <div
                                                className='readingHeatDay'
                                                data-intensity={Math.min(count, 4)}
                                                title={`${readingDateLabel(day)} · 독서 세션 ${count}회`}>
                                                <span>{Number(day.slice(-2))}</span>
                                                {count > 0 && <small>{count}회</small>}
                                            </div>
                                        );
                                    }}
                                />
                            ) : (
                                <div
                                    className='readingHeatCellGrid'
                                    role='group'
                                    aria-label={`${readingDateLabel(value)} 일별 독서 세션 수`}>
                                    {Array.from(
                                        { length: Math.ceil(heatmapDays(value).length / 5) },
                                        (_, rowIndex) => (
                                            <div
                                                className='readingHeatWeek'
                                                key={rowIndex}>
                                                {heatmapDays(value)
                                                    .slice(rowIndex * 5, rowIndex * 5 + 5)
                                                    .map((day) => {
                                                        const count = sessionCounts.get(day) ?? 0;
                                                        return (
                                                            <span
                                                                className='readingHeatCell'
                                                                key={day}
                                                                data-intensity={Math.min(count, 4)}
                                                                title={`${readingDateLabel(day)} · 독서 세션 ${count}회`}
                                                                aria-label={`${readingDateLabel(day)} 독서 세션 ${count}회`}
                                                            />
                                                        );
                                                    })}
                                            </div>
                                        ),
                                    )}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
                {!sessions && (
                    <p className='readingHeatEmpty'>이 기간에 저장한 독서 세션이 없어요.</p>
                )}
            </section>
            <section className='readingTimeline' aria-labelledby={timelineId}>
                <header className='readingSectionHead'>
                    <div>
                        <span className='readingOverline'>03 / JOURNAL INDEX</span>
                        <h2 id={timelineId}>기록 타임라인</h2>
                    </div>
                    <p>최신 날짜부터 · 전체 {entries.length.toLocaleString('ko-KR')}건</p>
                </header>
                {days.size ? (
                    <ol className='readingTimelineDays' role='list'>
                        {[...days].map(([day, daily]) => (
                            <li key={day}>
                                <h3>
                                    <time dateTime={day}>{day.replace(/-/g, '.')}</time>
                                    <span>{daily.length}건</span>
                                </h3>
                                <ReadingEntryRows
                                    entries={daily}
                                    books={bookMap}
                                    onDialog={onDialog}
                                />
                            </li>
                        ))}
                    </ol>
                ) : (
                    <p className='readingEmpty'>
                        <Icon name='note' size={18} />이 기간에 표시할 기록이 없어요.
                    </p>
                )}
            </section>
        </div>
    );
}


