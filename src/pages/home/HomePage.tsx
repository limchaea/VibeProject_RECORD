import './css/home.css';
import { useState } from 'react';
import Icon from '../../components/Icon';
import type { Workspace, Dialog, Section } from '../../types';
import { kindLabels } from '../../types';
import { todayInSeoul } from '../calendar/components/ReadingCalendar';
import HomeSectionHeading from './components/HomeSectionHeading';
import { BookCoverImage } from '../../components/BookCoverImage';

interface Props {
    data: Workspace;
    onDialog: (dialog: Dialog) => void;
    onNavigate: (s: Section) => void;
}

export default function Home({ data, onDialog, onNavigate }: Props) {
    const readingBooks = data.books.filter((book) => book.status === 'reading');
    const recentBookId = data.entries.find(
        (entry) =>
            entry.kind === 'session' && readingBooks.some((book) => book.id === entry.bookId),
    )?.bookId;
    const [selected, setSelected] = useState(recentBookId);
    const currentBook = readingBooks.find((book) => book.id === selected) ?? readingBooks[0];
    const page = data.entries.find(
        (entry) =>
            entry.kind === 'session' && entry.page != null && entry.bookId === currentBook?.id,
    )?.page;
    const progress =
        page != null && currentBook?.totalPages > 0
            ? Math.round((page / currentBook.totalPages) * 100)
            : null;
    const latestNote = data.entries.find((entry) => entry.kind !== 'session' && entry.text);
    const noteBook = data.books.find((book) => book.id === latestNote?.bookId);
    const today = todayInSeoul();
    return (
        <div className='homePage'>
            <header className='homeHeader pageIntro'>
                <div className='homeHeaderMeta'>
                    <span className='sectionKicker'>
                        <span />
                        01 / SIDE A
                    </span>
                    <time className='homeDateLine' dateTime={today}>
                        {today.replace(/-/g, '. ')}
                    </time>
                </div>
                <div className='homeHeaderRow introLine'>
                    <h1 className='homeTitle'>
                        A Page for Today
                        <span className='titleDot'>.</span>
                    </h1>
                    <button
                        className='primaryAction homeAddBtn'
                        onClick={() =>
                            onDialog(data.books.length ? { type: 'entry' } : { type: 'bookForm' })
                        }>
                        <Icon name='plus' size={15} />
                        Add Record
                    </button>
                </div>
                <p className='homeSubtitle'>
                    읽은 책, 마음에 남은 문장, 그리고 그날의 공기를 기록해요.
                </p>
            </header>
            <section className='homeSection' aria-labelledby='homeReadingHeading'>
                <HomeSectionHeading id='homeReadingHeading' index='01' title='READING NOTES'>
                    <span className='homeSectionRight'>오늘의 독서 노트</span>
                </HomeSectionHeading>
                <div className='homeNotesSpread'>
                    {currentBook ? (
                        <div className='homeReadingCard'>
                            <button
                                className='homeBookVisual'
                                aria-label={`${currentBook.title} 상세 보기`}
                                onClick={() => onDialog({ type: 'book', id: currentBook.id })}>
                                <span
                                    className='homeCoverArt'
                                    style={{
                                        aspectRatio:
                                            currentBook.coverWidthMm && currentBook.coverHeightMm
                                                ? `${currentBook.coverWidthMm} / ${currentBook.coverHeightMm}`
                                                : '2 / 3',
                                    }}>
                                    <BookCoverImage
                                        book={currentBook}
                                        className='homeCoverImage'
                                        alt=''
                                        loading='lazy'
                                        referrerPolicy='no-referrer'
                                        fallback={
                                            <>
                                                <span className='homeCoverSeries'>
                                                    READING EDITION
                                                </span>
                                                <strong>{currentBook.title}</strong>
                                                <span>{currentBook.author}</span>
                                                <svg
                                                    viewBox='0 0 100 70'
                                                    aria-hidden='true'
                                                    fill='none'
                                                    stroke='currentColor'
                                                    strokeWidth='.8'>
                                                    {Array.from({ length: 17 }, (_, i) => (
                                                        <path
                                                            key={i}
                                                            d={`M-10 ${22 + i * 3}Q18 ${-3 + i * 2} 45 ${18 + i * 2.5}T110 ${15 + i * 2}`}
                                                        />
                                                    ))}
                                                    <circle
                                                        cx='76'
                                                        cy='16'
                                                        r='6'
                                                        fill='currentColor'
                                                        stroke='none'
                                                    />
                                                </svg>
                                            </>
                                        }
                                    />
                                </span>
                            </button>
                            <div className='homeBookInfo'>
                                <div className='homeReadingStatus'>
                                    <i className='homeReadingDot' />
                                    읽는 중
                                    {readingBooks.length > 1 && (
                                        <button
                                            className='homeCycleButton'
                                            aria-label='다음 읽는 중인 책'
                                            onClick={() =>
                                                setSelected(
                                                    readingBooks[
                                                        (readingBooks.indexOf(currentBook) + 1) %
                                                            readingBooks.length
                                                    ].id,
                                                )
                                            }>
                                            {readingBooks.indexOf(currentBook) + 1} /{' '}
                                            {readingBooks.length}
                                            <Icon name='chevron' size={11} />
                                        </button>
                                    )}
                                </div>
                                <button
                                    className='homeBookTitle'
                                    onClick={() => onDialog({ type: 'book', id: currentBook.id })}>
                                    {currentBook.title}
                                </button>
                                <span className='homeBookAuthor'>{currentBook.author}</span>
                                {page != null && (
                                    <div className='homeProgressArea'>
                                        <span className='homeProgressLabel'>
                                            {progress == null
                                                ? `${page}쪽까지`
                                                : `${page} / ${currentBook.totalPages} p.`}
                                            {progress != null && (
                                                <b className='homeProgressPct'>{progress}%</b>
                                            )}
                                        </span>
                                        {progress != null && (
                                            <progress
                                                max={100}
                                                value={progress}
                                                aria-label='독서 진행률'
                                            />
                                        )}
                                    </div>
                                )}
                                <button
                                    className='textLink'
                                    onClick={() => onDialog({ type: 'book', id: currentBook.id })}>
                                    책 상세 보기 <Icon name='arrow' size={13} />
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className='emptyPanel homeEmptyReading'>
                            <Icon name='book' size={24} />
                            <h3>읽는 중인 책이 없어요</h3>
                            <button
                                onClick={() =>
                                    data.books.length
                                        ? onNavigate('library')
                                        : onDialog({ type: 'bookForm' })
                                }>
                                {data.books.length ? '서재에서 책 고르기' : '첫 책 등록하기'}
                                <Icon name='arrow' size={13} />
                            </button>
                        </div>
                    )}
                    {latestNote ? (
                        <button
                            className='homeNotePanel'
                            aria-label='최근 기록 열기'
                            onClick={() =>
                                onDialog({
                                    type: 'entry',
                                    id: latestNote.id,
                                    bookId: latestNote.bookId,
                                })
                            }>
                            <span className='homeNoteLabel'>
                                최근에 남긴 {kindLabels[latestNote.kind]}
                            </span>
                            <span className='homeNoteQuoteMark' aria-hidden='true'>
                                “
                            </span>
                            <span className='homeNoteText'>{latestNote.text}</span>
                            <span className='homeNoteSource'>
                                — {noteBook?.title}
                                {latestNote.page != null && `, p. ${latestNote.page}`}
                                <Icon name='diagonal' size={13} />
                            </span>
                        </button>
                    ) : (
                        <div className='emptyPanel homeEmptyReading'>
                            <Icon name='note' size={24} />
                            <h3>문장과 생각을 남겨보세요</h3>
                            <button
                                onClick={() =>
                                    onDialog(
                                        data.books.length
                                            ? { type: 'entry', kind: 'thought' }
                                            : { type: 'bookForm' },
                                    )
                                }>
                                첫 기록 남기기
                            </button>
                        </div>
                    )}
                </div>
            </section>
            <section className='homeSection' aria-labelledby='homeLogsHeading'>
                <HomeSectionHeading id='homeLogsHeading' index='02' title='RECENT LOGS'>
                    <button
                        className='textLink homeSectionRight'
                        onClick={() => onNavigate('archive')}>
                        All Record <Icon name='arrow' size={13} />
                    </button>
                </HomeSectionHeading>
                {data.entries.length ? (
                    <ul className='homeLogList'>
                        {data.entries.slice(0, 3).map((entry) => (
                            <li key={entry.id}>
                                <button
                                    className='homeLogRow'
                                    onClick={() =>
                                        onDialog({
                                            type: 'entry',
                                            id: entry.id,
                                            bookId: entry.bookId,
                                        })
                                    }>
                                    <time className='homeLogDate' dateTime={entry.date}>
                                        {entry.date.replace(/-/g, '. ')}
                                    </time>
                                    <span className='homeLogMeta'>
                                        <strong className='homeLogBook'>
                                            {data.books.find((b) => b.id === entry.bookId)?.title}
                                        </strong>
                                        <span className='homeLogDetails'>
                                            {entry.place && (
                                                <>
                                                    <Icon name='pin' size={11} />
                                                    {entry.place}
                                                </>
                                            )}
                                            {[entry.weather, entry.music]
                                                .filter(Boolean)
                                                .join(' · ')}
                                        </span>
                                    </span>
                                    <span className='homeLogKind'>{kindLabels[entry.kind]}</span>
                                    <Icon name='diagonal' size={13} />
                                </button>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <div className='emptyPanel'>
                        <p>저장한 독서 기록이 여기에 모여요.</p>
                    </div>
                )}
            </section>
        </div>
    );
}
