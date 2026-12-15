import './css/calendar.css';
import { useMemo, useState } from 'react';
import { highResolutionBookImage } from '../../lib/bookImages';
import Icon from '../../components/Icon';
import {
    ReadingMonthTable,
    readingDateLabel,
    shiftReadingMonth,
    todayInSeoul,
} from './components/ReadingCalendar';
import type { Dialog, Workspace } from '../../types';

function seoulDay(value: string) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return value.slice(0, 10);
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Seoul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(date);
    const get = (type: Intl.DateTimeFormatPartTypes) =>
        parts.find((part) => part.type === type)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')}`;
}

export default function BookCoverCalendar({
    data,
    onDialog,
}: {
    data: Workspace;
    onDialog: (dialog: Dialog) => void;
}) {
    const [month, setMonth] = useState(() => todayInSeoul().slice(0, 7));
    const [selectedDay, setSelectedDay] = useState(() => todayInSeoul());
    const grouped = useMemo(() => {
        const byDay = new Map<string, Set<number>>();
        const add = (day: string, bookId: number) => {
            if (!day || !data.books.some((book) => book.id === bookId)) return;
            const ids = byDay.get(day) ?? new Set<number>();
            ids.add(bookId);
            byDay.set(day, ids);
        };
        data.entries.forEach((item) => add(item.date, item.bookId));
        data.readingTracker.forEach((item) => add(item.date, item.bookId));
        data.sentences.forEach((item) => add(seoulDay(item.createdAt), item.bookId));
        data.thoughts.forEach((item) => add(seoulDay(item.createdAt), item.bookId));
        data.words.forEach((item) => add(seoulDay(item.createdAt), item.bookId));
        data.comments.forEach((item) => add(seoulDay(item.createdAt), item.bookId));
        return byDay;
    }, [data]);
    const today = todayInSeoul();
    const previous = shiftReadingMonth(month, -1);
    const next = shiftReadingMonth(month, 1);
    const monthCount = [...grouped].reduce(
        (sum, [day, ids]) => sum + (day.startsWith(month) ? ids.size : 0),
        0,
    );
    const booksById = new Map(data.books.map((book) => [book.id, book]));
    return (
        <div className='bookCoverCalendarPage'>
            <header className='pageIntro'>
                <div className='sectionKicker'>
                    <span />
                    05 / READING RECAP
                </div>
                <div className='introLine'>
                    <h1>
                        Calendar<span className='titleDot'>.</span>
                    </h1>
                    <span className='calendarBookCount'>이번 달 책 기록 {monthCount}건</span>
                </div>
                <p>읽은 날마다 그날의 책 표지를 모아 한 달을 돌아봐요.</p>
            </header>
            <section className='bookCoverCalendar' aria-label='책 표지 독서 달력'>
                <header className='bookCoverCalendarHead'>
                    <div>
                        <span className='readingOverline'>MONTHLY RECAP</span>
                        <h2>{readingDateLabel(month)}</h2>
                    </div>
                    <div className='readingPeriodActions'>
                        <button
                            className='readingJumpButton'
                            type='button'
                            onClick={() => setMonth(today.slice(0, 7))}>
                            이번 달
                        </button>
                        <button
                            className='readingNavButton'
                            type='button'
                            disabled={!previous}
                            aria-label='이전 달'
                            onClick={() => previous && setMonth(previous)}>
                            <Icon name='chevron' size={17} />
                        </button>
                        <button
                            className='readingNavButton'
                            type='button'
                            disabled={!next}
                            aria-label='다음 달'
                            onClick={() => next && setMonth(next)}>
                            <Icon name='chevron' size={17} />
                        </button>
                    </div>
                </header>
                <ReadingMonthTable
                    month={month}
                    caption={`${readingDateLabel(month)} 날짜별 독서 기록과 책 표지`}
                    renderDay={(day) => {
                        const books = [...(grouped.get(day) ?? [])]
                            .map((id) => booksById.get(id))
                            .filter((book): book is NonNullable<typeof book> => !!book);
                        return (
                            <div
                                className='bookRecapDay'
                                data-has-books={books.length > 0}
                                data-today={day === today}
                                data-selected={day === selectedDay}>
                                <button
                                    className='bookRecapDate'
                                    type='button'
                                    aria-pressed={day === selectedDay}
                                    aria-label={`${readingDateLabel(day)} 선택`}
                                    onClick={() => setSelectedDay(day)}>
                                    {Number(day.slice(-2))}
                                </button>
                                {books.length > 0 && (
                                    <div
                                        className='bookRecapCovers'
                                        aria-label={`${books.length}권 기록`}>
                                        {books.slice(0, 1).map((book) => (
                                            <button
                                                className='bookRecapCover'
                                                type='button'
                                                key={book.id}
                                                aria-label={`${book.title} 책 상세 보기`}
                                                title={book.title}
                                                onClick={() =>
                                                    onDialog({ type: 'book', id: book.id })
                                                }>
                                                {book.coverUrl?.startsWith('https://') ? (
                                                    <img
                                                        src={highResolutionBookImage(book.coverUrl)}
                                                        alt=''
                                                        loading='lazy'
                                                        referrerPolicy='no-referrer'
                                                    />
                                                ) : (
                                                    <span className='bookRecapFallback'>
                                                        <strong>{book.title}</strong>
                                                        <small>{book.author}</small>
                                                    </span>
                                                )}
                                            </button>
                                        ))}
                                        {books.length > 1 && (
                                            <span className='bookRecapMore'>
                                                +{books.length - 1}
                                            </span>
                                        )}
                                    </div>
                                )}
                                {books.length > 0 && (
                                    <span className='srOnly'>
                                        {books.map((book) => book.title).join(', ')}
                                    </span>
                                )}
                            </div>
                        );
                    }}
                />
                <p className='bookCoverCalendarFoot'>
                    표지를 선택하면 책 상세를 열어요. 이번 달 책 기록 {monthCount}건
                </p>
            </section>
        </div>
    );
}




