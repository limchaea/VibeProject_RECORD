import '../../statistics/css/statistics.css'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import Icon from '../../../components/Icon';
import { kindLabels, type Book, type Dialog, type Entry } from '../../../types';
const seoulDate = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
});
const weekdays = ['월', '화', '수', '목', '금', '토', '일'];
const isoYear = (year: number) => String(year).padStart(4, '0');
const twoDigits = (number: number) => String(number).padStart(2, '0');
const monthOf = (day: string) => day.slice(0, 7);
export function todayInSeoul(now = new Date()) {
    const parts = seoulDate.formatToParts(now);
    const part = (key: Intl.DateTimeFormatPartTypes) =>
        parts.find((item) => item.type === key)?.value ?? '';
    return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`;
}
// Entry.date is already a calendar day, not a timestamp. UTC is only used for date arithmetic.
function calendarDate(year: number, month: number, day: number) {
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    return date;
}
function dateKey(date: Date) {
    const year = date.getUTCFullYear();
    return year >= 1 && year <= 9999
        ? `${isoYear(year)}-${twoDigits(date.getUTCMonth() + 1)}-${twoDigits(date.getUTCDate())}`
        : null;
}
export function shiftReadingMonth(month: string, offset: number) {
    const [year, number] = month.split('-').map(Number);
    return dateKey(calendarDate(year, number + offset, 1))?.slice(0, 7) ?? null;
}
export function readingDateLabel(value: string) {
    const [year, month, day] = value.split('-').map(Number);
    return `${year}년${month ? ` ${month}월` : ''}${day ? ` ${day}일` : ''}`;
}
export function groupReadingDays(entries: readonly Entry[]) {
    const groups = new Map<string, Entry[]>();
    for (const entry of entries) {
        const group = groups.get(entry.date);
        if (group) group.push(entry);
        else groups.set(entry.date, [entry]);
    }
    return new Map([...groups].sort(([a], [b]) => b.localeCompare(a)));
}
function preferredDay(
    groups: ReadonlyMap<string, readonly Entry[]>,
    today: string,
    month?: string,
) {
    const targetMonth = month ?? monthOf(today);
    for (const day of groups.keys()) if (monthOf(day) === targetMonth) return day;
    if (!month) return groups.keys().next().value ?? today;
    return month === monthOf(today) ? today : `${month}-01`;
}
export function ReadingMonthTable({
    month,
    caption,
    renderDay,
}: {
    month: string;
    caption: string;
    renderDay: (day: string) => ReactNode;
}) {
    const [year, number] = month.split('-').map(Number);
    const firstWeekday = (calendarDate(year, number, 1).getUTCDay() + 6) % 7;
    const days = calendarDate(year, number + 1, 0).getUTCDate();
    const rows = Math.ceil((firstWeekday + days) / 7);
    return (
        <table className='readingMonthTable'>
            <caption className='srOnly'>{caption}</caption>
            <thead>
                <tr>
                    {weekdays.map((day) => (
                        <th key={day} scope='col' aria-label={`${day}요일`}>
                            {day}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {Array.from({ length: rows }, (_, row) => (
                    <tr key={row}>
                        {weekdays.map((weekday, column) => {
                            const day = row * 7 + column - firstWeekday + 1;
                            return (
                                <td key={weekday}>
                                    {day > 0 && day <= days ? (
                                        renderDay(`${month}-${twoDigits(day)}`)
                                    ) : (
                                        <span className='readingBlankDay' aria-hidden='true' />
                                    )}
                                </td>
                            );
                        })}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
export function ReadingEntryRows({
    entries,
    books,
    onDialog,
}: {
    entries: readonly Entry[];
    books: ReadonlyMap<number, Book>;
    onDialog: (dialog: Dialog) => void;
}) {
    return (
        <ul className='readingEntryRows' role='list'>
            {entries.map((entry) => {
                const title = books.get(entry.bookId)?.title ?? '독서 기록';
                const excerpt =
                    entry.text ||
                    (entry.page !== null ? `${entry.page}쪽까지 읽었어요.` : '세션 기록');
                return (
                    <li key={entry.id}>
                        <button
                            type='button'
                            className='readingEntryRow'
                            onClick={() =>
                                onDialog({ type: 'entry', id: entry.id, bookId: entry.bookId })
                            }>
                            <span className='readingEntryKind' data-kind={entry.kind}>
                                <span aria-hidden='true' />
                                {kindLabels[entry.kind]}
                            </span>
                            <span className='readingEntryBody'>
                                <strong>{title}</strong>
                                <span>
                                    {excerpt.length > 140 ? `${excerpt.slice(0, 140)}…` : excerpt}
                                </span>
                            </span>
                            <Icon name='diagonal' size={13} />
                        </button>
                    </li>
                );
            })}
        </ul>
    );
}
export default function ReadingCalendar({
    entries,
    books,
    onDialog,
    compact = false,
}: {
    entries: readonly Entry[];
    books: readonly Book[];
    onDialog: (dialog: Dialog) => void;
    compact?: boolean;
}) {
    const titleId = useId();
    const dateId = useId();
    const calendarRef = useRef<HTMLDivElement>(null);
    const keyboardFocus = useRef(false);
    const today = todayInSeoul();
    const groups = useMemo(() => groupReadingDays(entries), [entries]);
    const bookMap = useMemo(() => new Map(books.map((book) => [book.id, book])), [books]);
    const [selected, setSelected] = useState(() => preferredDay(groups, today));
    const month = monthOf(selected);
    const selectedEntries = groups.get(selected) ?? [];
    const monthEntries = [...groups].reduce(
        (total, [day, logs]) => total + (monthOf(day) === month ? logs.length : 0),
        0,
    );
    const prev = shiftReadingMonth(month, -1);
    const next = shiftReadingMonth(month, 1);
    const CalendarHeading = compact ? 'h3' : 'h2';
    const DateHeading = compact ? 'h4' : 'h3';
    useLayoutEffect(() => {
        if (!keyboardFocus.current) return;
        keyboardFocus.current = false;
        calendarRef.current
            ?.querySelector<HTMLButtonElement>(`button[data-date="${selected}"]`)
            ?.focus();
    }, [selected]);
    function moveByKey(event: KeyboardEvent<HTMLButtonElement>, day: string) {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const [year, monthNumber, dayNumber] = day.split('-').map(Number);
        const offset = (
            { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>
        )[event.key];
        if (offset === undefined) return;
        event.preventDefault();
        const target = dateKey(calendarDate(year, monthNumber, dayNumber + offset));
        if (target && target !== selected) {
            keyboardFocus.current = true;
            setSelected(target);
        }
    }
    return (
        <section
            className={`readingCalendar${compact ? ' readingCalendarCompact' : ''}`}
            aria-labelledby={titleId}>
            <div className='readingCalendarPanel' ref={calendarRef}>
                <header className='readingCalendarHead'>
                    <div>
                        <span className='readingOverline'>READING CALENDAR</span>
                        <CalendarHeading id={titleId}>{readingDateLabel(month)}</CalendarHeading>
                    </div>
                    <div className='readingPeriodActions'>
                        <button
                            className='readingJumpButton'
                            type='button'
                            onClick={() => setSelected(today)}>
                            오늘
                        </button>
                        <button
                            className='readingNavButton'
                            data-direction='previous'
                            type='button'
                            disabled={!prev}
                            aria-label='이전 달'
                            onClick={() => prev && setSelected(preferredDay(groups, today, prev))}>
                            <Icon name='chevron' size={17} />
                        </button>
                        <button
                            className='readingNavButton'
                            type='button'
                            disabled={!next}
                            aria-label='다음 달'
                            onClick={() => next && setSelected(preferredDay(groups, today, next))}>
                            <Icon name='chevron' size={17} />
                        </button>
                    </div>
                </header>
                <ReadingMonthTable
                    month={month}
                    caption={`${readingDateLabel(month)} 기록 달력. 방향키로 날짜를 이동할 수 있어요.`}
                    renderDay={(day) => {
                        const count = groups.get(day)?.length ?? 0;
                        return (
                            <button
                                type='button'
                                className='readingDayButton'
                                data-date={day}
                                data-recorded={count > 0}
                                aria-label={`${readingDateLabel(day)}, ${count ? `기록 ${count}건` : '기록 없음'}`}
                                aria-current={day === today ? 'date' : undefined}
                                aria-pressed={day === selected}
                                tabIndex={day === selected ? 0 : -1}
                                onClick={() => setSelected(day)}
                                onKeyDown={(event) => moveByKey(event, day)}>
                                <span>{Number(day.slice(-2))}</span>
                                {count > 0 && <small aria-hidden='true'>{count}건</small>}
                            </button>
                        );
                    }}
                />
                <p className='readingCalendarFoot'>
                    이 달의 기록 {monthEntries}건 <span>·</span> 한국 시간 기준
                </p>
            </div>
            <section className='readingCalendarDetail' aria-labelledby={dateId}>
                <header>
                    <span className='readingOverline'>DAILY NOTES</span>
                    <DateHeading id={dateId}>
                        <time dateTime={selected}>{readingDateLabel(selected)}</time>
                    </DateHeading>
                    <p role='status'>
                        <span className='srOnly'>{readingDateLabel(selected)}의 </span>기록{' '}
                        {selectedEntries.length}건
                    </p>
                </header>
                {selectedEntries.length ? (
                    <ReadingEntryRows
                        entries={selectedEntries}
                        books={bookMap}
                        onDialog={onDialog}
                    />
                ) : (
                    <p className='readingEmpty'>
                        <Icon name='note' size={18} />
                        선택한 날짜에 표시할 기록이 없어요.
                    </p>
                )}
            </section>
        </section>
    );
}




