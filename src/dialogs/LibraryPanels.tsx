import { RecordSelect } from '../components/RecordSelect';
import { useEffect, useState, useRef } from 'react';
import type { FormEvent } from 'react';
import Icon from '../components/Icon';
import ReadingCalendar from '../pages/calendar/components/ReadingCalendar';
import { kindLabels } from '../types';
import type {
    Book,
    Dialog,
    Entry,
    Workspace,
    Sentence,
    BookThought,
    Word,
    ReadingTracker,
    BookComment,
    DimensionField,
    DimensionSources,
} from '../types';
import { controlIssues, Field, formValues, FormActions, TextField } from './shared';
import type { ActionProps, Deletion } from './shared';
import { api } from '../lib/api';
import { checkImageUrl, highResolutionBookImage, validImageUrl } from '../lib/bookImages';
import { BookCoverImage } from '../components/BookCoverImage';
import { ImageUrlField } from './ImageUrlField';
import { GeneratedSpinePreview } from '../components/GeneratedBookSpine';
import { ClassificationSelect } from './ClassificationSelect';
import { editionIsbn, dimensionFields, estimatedDimensions } from '../lib/bookDimensions';

const categoryOptions = ['소설', '에세이', '논픽션', '시', '희곡', '만화', '기타'];
const genreOptions = [
    '로맨스',
    '판타지',
    'SF',
    '미스터리',
    '추리',
    '스릴러',
    '공포',
    '모험',
    '성장',
    '드라마',
    '역사',
    '철학',
    '심리',
    '과학',
    '인문',
    '사회',
    '경제',
    '자기계발',
    '기타',
];

function readingFormat(value?: string) {
    const formats: Record<string, string> = {
        'physical book': 'Physical Book',
        종이책: 'Physical Book',
        'e-book': 'E-book',
        ebook: 'E-book',
        전자책: 'E-book',
        audiobook: 'Audiobook',
        'audio book': 'Audiobook',
        오디오북: 'Audiobook',
    };
    return formats[value?.trim().toLowerCase() ?? ''] ?? '';
}

type ApiBookResult = {
    recordId?: string;
    source: string;
    title: string;
    author: string;
    translator?: string;
    category?: string;
    genre?: string;
    publisher: string;
    isbn: string;
    publicationDate: string;
    totalPages: number | null;
    rating: number | null;
    format: string;
    series: string;
    description: string;
    coverUrl: string;
    sideCoverUrl: string;
    coverWidthMm: number | null;
    coverHeightMm: number | null;
    thicknessMm: number | null;
    dimensionSources?: DimensionSources;
    url: string;
};

function displayPublicationDate(value: string) {
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.replace(/-/g, '.') : value;
}

function BookSearchPanel({
    busy,
    onSelect,
}: {
    busy: boolean;
    onSelect: (book: ApiBookResult) => void;
}) {
    const [query, setQuery] = useState('');
    const [searchType, setSearchType] = useState<'title' | 'author' | 'isbn'>('title');
    const [loading, setLoading] = useState(false);
    const [results, setResults] = useState<ApiBookResult[]>([]);
    const [message, setMessage] = useState('');
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(false);
    async function search(nextPage = 1, append = false) {
        if (loading || busy || query.trim().length < 2) return;
        setLoading(true);
        setMessage('');
        if (!append) setResults([]);
        try {
            const params = new URLSearchParams({
                q: query.trim(),
                search_type: searchType,
                page: String(nextPage),
            });
            const response = await api(`books/search?${params.toString()}`);
            const payload = await response.json();
            if (!response.ok)
                throw new Error(
                    typeof payload?.detail === 'string'
                        ? payload.detail
                        : '도서 검색을 완료하지 못했어요.',
                );
            setPage(nextPage);
            setHasMore(Boolean(payload.has_more));
            setResults((previous) => {
                const combined: ApiBookResult[] = append
                    ? [...previous, ...(payload.results ?? [])]
                    : (payload.results ?? []);
                const seen = new Set<string>();
                return combined.filter((book) => {
                    const key = book.isbn
                        ? `isbn:${book.isbn}`
                        : book.recordId && book.source
                          ? `${book.source}:${book.recordId}`
                          : '';
                    if (!key) return true;
                    if (seen.has(key)) return false;
                    seen.add(key);
                    return true;
                });
            });
            setMessage(
                payload.message ??
                    (payload.results?.length
                        ? '검색 결과를 선택하면 책 정보에 반영돼요.'
                        : '검색 결과가 없어요.'),
            );
        } catch (error) {
            setMessage(
                error instanceof Error ? error.message : '도서 검색 중 연결 오류가 발생했어요.',
            );
        } finally {
            setLoading(false);
        }
    }
    return (
        <section className='bookSearchPanel' aria-label='Book lookup'>
            <div>
                <p className='modalEyebrow'>BOOK LOOKUP</p>
                <strong>도서 정보 검색</strong>
                <p>YES24에서 먼저 찾고, 부족한 결과는 국립중앙도서관에서 보완해요.</p>
            </div>
            <div className='bookSearchForm'>
                <RecordSelect
                    id='book-lookup-type'
                    aria-label='Search type'
                    value={searchType}
                    onChange={(event) =>
                        setSearchType(event.target.value as 'title' | 'author' | 'isbn')
                    }>
                    <option value='title'>도서명</option>
                    <option value='author'>저자명</option>
                    <option value='isbn'>ISBN</option>
                </RecordSelect>
                <input
                    aria-label='Search books'
                    data-modal-focus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={
                        searchType === 'isbn'
                            ? 'ISBN-10 또는 ISBN-13'
                            : searchType === 'author'
                              ? '저자명 입력'
                              : '도서명 입력'
                    }
                    minLength={searchType === 'isbn' ? 10 : 2}
                    maxLength={100}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            void search();
                        }
                    }}
                />
                <button
                    className='modalButton'
                    type='button'
                    onClick={() => void search()}
                    disabled={busy || loading || query.trim().length < 2}>
                    {loading ? '검색 중…' : '검색'}
                </button>
            </div>
            {message && (
                <p className='bookSearchMessage' role='status'>
                    {message}
                </p>
            )}
            {(results.length > 0 || hasMore) && (
                <>
                    <ul className='bookSearchResults' aria-label='도서 검색 결과'>
                        {results.map((item, index) => (
                            <li key={`${item.isbn || item.title}-${index}`}>
                                <button
                                    type='button'
                                    className='bookSearchPick'
                                    disabled={busy}
                                    onClick={() => onSelect(item)}>
                                    {item.coverUrl && (
                                        <span className='bookSearchCoverFrame' aria-hidden='true'>
                                            <img
                                                src={highResolutionBookImage(item.coverUrl)}
                                                alt=''
                                                loading='lazy'
                                                referrerPolicy='no-referrer'
                                            />
                                        </span>
                                    )}
                                    <span>
                                        <strong>{item.title}</strong>
                                        <small>
                                            {[
                                                item.author,
                                                item.publisher,
                                                displayPublicationDate(item.publicationDate),
                                                item.totalPages && `${item.totalPages}쪽`,
                                            ]
                                                .filter(Boolean)
                                                .join(' · ')}
                                        </small>
                                        <small>
                                            {item.source?.toLowerCase().includes('yes24')
                                                ? '출처: YES24'
                                                : '출처: 국립중앙도서관'}{' '}
                                            · 선택해 정보 채우기
                                        </small>
                                    </span>
                                </button>
                                {item.source?.toLowerCase().includes('yes24') && item.url && (
                                    <a
                                        className='bookSearchSource'
                                        href={item.url}
                                        target='_blank'
                                        rel='noreferrer'>
                                        YES24 상품 페이지
                                    </a>
                                )}
                            </li>
                        ))}
                    </ul>
                    {hasMore && (
                        <button
                            className='modalButton'
                            type='button'
                            disabled={loading || busy}
                            onClick={() => void search(page + 1, true)}>
                            {loading ? '불러오는 중…' : '더 보기'}
                        </button>
                    )}
                </>
            )}
        </section>
    );
}
function bookDeletion(book: Book): Deletion {
    return {
        path: `books/${book.id}`,
        title: '책을 삭제할까요?',
        description: `『${book.title}』와 연결된 독서 기록을 모두 삭제해요. 삭제한 내용은 복구할 수 없어요.`,
        next: null,
    };
}
export function BookDetail({
    book,
    entries,
    comments,
    sentences,
    thoughts,
    words,
    readingTracker,
    navigate,
    remove,
}: {
    book: Book;
    entries: Entry[];
    comments: BookComment[];
    sentences: Sentence[];
    thoughts: BookThought[];
    words: Word[];
    readingTracker: ReadingTracker[];
    navigate: ActionProps['navigate'];
    remove: (target: Deletion) => void;
}) {
    type View = 'all' | 'session' | 'sentence' | 'thought' | 'comment' | 'word';
    const [journalView, setJournalView] = useState<View>('all');
    const bookSentences = sentences.filter((x) => x.bookId === book.id);
    const bookThoughts = thoughts.filter((x) => x.bookId === book.id);
    const bookComments = comments.filter((x) => x.bookId === book.id);
    const bookWords = words.filter((x) => x.bookId === book.id);
    const bookTrackers = readingTracker.filter((x) => x.bookId === book.id);
    const linkedEntryIds = new Set<number>(
        [...bookSentences, ...bookThoughts, ...bookTrackers]
            .map((x) => x.legacyEntryId)
            .filter((id): id is number => id !== null),
    );
    const journalEntries = entries.filter((item) => !linkedEntryIds.has(item.id));
    const sessions = journalEntries.filter((item) => item.kind === 'session');
    const legacySentences = journalEntries.filter((item) => item.kind === 'quote');
    const legacyThoughts = journalEntries.filter((item) => item.kind === 'thought');
    const latestPage = sessions.find((item) => item.page !== null)?.page ?? book.currentPage;
    const publicationYear = Number(book.publicationDate.slice(0, 4)) || null;
    const legacyPublicationYear = book.year === publicationYear && !book.startDate && !book.endDate;
    const readingYear = legacyPublicationYear ? null : book.year;
    const counts: Record<View, number> = {
        all:
            sessions.length +
            bookTrackers.filter((x) => !x.legacyEntryId).length +
            legacySentences.length +
            bookSentences.length +
            legacyThoughts.length +
            bookThoughts.length +
            bookComments.length +
            bookWords.length,
        session: sessions.length + bookTrackers.filter((x) => !x.legacyEntryId).length,
        sentence: legacySentences.length + bookSentences.length,
        thought: legacyThoughts.length + bookThoughts.length,
        comment: bookComments.length,
        word: bookWords.length,
    };
    const show = (view: View) => journalView === 'all' || journalView === view;
    const profile: [string, string | number][] = [
        ['Author', book.author],
        ['Translator', book.translator],
        ['Publisher', book.publisher],
        ['Published Date', book.publicationDate],
        ['Category', book.category],
        ['Genre', book.genre],
        ['Series', book.series],
        ['Language', book.language],
        [
            'Pages',
            Number.isFinite(book.totalPages) && book.totalPages > 0
                ? `${book.totalPages.toLocaleString('en-US')} pages`
                : '',
        ],
        ['URL', book.url],
    ];
    const hasProfileValue = (value: string | number | null | undefined) =>
        value != null && (typeof value !== 'string' || value.trim() !== '');
    const visibleProfile = profile.filter((_, index) => {
        const rowStart = index - (index % 2);
        return hasProfileValue(profile[rowStart][1]) || hasProfileValue(profile[rowStart + 1]?.[1]);
    });
    const hasTotalPages = Number.isFinite(book.totalPages) && book.totalPages > 0;
    const progressPage = hasTotalPages
        ? Math.max(
              0,
              Math.min(Number.isFinite(latestPage) ? (latestPage ?? 0) : 0, book.totalPages),
          )
        : 0;
    const progressPercent = hasTotalPages
        ? progressPage >= book.totalPages
            ? 100
            : Math.min(99, Math.round((progressPage / book.totalPages) * 100))
        : 0;
    const addRecord = () => {
        if (
            journalView === 'sentence' ||
            journalView === 'thought' ||
            journalView === 'comment' ||
            journalView === 'word'
        )
            navigate({ type: 'bookRecord', bookId: book.id, recordKind: journalView });
        else navigate({ type: 'entry', bookId: book.id, kind: 'session' });
    };
    return (
        <>
            <section className='modalBookProfile' aria-label='Book information'>
                <div className='modalBookHero'>
                    <div className='modalBookStamp modalBookCoverFrame' aria-hidden='true'>
                        <BookCoverImage
                            book={book}
                            alt=''
                            loading='lazy'
                            referrerPolicy='no-referrer'
                            physicalRatio={
                                book.coverWidthMm && book.coverHeightMm
                                    ? book.coverWidthMm / book.coverHeightMm
                                    : undefined
                            }
                            fallback={<Icon name='book' size={25} />}
                        />
                    </div>
                </div>
                <div className='modalBookDetails'>
                    <div className='modalBookInfoSection'>
                        <h4>Book Info.</h4>
                        <dl className='modalBookFacts'>
                            {visibleProfile.map(([label, value]) => {
                                const hide =
                                    ['Translator', 'Series', 'Language'].includes(label) &&
                                    !hasProfileValue(value);
                                return (
                                    <div
                                        key={label}
                                        className={hide ? 'modalBookFactEmpty' : undefined}
                                        aria-hidden={hide || undefined}>
                                        <dt>{label}</dt>
                                        <dd>
                                            {label === 'URL' &&
                                            typeof value === 'string' &&
                                            value ? (
                                                <a href={value} target='_blank' rel='noreferrer'>
                                                    Open link ↗
                                                </a>
                                            ) : (
                                                (value ?? '')
                                            )}
                                        </dd>
                                    </div>
                                );
                            })}
                        </dl>
                    </div>
                    <section className='modalBookLog' aria-label='Book Log'>
                        <h4>Book Log</h4>
                        <div className='modalBookLogMeta'>
                            <div>
                                <span>Format</span>
                                <strong>
                                    {(
                                        {
                                            'Physical Book': '종이책',
                                            'E-book': '전자책',
                                            Audiobook: '오디오북',
                                        } as Record<string, string>
                                    )[readingFormat(book.format)] ?? ''}
                                </strong>
                            </div>
                            <div>
                                <span>Reading Year</span>
                                <strong>{readingYear ?? ''}</strong>
                            </div>
                        </div>
                        <div className='modalBookLogProgress'>
                            <div className='modalBookLogProgressHeading'>
                                <span>Reading Progress</span>
                            </div>
                            {hasTotalPages && (
                                <progress
                                    max={book.totalPages}
                                    value={progressPage}
                                    aria-label='Reading progress'
                                />
                            )}
                            <div className='modalBookProgressValues'>
                                <small>
                                    {hasTotalPages
                                        ? `${progressPage} / ${book.totalPages} pages`
                                        : ''}
                                </small>
                                <small>{hasTotalPages ? `${progressPercent}%` : ''}</small>
                            </div>
                        </div>
                        <div className='modalBookLogRating'>
                            <span>Rating</span>
                            <div aria-label={`${book.rating ?? 0} out of 5 stars`}>
                                <span aria-hidden='true'>
                                    {Array.from({ length: 5 }, (_, index) =>
                                        index < (book.rating ?? 0) ? '★' : '☆',
                                    ).join(' ')}
                                </span>
                                <strong>{book.rating ?? 0}/5</strong>
                            </div>
                        </div>
                    </section>
                </div>
            </section>
            <section className='modalJournalItem modalBookDescriptionItem'>
                <h4>Introduction</h4>
                {book.description ? (
                    <p className='modalProse'>{book.description}</p>
                ) : (
                    <p className='modalHint'>아직 책 소개가 없어요.</p>
                )}
            </section>
            <section className='modalJournalItem modalBookDescriptionItem'>
                <h4>Playlist</h4>
                {book.playlistUrl ? (
                    <PlaylistEmbed url={book.playlistUrl} />
                ) : (
                    <p className='modalHint'>동영상 링크를 추가하면 여기에 재생 화면이 표시돼요.</p>
                )}
            </section>
            <section className='modalJournal' aria-label='독서 기록'>
                <div className='modalJournalHeader'>
                    <div>
                        <p className='modalEyebrow'>READING CALENDAR</p>
                        <h3>독서 캘린더</h3>
                    </div>
                </div>
                <ReadingCalendar entries={entries} books={[book]} onDialog={navigate} compact />
            </section>
            <section className='modalJournal' aria-label='독서 기록'>
                <div className='modalJournalHeader'>
                    <div>
                        <p className='modalEyebrow'>READING JOURNAL</p>
                        <h3>
                            독서 기록 <span>{counts.all}건</span>
                        </h3>
                    </div>
                    <button className='modalButton modalPrimary' type='button' onClick={addRecord}>
                        <Icon name='plus' size={16} />{' '}
                        {journalView === 'all'
                            ? 'Add Record'
                            : `Add ${({ session: 'Reading Session', sentence: 'Quote', thought: 'Thought', comment: 'Comment', word: 'Word' } as Record<View, string>)[journalView]}`}
                    </button>
                </div>
                <div className='modalSegments' role='group' aria-label='책별 기록 보기'>
                    {(['all', 'session', 'sentence', 'thought', 'comment', 'word'] as const).map(
                        (v) => (
                            <button
                                type='button'
                                key={v}
                                aria-pressed={journalView === v}
                                onClick={() => setJournalView(v)}>
                                {
                                    (
                                        {
                                            all: 'All Records',
                                            session: 'Reading Sessions',
                                            sentence: 'Quotes',
                                            thought: 'Thoughts',
                                            comment: 'Comments',
                                            word: 'Words',
                                        } as Record<View, string>
                                    )[v]
                                }
                                <span className='modalSegmentCount'>{counts[v]}</span>
                            </button>
                        ),
                    )}
                </div>
                {counts[journalView] === 0 && (
                    <p className='modalEmpty'>아직 남긴 기록이 없어요.</p>
                )}
                {show('session') &&
                    (sessions.length > 0 || bookTrackers.some((x) => !x.legacyEntryId)) && (
                        <ul className='modalJournalList'>
                            {bookTrackers
                                .filter((x) => !x.legacyEntryId)
                                .map((item) => (
                                    <li className='modalJournalItem' key={`tracker-${item.id}`}>
                                        <div className='modalJournalMeta'>
                                            <span className='modalBadge'>Reading Session</span>
                                            <time dateTime={item.date}>
                                                {item.date.replace(/-/g, '.')}
                                            </time>
                                            {item.page != null && <span>{item.page}쪽</span>}
                                            <button
                                                className='modalButton modalEditEntry'
                                                type='button'
                                                onClick={() =>
                                                    navigate({
                                                        type: 'bookRecord',
                                                        bookId: book.id,
                                                        recordKind: 'tracker',
                                                        id: item.id,
                                                    })
                                                }>
                                                Edit
                                            </button>
                                        </div>
                                        {item.title && <strong>{item.title}</strong>}
                                        {item.notes && <p className='modalProse'>{item.notes}</p>}
                                        {[item.place, item.weather, item.music, item.mood].filter(
                                            Boolean,
                                        ).length > 0 && (
                                            <p className='modalHint'>
                                                {[item.place, item.weather, item.music, item.mood]
                                                    .filter(Boolean)
                                                    .join(' · ')}
                                            </p>
                                        )}
                                    </li>
                                ))}
                            {sessions.map((entry) => (
                                <li className='modalJournalItem' key={`entry-${entry.id}`}>
                                    <div className='modalJournalMeta'>
                                        <span className='modalBadge'>Reading Session</span>
                                        <time dateTime={entry.date}>
                                            {entry.date.replace(/-/g, '.')}
                                        </time>
                                        {entry.page != null && <span>{entry.page}쪽</span>}
                                        <button
                                            className='modalButton modalEditEntry'
                                            type='button'
                                            onClick={() =>
                                                navigate({
                                                    type: 'entry',
                                                    id: entry.id,
                                                    bookId: book.id,
                                                })
                                            }>
                                            Edit
                                        </button>
                                    </div>
                                    {entry.text && <p className='modalProse'>{entry.text}</p>}
                                </li>
                            ))}
                        </ul>
                    )}
                {show('sentence') && (bookSentences.length > 0 || legacySentences.length > 0) && (
                    <ul className='modalJournalList'>
                        {bookSentences.map((sentence) => (
                            <li className='modalJournalItem' key={`sentence-${sentence.id}`}>
                                <div className='modalJournalMeta'>
                                    <span className='modalBadge'>Quote</span>
                                    {sentence.page != null && <span>{sentence.page}쪽</span>}
                                    <time dateTime={sentence.createdAt}>
                                        {sentence.createdAt.slice(0, 10).replace(/-/g, '.')}
                                    </time>
                                    <button
                                        className='modalButton modalEditEntry'
                                        type='button'
                                        onClick={() =>
                                            navigate({
                                                type: 'bookRecord',
                                                bookId: book.id,
                                                recordKind: 'sentence',
                                                id: sentence.id,
                                            })
                                        }>
                                        Edit
                                    </button>
                                </div>
                                <blockquote className='modalProse modalQuote'>
                                    {sentence.text}
                                </blockquote>
                                {sentence.thoughts && (
                                    <p className='modalProse'>{sentence.thoughts}</p>
                                )}
                            </li>
                        ))}
                        {legacySentences.map((entry) => (
                            <li className='modalJournalItem' key={`quote-${entry.id}`}>
                                <div className='modalJournalMeta'>
                                    <span className='modalBadge'>Quote</span>
                                    <time dateTime={entry.date}>
                                        {entry.date.replace(/-/g, '.')}
                                    </time>
                                    {entry.page != null && <span>{entry.page}쪽</span>}
                                    <button
                                        className='modalButton modalEditEntry'
                                        type='button'
                                        onClick={() =>
                                            navigate({
                                                type: 'entry',
                                                id: entry.id,
                                                bookId: book.id,
                                            })
                                        }>
                                        Edit
                                    </button>
                                </div>
                                <blockquote className='modalProse modalQuote'>
                                    {entry.text}
                                </blockquote>
                            </li>
                        ))}
                    </ul>
                )}
                {show('thought') && (bookThoughts.length > 0 || legacyThoughts.length > 0) && (
                    <ul className='modalJournalList'>
                        {bookThoughts
                            .filter((x) => !x.legacyEntryId)
                            .map((item) => (
                                <li className='modalJournalItem' key={`thought-${item.id}`}>
                                    <p className='modalProse'>{item.content}</p>
                                    <button
                                        className='modalButton modalEditEntry'
                                        type='button'
                                        onClick={() =>
                                            navigate({
                                                type: 'bookRecord',
                                                bookId: book.id,
                                                recordKind: 'thought',
                                                id: item.id,
                                            })
                                        }>
                                        Edit
                                    </button>
                                </li>
                            ))}
                        {legacyThoughts.map((entry) => (
                            <li className='modalJournalItem' key={`thought-entry-${entry.id}`}>
                                <div className='modalJournalMeta'>
                                    <time dateTime={entry.date}>
                                        {entry.date.replace(/-/g, '.')}
                                    </time>
                                    <button
                                        className='modalButton modalEditEntry'
                                        type='button'
                                        onClick={() =>
                                            navigate({
                                                type: 'entry',
                                                id: entry.id,
                                                bookId: book.id,
                                            })
                                        }>
                                        Edit
                                    </button>
                                </div>
                                <p className='modalProse'>{entry.text}</p>
                            </li>
                        ))}
                    </ul>
                )}
                {show('comment') &&
                    bookComments.map((item) => (
                        <article className='modalJournalItem' key={`comment-${item.id}`}>
                            <p className='modalProse'>{item.content}</p>
                            <button
                                className='modalButton modalEditEntry'
                                type='button'
                                onClick={() =>
                                    navigate({
                                        type: 'bookRecord',
                                        bookId: book.id,
                                        recordKind: 'comment',
                                        id: item.id,
                                    })
                                }>
                                Edit
                            </button>
                        </article>
                    ))}
                {show('word') && bookWords.length > 0 && (
                    <ul className='modalJournalList'>
                        {bookWords.map((item) => (
                            <li className='modalJournalItem' key={`word-${item.id}`}>
                                <div className='modalJournalMeta'>
                                    <strong>{item.word}</strong>
                                    {item.page != null && <span>{item.page}쪽</span>}
                                    <button
                                        className='modalButton modalEditEntry'
                                        type='button'
                                        onClick={() =>
                                            navigate({
                                                type: 'bookRecord',
                                                bookId: book.id,
                                                recordKind: 'word',
                                                id: item.id,
                                            })
                                        }>
                                        Edit
                                    </button>
                                </div>
                                {item.meaning && <p className='modalProse'>{item.meaning}</p>}
                                {item.sentence && <p className='modalHint'>{item.sentence}</p>}
                            </li>
                        ))}
                    </ul>
                )}
                <div className='modalActions modalBookActions'>
                    <button
                        className='modalButton modalRemove'
                        type='button'
                        data-modal-delete
                        onClick={() => remove(bookDeletion(book))}>
                        책 삭제
                    </button>
                    <button
                        className='modalButton'
                        type='button'
                        onClick={() => navigate({ type: 'bookForm', id: book.id })}>
                        Edit
                    </button>
                </div>
            </section>
        </>
    );
}

export function BookRecordEditor({
    book,
    kind,
    record,
    busy,
    issues,
    fail,
    mutate,
    navigate,
    remove,
}: ActionProps & {
    book: Book;
    kind: 'comment' | 'sentence' | 'thought' | 'word' | 'tracker';
    record?: BookComment | Sentence | BookThought | Word | ReadingTracker;
    remove: (target: Deletion) => void;
}) {
    const labels = {
        comment: 'Book Comment',
        sentence: 'Quote',
        thought: 'Thoughts',
        word: 'Vocabulary',
        tracker: 'Reading Tracker',
    };
    const back: Dialog = { type: 'book', id: book.id };
    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = event.currentTarget;
        const read = formValues(form);
        const errors = controlIssues(form);
        const page = read('page') ? Number(read('page')) : null;
        const body = {
            bookId: book.id,
            content: read('content').trim(),
            page,
            text: read('text').trim(),
            thoughts: read('thoughts').trim(),
            category: read('category'),
            favorite: form.querySelector<HTMLInputElement>('[name="favorite"]')?.checked ?? false,
            word: read('word').trim(),
            meaning: read('meaning').trim(),
            sentence: read('sentence').trim(),
            date: read('date') || todayKst(),
            title: read('title').trim(),
            notes: read('notes').trim(),
            place: read('place').trim(),
            weather: read('weather').trim(),
            music: read('music').trim(),
            mood: read('mood').trim(),
        };
        if (page !== null && book.totalPages && page > book.totalPages)
            errors.page = `Page number cannot exceed ${book.totalPages}.`;
        const needed =
            kind === 'comment' || kind === 'thought'
                ? body.content
                : kind === 'sentence'
                  ? body.text
                  : kind === 'word'
                    ? body.word
                    : 'ok';
        if (!needed)
            errors[kind === 'sentence' ? 'text' : kind === 'word' ? 'word' : 'content'] =
                'This field is required.';
        if (Object.keys(errors).length) return fail(errors);
        void mutate(
            record ? 'PUT' : 'POST',
            record ? `records/${kind}/${record.id}` : `books/${book.id}/records/${kind}`,
            body,
            back,
        );
    }
    const value = (key: string) =>
        record && key in record
            ? String((record as unknown as Record<string, unknown>)[key] ?? '')
            : undefined;
    return (
        <form onSubmit={submit} noValidate>
            <fieldset className='modalFields' disabled={busy}>
                {kind === 'comment' && (
                    <Field label='Book Comment' name='content' issues={issues}>
                        {(p) => (
                            <textarea
                                {...p}
                                rows={7}
                                maxLength={20000}
                                defaultValue={value('content')}
                                required
                            />
                        )}
                    </Field>
                )}
                {kind === 'sentence' && (
                    <>
                        <TextField
                            label='Quote'
                            name='text'
                            issues={issues}
                            defaultValue={value('text')}
                            maxLength={20000}
                            required
                        />
                        <TextField
                            label='Page'
                            name='page'
                            issues={issues}
                            type='number'
                            min={1}
                            max={book.totalPages || 100000}
                            defaultValue={value('page')}
                        />
                        <Field label='Reflection' name='thoughts' issues={issues}>
                            {(p) => (
                                <textarea
                                    {...p}
                                    rows={3}
                                    maxLength={20000}
                                    defaultValue={value('thoughts')}
                                />
                            )}
                        </Field>
                        <Field label='Category' name='category' issues={issues}>
                            {(p) => (
                                <RecordSelect
                                    {...p}
                                    defaultValue={value('category') || 'highlight'}>
                                    <option value='highlight'>Highlight</option>
                                    <option value='favorite'>Favorite Quote</option>
                                </RecordSelect>
                            )}
                        </Field>
                        <label>
                            <input
                                type='checkbox'
                                name='favorite'
                                defaultChecked={value('favorite') === 'true'}
                            />{' '}
                            Favorite
                        </label>
                    </>
                )}
                {kind === 'thought' && (
                    <Field label='Thoughts' name='content' issues={issues}>
                        {(p) => (
                            <textarea
                                {...p}
                                rows={6}
                                maxLength={20000}
                                defaultValue={value('content')}
                                required
                            />
                        )}
                    </Field>
                )}
                {kind === 'word' && (
                    <>
                        <TextField
                            label='Word'
                            name='word'
                            issues={issues}
                            defaultValue={value('word')}
                            maxLength={300}
                            required
                        />
                        <TextField
                            label='Meaning'
                            name='meaning'
                            issues={issues}
                            defaultValue={value('meaning')}
                            maxLength={2000}
                        />
                        <TextField
                            label='Page'
                            name='page'
                            issues={issues}
                            type='number'
                            min={1}
                            max={book.totalPages || 100000}
                            defaultValue={value('page')}
                        />
                        <TextField
                            label='Sentence / Context'
                            name='sentence'
                            issues={issues}
                            defaultValue={value('sentence')}
                            maxLength={5000}
                        />
                    </>
                )}
                {kind === 'tracker' && (
                    <>
                        <TextField
                            label='Date'
                            name='date'
                            issues={issues}
                            type='date'
                            defaultValue={value('date') || todayKst()}
                            required
                        />
                        <TextField
                            label='Record Title'
                            name='title'
                            issues={issues}
                            defaultValue={value('title')}
                            maxLength={250}
                        />
                        <TextField
                            label='Page Read'
                            name='page'
                            issues={issues}
                            type='number'
                            min={1}
                            max={book.totalPages || 100000}
                            defaultValue={value('page')}
                        />
                        <Field label='Notes' name='notes' issues={issues}>
                            {(p) => (
                                <textarea
                                    {...p}
                                    rows={4}
                                    maxLength={20000}
                                    defaultValue={value('notes')}
                                />
                            )}
                        </Field>
                        <div className='modalGrid'>
                            {journalFields.map(([key, label, maxLength]) => (
                                <TextField
                                    key={key}
                                    label={label}
                                    name={key}
                                    issues={issues}
                                    maxLength={maxLength}
                                    defaultValue={value(key)}
                                />
                            ))}
                        </div>
                    </>
                )}
                <FormActions
                    busy={busy}
                    submit={record ? 'Save' : 'Add Record'}
                    cancel={() => navigate(back)}
                    cancelLabel='Cancel'
                    remove={
                        record
                            ? {
                                  label: 'Delete Record',
                                  run: () =>
                                      remove({
                                          path: `records/${kind}/${record.id}`,
                                          title: 'Delete this record?',
                                          description: 'This record will be permanently deleted.',
                                          next: back,
                                      }),
                              }
                            : undefined
                    }
                />
            </fieldset>
        </form>
    );
}
export function BookEditor({
    book,
    books,
    entries,
    busy,
    issues,
    fail,
    mutate,
    navigate,
    remove,
}: ActionProps & {
    book?: Book;
    books: Book[];
    entries: Entry[];
    remove: (target: Deletion) => void;
}) {
    const formRef = useRef<HTMLFormElement>(null);
    const [draftDesign] = useState(() => Math.floor(Math.random() * 12));
    const [spineText, setSpineText] = useState({
        title: book?.title ?? '',
        author: book?.author ?? '',
        publisher: book?.publisher ?? '',
    });
    const publicationYearOnly = useRef(
        /^\d{4}$/.test(book?.publicationDate ?? '') ? book!.publicationDate : '',
    );
    const [searchedCover, setSearchedCover] = useState<string | undefined>();
    const [searchedSideCover, setSearchedSideCover] = useState<string | undefined>();
    const [customCover, setCustomCover] = useState(book?.customCoverUrl ?? '');
    const [customSpine, setCustomSpine] = useState(book?.customSideCoverUrl ?? '');
    const [coverCrops, setCoverCrops] = useState(book?.coverCrops ?? {});
    const [sideCoverCrops, setSideCoverCrops] = useState(book?.sideCoverCrops ?? {});
    function changeCrop(
        setter: typeof setCoverCrops,
        url: string,
        crop?: import('../types').ImageCrop,
    ) {
        setter((previous) => {
            const next = { ...previous };
            if (crop) next[url] = crop;
            else delete next[url];
            return next;
        });
    }
    const [dimensions, setDimensions] = useState<Record<DimensionField, number | null>>({
        coverWidthMm: book?.coverWidthMm ?? null,
        coverHeightMm: book?.coverHeightMm ?? null,
        thicknessMm: book?.thicknessMm ?? null,
    });
    const [dimensionSources, setDimensionSources] = useState<DimensionSources>(
        book?.dimensionSources ?? {},
    );
    const [isbnInput, setIsbnInput] = useState(book?.isbn ?? '');
    const [isbnMessage, setIsbnMessage] = useState('');
    const [isbnBusy, setIsbnBusy] = useState(false);
    const dimensionIsbn = useRef(editionIsbn(book?.isbn));
    const lookupPending = useRef('');
    const lookupDone = useRef('');
    const lookupTask = useRef<Promise<void> | null>(null);
    const lookupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(
        () => () => {
            if (lookupTimer.current) clearTimeout(lookupTimer.current);
        },
        [],
    );
    const latestDimensions = useRef(dimensions);
    const latestSources = useRef(dimensionSources);
    latestDimensions.current = dimensions;
    latestSources.current = dimensionSources;
    function changeIsbn(value: string) {
        setIsbnInput(value);
        setIsbnMessage('');
        if (lookupTimer.current) clearTimeout(lookupTimer.current);
        const normalized = editionIsbn(value);
        if ((normalized || !value.trim()) && normalized !== dimensionIsbn.current) {
            dimensionIsbn.current = normalized;
            lookupDone.current = '';
            const next = Object.fromEntries(
                dimensionFields.map((f) => [
                    f,
                    !normalized && latestSources.current[f] === 'user'
                        ? latestDimensions.current[f]
                        : null,
                ]),
            ) as Record<DimensionField, number | null>;
            const sources: DimensionSources = normalized
                ? {}
                : Object.fromEntries(
                      Object.entries(latestSources.current).filter(
                          ([, source]) => source === 'user',
                      ),
                  );
            latestDimensions.current = next;
            latestSources.current = sources;
            setDimensions(next);
            setDimensionSources(sources);
        }
        if (normalized)
            lookupTimer.current = setTimeout(() => {
                void findIsbnDimensions(normalized);
            }, 500);
    }
    function findIsbnDimensions(value: string): Promise<void> {
        const normalized = editionIsbn(value);
        if (lookupPending.current === normalized && normalized)
            return lookupTask.current ?? Promise.resolve();
        if (!normalized || lookupDone.current === normalized) return Promise.resolve();
        if (
            dimensionFields.every(
                (f) => latestDimensions.current[f] != null && latestSources.current[f] !== 'legacy',
            )
        ) {
            setIsbnMessage('현재 규격이 모두 입력되어 있어요.');
            return Promise.resolve();
        }
        lookupPending.current = normalized;
        setIsbnBusy(true);
        setIsbnMessage('');
        const task = (async () => {
            try {
                const response = await api(`books/dimensions/isbn/${normalized}`);
                if (!response.ok) throw new Error();
                const result: Partial<Record<DimensionField, number | null>> & {
                    dimensionSources: DimensionSources;
                } = await response.json();
                const field = formRef.current?.elements.namedItem('isbn');
                if (!(field instanceof HTMLInputElement) || editionIsbn(field.value) !== normalized)
                    return;
                const updates = dimensionFields.filter(
                    (f) =>
                        result[f] != null &&
                        (latestDimensions.current[f] == null ||
                            latestSources.current[f] === 'legacy'),
                );
                latestDimensions.current = {
                    ...latestDimensions.current,
                    ...Object.fromEntries(updates.map((f) => [f, result[f]])),
                };
                latestSources.current = {
                    ...latestSources.current,
                    ...Object.fromEntries(
                        updates.map((f) => [f, result.dimensionSources[f] ?? 'legacy']),
                    ),
                };
                setDimensions((old) => ({
                    ...old,
                    ...Object.fromEntries(updates.map((f) => [f, result[f]])),
                }));
                setDimensionSources((old) => ({
                    ...old,
                    ...Object.fromEntries(
                        updates.map((f) => [f, result.dimensionSources[f] ?? 'legacy']),
                    ),
                }));
                lookupDone.current = normalized;
                setIsbnMessage(
                    updates.length
                        ? 'ISBN 규격을 반영했어요.'
                        : '확인된 규격이 없어 기본 판형을 사용해요.',
                );
            } catch {
                setIsbnMessage('규격을 조회하지 못했어요. 저장 시 다시 시도해요.');
            } finally {
                if (lookupPending.current === normalized) {
                    lookupPending.current = '';
                    setIsbnBusy(false);
                }
            }
        })();
        lookupTask.current = task;
        return task;
    }
    const [guidePages, setGuidePages] = useState(book?.totalPages ?? 0);
    function guide(spine: boolean) {
        const estimate = estimatedDimensions({ totalPages: guidePages });
        const numerator: DimensionField = spine ? 'thicknessMm' : 'coverWidthMm';
        const denominator: DimensionField = 'coverHeightMm';
        const uncertain = (field: DimensionField) =>
            !dimensions[field] || !dimensionSources[field] || dimensionSources[field] === 'legacy';
        return {
            cropRatio:
                (dimensions[numerator] ?? estimate[numerator]) /
                (dimensions[denominator] ?? estimate[denominator]),
            estimated: uncertain(numerator) || uncertain(denominator),
        };
    }
    const [rating, setRating] = useState(book?.rating ?? 0);
    const [category, setCategory] = useState(book?.category ?? '');
    const [genre, setGenre] = useState(book?.genre ?? '');
    const categories = [...categoryOptions, ...books.map((b) => b.category).filter(Boolean)];
    const genres = [...genreOptions, ...books.map((b) => b.genre).filter(Boolean)];
    const [editorTab, setEditorTab] = useState<'info' | 'log'>('info');
    const alreadyComplete = Boolean(book?.totalPages && (book.currentPage ?? 0) >= book.totalPages);
    const [readingStatus, setReadingStatus] = useState(book?.status ?? 'planned');
    const [finished, setFinished] = useState(book?.finished ?? false);
    function changeReadingStatus(status: typeof readingStatus) {
        setReadingStatus(status);
        setFinished(status === 'finished');
        if (status !== 'reading' || readingStatus === 'reading') return;
        const today = new Date();
        const year = formRef.current?.elements.namedItem('year');
        const start = formRef.current?.elements.namedItem('startDate');
        if (year instanceof HTMLInputElement) year.value = String(today.getFullYear());
        if (start instanceof HTMLInputElement) {
            const month = String(today.getMonth() + 1).padStart(2, '0');
            const day = String(today.getDate()).padStart(2, '0');
            start.value = `${today.getFullYear()}-${month}-${day}`;
        }
    }
    const [progress, setProgress] = useState(() =>
        book?.totalPages
            ? alreadyComplete
                ? 100
                : Math.min(99, Math.round(((book.currentPage ?? 0) / book.totalPages) * 100))
            : 0,
    );
    function refreshProgress() {
        const form = formRef.current;
        const total = Number(new FormData(form ?? undefined).get('totalPages')) || 0;
        const current = Number(new FormData(form ?? undefined).get('currentPage')) || 0;
        const complete = total > 0 && current >= total;
        setProgress(
            total > 0 ? (complete ? 100 : Math.min(99, Math.round((current / total) * 100))) : 0,
        );
        if (complete) {
            setReadingStatus('finished');
            setFinished(true);
        }
    }
    async function applySearchResult(searchResult: ApiBookResult) {
        const result = searchResult;
        if (lookupTimer.current) clearTimeout(lookupTimer.current);
        const sameEdition = dimensionIsbn.current === editionIsbn(result.isbn);
        setIsbnInput(result.isbn || '');
        dimensionIsbn.current = editionIsbn(result.isbn);
        lookupDone.current = '';
        setIsbnMessage('');
        setGuidePages(result.totalPages ?? 0);
        publicationYearOnly.current = /^\d{4}$/.test(result.publicationDate)
            ? result.publicationDate
            : '';
        const values: Record<string, string> = {
            title: result.title,
            author: result.author,
            translator: result.translator ?? '',
            publisher: result.publisher,
            isbn: result.isbn,
            publicationDate: /^\d{4}-\d{2}-\d{2}$/.test(result.publicationDate)
                ? result.publicationDate
                : '',
            totalPages: result.totalPages ? String(result.totalPages) : '',
            series: result.series,
            description: result.description,
            url: result.url,
        };
        setSpineText((old) => ({
            title: result.title || old.title,
            author: result.author || old.author,
            publisher: result.publisher || old.publisher,
        }));
        const matchOption = (value: string | undefined, options: string[]) =>
            options.find(
                (option) => option.toLocaleLowerCase() === value?.trim().toLocaleLowerCase(),
            ) ?? '';
        if (!category) setCategory(matchOption(result.category, categories));
        if (!genre) setGenre(matchOption(result.genre, genres));
        for (const [name, value] of Object.entries(values)) {
            if (name === 'isbn') continue;
            if (!value && name !== 'url' && name !== 'publicationDate') continue;
            const field = formRef.current?.elements.namedItem(name);
            if (
                field instanceof HTMLInputElement ||
                field instanceof HTMLTextAreaElement ||
                field instanceof HTMLSelectElement
            ) {
                if ((name === 'category' || name === 'genre') && field.value.trim()) continue;
                field.value = value;
            }
        }
        refreshProgress();
        setSearchedCover(result.coverUrl || '');
        setSearchedSideCover(result.sideCoverUrl || '');
        const fields: DimensionField[] = ['coverWidthMm', 'coverHeightMm', 'thicknessMm'];
        setDimensions(
            (old) =>
                Object.fromEntries(
                    fields.map((field) => [
                        field,
                        dimensionSources[field] === 'user' || (sameEdition && old[field] != null)
                            ? old[field]
                            : (result[field] ?? null),
                    ]),
                ) as Record<DimensionField, number | null>,
        );
        setDimensionSources((old) => {
            const next = { ...old };
            for (const field of fields) {
                if (old[field] === 'user' || (sameEdition && dimensions[field] != null)) continue;
                if (result[field] != null)
                    next[field] = result.dimensionSources?.[field] ?? 'legacy';
                else delete next[field];
            }
            return next;
        });
    }
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = event.currentTarget;
        const read = formValues(form);
        const errors = controlIssues(form);
        const title = read('title').trim();
        const author = read('author').trim();
        const totalPages = Number(read('totalPages'));
        const isbn = read('isbn').replace(/[\s-]/g, '').toUpperCase();
        if (!title) errors.title = '책 제목을 입력해 주세요.';
        if (!author) errors.author = '저자 이름을 입력해 주세요.';
        if (isbn && !editionIsbn(isbn)) errors.isbn = 'ISBN 형식과 체크디짓을 확인해 주세요.';
        if (
            book &&
            totalPages > 0 &&
            entries.some((entry) => entry.bookId === book.id && (entry.page ?? 0) > totalPages)
        ) {
            errors.totalPages = '기존 기록의 쪽수보다 작게 설정할 수 없어요.';
        }
        if (book && totalPages > 0 && (book.currentPage ?? 0) > totalPages)
            errors.totalPages = '현재 쪽수보다 작게 설정할 수 없어요.';
        if (Object.keys(errors).length) {
            if (
                ['currentPage', 'year', 'status', 'rating', 'startDate', 'endDate'].some(
                    (key) => errors[key],
                )
            )
                setEditorTab('log');
            return fail({ ...errors, _form: '저장하지 못했어요. 입력 항목을 확인해 주세요.' });
        }
        if (isbn) await findIsbnDimensions(isbn);
        const body = {
            title,
            author,
            totalPages,
            isbn: editionIsbn(isbn) || null,
            publisher: read('publisher').trim(),
            category: read('category').trim(),
            genre: read('genre').trim(),
            status:
                totalPages > 0 && Number(read('currentPage')) >= totalPages
                    ? 'finished'
                    : read('status'),
            description: read('description').trim(),
            design: book?.design ?? draftDesign,
            translator: read('translator').trim(),
            publicationDate: read('publicationDate') || publicationYearOnly.current,
            series: read('series').trim(),
            language: read('language').trim(),
            bookInfo: book?.bookInfo ?? '',
            format: readingFormat(read('format')),
            year: read('year') ? Number(read('year')) : null,
            currentPage: read('currentPage') ? Number(read('currentPage')) : null,
            startDate: read('startDate'),
            endDate: read('endDate'),
            rating: read('rating') ? Number(read('rating')) : 0,
            finished:
                (totalPages > 0 && Number(read('currentPage')) >= totalPages) ||
                read('status') === 'finished' ||
                (form.querySelector<HTMLInputElement>('[name="finished"]')?.checked ?? false),
            collect: form.querySelector<HTMLInputElement>('[name="collect"]')?.checked ?? false,
            favorite: form.querySelector<HTMLInputElement>('[name="favorite"]')?.checked ?? false,
            url: read('url').trim(),
            playlistUrl: read('playlistUrl').trim(),
            coverUrl: searchedCover ?? book?.coverUrl ?? '',
            sideCoverUrl: searchedSideCover ?? book?.sideCoverUrl ?? '',
            customCoverUrl: customCover.trim(),
            customSideCoverUrl: customSpine.trim(),
            coverCrops,
            sideCoverCrops,
            ...latestDimensions.current,
            dimensionSources: latestSources.current,
        };
        const imageErrors: Record<string, string> = {};
        for (const [key, url, previous, spine] of [
            ['customCoverUrl', body.customCoverUrl, book?.customCoverUrl ?? '', false],
            [
                'customSideCoverUrl',
                body.customSideCoverUrl,
                book?.customSideCoverUrl ?? '',
                !sideCoverCrops[body.customSideCoverUrl],
            ],
        ] as const) {
            if (
                url &&
                url !== previous &&
                (!validImageUrl(url) || !(await checkImageUrl(url, spine)))
            )
                imageErrors[key] = '이미지 URL과 이미지 형식을 확인해 주세요.';
        }
        if (Object.keys(imageErrors).length) {
            fail({ ...imageErrors, _form: Object.values(imageErrors).join(' ') });
            return;
        }
        void mutate(book ? 'PUT' : 'POST', book ? `books/${book.id}` : 'books', body, (result) => {
            const id = book?.id ?? result.id;
            return id ? { type: 'book', id } : null;
        });
    }
    return (
        <form
            ref={formRef}
            onSubmit={submit}
            noValidate
            onChange={(event) => {
                const target = event.target as HTMLInputElement;
                if (['title', 'author', 'publisher'].includes(target.name))
                    setSpineText((old) => ({ ...old, [target.name]: target.value }));
            }}>
            <fieldset className='modalFields' disabled={busy}>
                <BookSearchPanel busy={busy} onSelect={applySearchResult} />
                <TextField
                    label='Title'
                    name='title'
                    issues={issues}
                    defaultValue={book?.title}
                    maxLength={250}
                    required
                />
                <div
                    className='modalSegments modalEditorTabs'
                    role='tablist'
                    aria-label='Book details'>
                    <button
                        id='bookInfoTab'
                        type='button'
                        role='tab'
                        aria-selected={editorTab === 'info'}
                        aria-controls='bookInfoPanel'
                        tabIndex={editorTab === 'info' ? 0 : -1}
                        onClick={() => setEditorTab('info')}>
                        Book Info.
                    </button>
                    <button
                        id='bookLogTab'
                        type='button'
                        role='tab'
                        aria-selected={editorTab === 'log'}
                        aria-controls='bookLogPanel'
                        tabIndex={editorTab === 'log' ? 0 : -1}
                        onClick={() => setEditorTab('log')}>
                        Book Log
                    </button>
                </div>
                <section
                    id='bookInfoPanel'
                    role='tabpanel'
                    aria-labelledby='bookInfoTab'
                    hidden={editorTab !== 'info'}
                    className='modalEditorSection'>
                    <div className='modalGrid'>
                        <ImageUrlField
                            label='Book Cover'
                            value={customCover}
                            onChange={setCustomCover}
                            {...guide(false)}
                            physicalRatio={
                                dimensions.coverWidthMm && dimensions.coverHeightMm
                                    ? dimensions.coverWidthMm / dimensions.coverHeightMm
                                    : undefined
                            }
                            crops={coverCrops}
                            onCropChange={(url, crop) => changeCrop(setCoverCrops, url, crop)}
                            original={searchedCover ?? book?.coverUrl ?? ''}
                        />
                        <ImageUrlField
                            label='Book Spine'
                            value={customSpine}
                            onChange={setCustomSpine}
                            spine
                            {...guide(true)}
                            generatedSpine={
                                spineText.title.trim() ? (
                                    <GeneratedSpinePreview
                                        {...spineText}
                                        id={book?.id ?? draftDesign}
                                        design={book?.design ?? draftDesign}
                                        color={book?.color}
                                        coverUrl={
                                            customCover || (searchedCover ?? book?.coverUrl ?? '')
                                        }
                                        crop={
                                            coverCrops[
                                                customCover ||
                                                    (searchedCover ?? book?.coverUrl ?? '')
                                            ]
                                        }
                                        ratio={
                                            dimensions.thicknessMm && dimensions.coverHeightMm
                                                ? dimensions.thicknessMm / dimensions.coverHeightMm
                                                : undefined
                                        }
                                    />
                                ) : undefined
                            }
                            physicalRatio={
                                dimensions.thicknessMm && dimensions.coverHeightMm
                                    ? dimensions.thicknessMm / dimensions.coverHeightMm
                                    : undefined
                            }
                            crops={sideCoverCrops}
                            onCropChange={(url, crop) => changeCrop(setSideCoverCrops, url, crop)}
                            original={searchedSideCover ?? book?.sideCoverUrl ?? ''}
                        />
                        <TextField
                            label='Author'
                            name='author'
                            issues={issues}
                            defaultValue={book?.author}
                            maxLength={160}
                            required
                        />
                        <TextField
                            label='Translator'
                            name='translator'
                            issues={issues}
                            defaultValue={book?.translator}
                            maxLength={160}
                        />
                        <TextField
                            label='Publisher'
                            name='publisher'
                            issues={issues}
                            defaultValue={book?.publisher}
                            maxLength={160}
                        />
                        <TextField
                            label='Publication Date'
                            name='publicationDate'
                            issues={issues}
                            type='date'
                            defaultValue={book?.publicationDate}
                            onChange={() => {
                                publicationYearOnly.current = '';
                            }}
                        />
                        <ClassificationSelect
                            name='category'
                            label='Category'
                            value={category}
                            onChange={setCategory}
                            options={categories}
                            error={issues.category}
                        />
                        <ClassificationSelect
                            name='genre'
                            label='Genre'
                            value={genre}
                            onChange={setGenre}
                            options={genres}
                            error={issues.genre}
                        />
                        <TextField
                            label='Series'
                            name='series'
                            issues={issues}
                            defaultValue={book?.series}
                            maxLength={160}
                        />
                        <TextField
                            label='Language'
                            name='language'
                            issues={issues}
                            defaultValue={book?.language}
                            maxLength={80}
                        />
                        <TextField
                            label='Total Pages'
                            name='totalPages'
                            issues={issues}
                            type='number'
                            min={0}
                            max={100000}
                            step={1}
                            onChange={(e) => {
                                refreshProgress();
                                setGuidePages(Number(e.target.value) || 0);
                            }}
                            defaultValue={book?.totalPages || undefined}
                            placeholder='Leave blank if unknown'
                        />
                        <div>
                            <TextField
                                label='ISBN (선택)'
                                name='isbn'
                                issues={issues}
                                value={isbnInput}
                                maxLength={32}
                                placeholder='ISBN-10 또는 ISBN-13'
                                onChange={(e) => changeIsbn(e.target.value)}
                                onBlur={(e) => {
                                    if (lookupTimer.current) clearTimeout(lookupTimer.current);
                                    void findIsbnDimensions(e.target.value);
                                }}
                            />
                            {(isbnBusy || isbnMessage) && (
                                <small role='status'>
                                    {isbnBusy ? 'ISBN 규격 조회 중…' : isbnMessage}
                                </small>
                            )}
                        </div>
                        <TextField
                            label='URL'
                            name='url'
                            issues={issues}
                            type='url'
                            defaultValue={book?.url}
                            maxLength={2000}
                        />
                    </div>
                </section>
                <section
                    id='bookLogPanel'
                    role='tabpanel'
                    aria-labelledby='bookLogTab'
                    hidden={editorTab !== 'log'}
                    className='modalEditorSection'>
                    <div className='modalPropertyList'>
                        <div className='modalPropertyRow'>
                            <span>Status</span>
                            <Field label='Status' name='status' issues={issues}>
                                {(props) => (
                                    <RecordSelect
                                        {...props}
                                        aria-label='Status'
                                        value={readingStatus}
                                        onChange={(e) => {
                                            const status = e.target.value as typeof readingStatus;
                                            changeReadingStatus(status);
                                        }}>
                                        <option value='planned'>Wish</option>
                                        <option value='reading'>Reading</option>
                                        <option value='finished'>Done</option>
                                    </RecordSelect>
                                )}
                            </Field>
                        </div>
                        <div className='modalPropertyRow'>
                            <span>Format</span>
                            <Field label='Format' name='format' issues={issues}>
                                {(props) => (
                                    <RecordSelect
                                        {...props}
                                        defaultValue={readingFormat(book?.format)}>
                                        <option value=''>Not set</option>
                                        <option value='Physical Book'>종이책</option>
                                        <option value='E-book'>전자책</option>
                                        <option value='Audiobook'>오디오북</option>
                                    </RecordSelect>
                                )}
                            </Field>
                        </div>
                        <div className='modalPropertyRow'>
                            <span>Current Page</span>
                            <TextField
                                label='Current Page'
                                name='currentPage'
                                issues={issues}
                                type='number'
                                min={1}
                                max={book?.totalPages || 100000}
                                defaultValue={book?.currentPage ?? undefined}
                                onChange={refreshProgress}
                            />
                        </div>
                        <div className='modalPropertyRow'>
                            <span>Reading Year</span>
                            <TextField
                                label='Reading Year'
                                name='year'
                                issues={issues}
                                type='number'
                                min={0}
                                max={9999}
                                step={1}
                                defaultValue={
                                    book &&
                                    book.year === Number(book.publicationDate.slice(0, 4)) &&
                                    !book.startDate &&
                                    !book.endDate
                                        ? undefined
                                        : (book?.year ?? undefined)
                                }
                            />
                        </div>
                        <div className='modalPropertyRow'>
                            <span>Start Date</span>
                            <TextField
                                label='Start Date'
                                name='startDate'
                                issues={issues}
                                type='date'
                                defaultValue={book?.startDate}
                            />
                        </div>
                        <div className='modalPropertyRow'>
                            <span>End Date</span>
                            <TextField
                                label='End Date'
                                name='endDate'
                                issues={issues}
                                type='date'
                                defaultValue={book?.endDate}
                            />
                        </div>
                        <div className='modalPropertyRow'>
                            <span>Rating</span>
                            <div
                                className='modalRatingPicker'
                                role='group'
                                aria-label='Choose a star rating'>
                                <input type='hidden' name='rating' value={rating} />
                                <button
                                    type='button'
                                    aria-label='Clear rating'
                                    aria-pressed={rating === 0}
                                    onClick={() => setRating(0)}>
                                    0
                                </button>
                                {Array.from({ length: 5 }, (_, index) => index + 1).map((value) => (
                                    <button
                                        key={value}
                                        type='button'
                                        aria-label={`${value} star${value === 1 ? '' : 's'}`}
                                        aria-pressed={rating === value}
                                        className={
                                            value <= rating ? `is-selected rating-${rating}` : ''
                                        }
                                        onClick={() => setRating(rating === value ? 0 : value)}>
                                        <svg viewBox='0 0 24 24' aria-hidden='true'>
                                            <path d='m12 2.8 2.82 5.72 6.31.92-4.57 4.45 1.08 6.28L12 17.2l-5.64 2.97 1.08-6.28-4.57-4.45 6.31-.92L12 2.8Z' />
                                        </svg>
                                    </button>
                                ))}
                                <span className='modalRatingValue'>{rating}/5</span>
                            </div>
                        </div>
                        <label className='modalPropertyRow'>
                            <span>Done</span>
                            <input
                                type='checkbox'
                                name='finished'
                                checked={finished}
                                onChange={(e) => {
                                    setFinished(e.target.checked);
                                    if (e.target.checked) setReadingStatus('finished');
                                    else if (readingStatus === 'finished')
                                        changeReadingStatus('reading');
                                }}
                            />
                        </label>
                        <label className='modalPropertyRow'>
                            <span>Collect</span>
                            <input type='checkbox' name='collect' defaultChecked={book?.collect} />
                        </label>
                        <label className='modalPropertyRow'>
                            <span>Favorite</span>
                            <input
                                type='checkbox'
                                name='favorite'
                                defaultChecked={book?.favorite}
                            />
                        </label>
                        <div className='modalPropertyRow modalProgressRow'>
                            <span>Progress</span>
                            <div>
                                <progress max={100} value={progress} />
                                <span>{progress}%</span>
                            </div>
                        </div>
                    </div>
                </section>
                <section className='modalEditorSection' aria-labelledby='introductionHeading'>
                    <h3 id='introductionHeading' className='modalEditorHeading'>
                        Introduction
                    </h3>
                    <Field label='Introduction' name='description' issues={issues}>
                        {(props) => (
                            <textarea
                                {...props}
                                defaultValue={book?.description}
                                rows={8}
                                maxLength={10000}
                            />
                        )}
                    </Field>
                    <TextField
                        label='Playlist'
                        name='playlistUrl'
                        issues={issues}
                        type='url'
                        defaultValue={book?.playlistUrl}
                        maxLength={2000}
                        placeholder='Paste a YouTube or Vimeo video link'
                    />
                </section>
                <FormActions
                    busy={busy}
                    submit={book ? 'Save' : 'Add Book'}
                    cancel={() => navigate(book ? { type: 'book', id: book.id } : null)}
                    remove={book && { label: '책 삭제', run: () => remove(bookDeletion(book)) }}
                />
            </fieldset>
        </form>
    );
}
function PlaylistEmbed({ url }: { url: string }) {
    let src: string | undefined;
    let sourceLabel = '영상 원본 열기 ↗';
    try {
        const parsed = new URL(url);
        const host = parsed.hostname.toLowerCase();
        if (
            [
                'youtube.com',
                'www.youtube.com',
                'm.youtube.com',
                'music.youtube.com',
                'youtube-nocookie.com',
                'www.youtube-nocookie.com',
                'youtu.be',
                'www.youtu.be',
            ].includes(host)
        ) {
            const path = parsed.pathname.split('/').filter(Boolean);
            const id = host.includes('youtu.be')
                ? path[0]
                : path[0] === 'shorts' || path[0] === 'live' || path[0] === 'embed'
                  ? path[1]
                  : path[0] === 'watch'
                    ? parsed.searchParams.get('v')
                    : null;
            const list = parsed.searchParams.get('list');
            if (list && /^[A-Za-z0-9_-]{10,100}$/.test(list)) {
                src =
                    id && /^[A-Za-z0-9_-]{6,20}$/.test(id)
                        ? `https://www.youtube-nocookie.com/embed/${id}?list=${encodeURIComponent(list)}`
                        : `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(list)}`;
                sourceLabel = 'YouTube에서 열기 ↗';
            } else if (id && /^[A-Za-z0-9_-]{6,20}$/.test(id)) {
                src = `https://www.youtube-nocookie.com/embed/${id}`;
                sourceLabel = 'YouTube에서 열기 ↗';
            }
        } else if (['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(parsed.hostname)) {
            const id = parsed.pathname.split('/').filter(Boolean).pop();
            if (id && /^\d{6,15}$/.test(id)) {
                src = `https://player.vimeo.com/video/${id}`;
                sourceLabel = 'Vimeo에서 열기 ↗';
            }
        }
    } catch {
        /* keep an invalid URL as a plain text fallback */
    }
    return (
        <div className='modalPlaylist'>
            {src ? (
                <div className='modalVideoEmbed'>
                    <iframe
                        src={src}
                        title='Playlist video'
                        loading='lazy'
                        referrerPolicy='strict-origin-when-cross-origin'
                        allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share'
                        allowFullScreen
                    />
                </div>
            ) : (
                <>
                    <p className='modalHint'>
                        YouTube 또는 Vimeo 동영상 링크를 입력하면 임베드할 수 있어요.
                    </p>
                    <a href={url} target='_blank' rel='noreferrer'>
                        플레이리스트 열기 →
                    </a>
                </>
            )}
            {src && (
                <a className='modalPlaylistLink' href={url} target='_blank' rel='noreferrer'>
                    {sourceLabel}
                </a>
            )}
        </div>
    );
}
const todayKst = () => new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
const journalFields = [
    ['place', 'Place', 160],
    ['weather', 'Weather', 100],
    ['music', 'Music', 240],
    ['mood', 'Mood', 100],
] as const;
const readingKindLabels: Record<Entry['kind'], string> = {
    session: 'Reading Session',
    quote: 'Quote',
    thought: 'Thought',
};
export function EntryEditor({
    books,
    entry,
    contextId,
    initialKind,
    busy,
    issues,
    fail,
    mutate,
    navigate,
    remove,
}: ActionProps & {
    books: Workspace['books'];
    entry?: Entry;
    contextId?: number;
    initialKind?: Entry['kind'];
    remove: (target: Deletion) => void;
}) {
    const [bookId, setBookId] = useState(
        entry?.bookId ?? contextId ?? (books.length === 1 ? books[0].id : 0),
    );
    const [kind, setKind] = useState<Entry['kind']>(entry?.kind ?? initialKind ?? 'session');
    const book = books.find((item) => item.id === bookId);
    const back: Dialog = contextId ? { type: 'book', id: contextId } : null;
    if (!books.length)
        return (
            <>
                <p className='modalEmpty'>Add a book before creating a reading record.</p>
                <div className='modalActions'>
                    <button className='modalButton' type='button' onClick={() => navigate(null)}>
                        Close
                    </button>
                    <button
                        className='modalButton modalPrimary'
                        type='button'
                        onClick={() => navigate({ type: 'bookForm' })}>
                        <Icon name='plus' size={16} /> Add Book
                    </button>
                </div>
            </>
        );
    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const read = formValues(event.currentTarget);
        const errors = controlIssues(event.currentTarget);
        const text = read('text').trim();
        const page = read('page') ? Number(read('page')) : null;
        const date = read('date');
        if (!book) errors.bookId = 'Select a book for this record.';
        if (!date) errors.date = 'Choose a record date.';
        if (page !== null && book?.totalPages && page > book.totalPages)
            errors.page = `Page number cannot exceed ${book.totalPages}.`;
        if (!text && !(kind === 'session' && page !== null))
            errors.text =
                kind === 'session' ? 'Enter a page number or a note.' : 'Enter the record content.';
        if (Object.keys(errors).length) return fail(errors);
        const body = {
            bookId,
            kind,
            date,
            text,
            page,
            place: read('place').trim(),
            weather: read('weather').trim(),
            music: read('music').trim(),
            mood: read('mood').trim(),
        };
        void mutate(
            entry ? 'PUT' : 'POST',
            entry ? `entries/${entry.id}` : 'entries',
            body,
            contextId ? { type: 'book', id: bookId } : null,
        );
    }
    return (
        <form onSubmit={submit} noValidate>
            <fieldset className='modalFields' disabled={busy}>
                <Field label='Book' name='bookId' issues={issues}>
                    {(props) => (
                        <RecordSelect
                            {...props}
                            required
                            data-modal-focus
                            value={book ? bookId : ''}
                            onChange={(e) => setBookId(Number(e.currentTarget.value))}>
                            <option value='' disabled>
                                Select a book
                            </option>
                            {books.map((item) => (
                                <option value={item.id} key={item.id}>
                                    {item.title} — {item.author}
                                </option>
                            ))}
                        </RecordSelect>
                    )}
                </Field>
                <div className='modalGrid'>
                    <Field label='Record Type' name='kind' issues={issues}>
                        {(props) => (
                            <RecordSelect
                                {...props}
                                value={kind}
                                onChange={(e) => setKind(e.currentTarget.value as Entry['kind'])}>
                                {Object.entries(readingKindLabels).map(([value, label]) => (
                                    <option key={value} value={value}>
                                        {label}
                                    </option>
                                ))}
                            </RecordSelect>
                        )}
                    </Field>
                    <TextField
                        label='Date'
                        name='date'
                        issues={issues}
                        type='date'
                        min='0001-01-01'
                        max='9999-12-31'
                        defaultValue={entry?.date ?? todayKst()}
                        required
                    />
                </div>
                <TextField
                    label={kind === 'session' ? 'Last Page Read' : 'Page (optional)'}
                    name='page'
                    issues={issues}
                    type='number'
                    min={1}
                    max={book?.totalPages || 100000}
                    defaultValue={entry?.page ?? undefined}
                    placeholder={book?.totalPages ? `Up to ${book.totalPages} pages` : undefined}
                />
                <Field label='Record Content' name='text' issues={issues}>
                    {(props) => (
                        <textarea
                            {...props}
                            rows={4}
                            maxLength={20000}
                            required={kind !== 'session'}
                            defaultValue={entry?.text}
                            placeholder={
                                kind === 'quote'
                                    ? 'Write a quote you want to remember.'
                                    : 'Write a note about your reading.'
                            }
                        />
                    )}
                </Field>
                <div className='modalGrid'>
                    {journalFields.map(([key, label, maxLength]) => (
                        <TextField
                            key={key}
                            label={`${label}`}
                            name={key}
                            issues={issues}
                            maxLength={maxLength}
                            defaultValue={entry?.[key]}
                        />
                    ))}
                </div>
                <FormActions
                    busy={busy}
                    submit={entry ? 'Save' : 'Add Record'}
                    cancel={() => navigate(back)}
                    cancelLabel='Cancel'
                    remove={
                        entry && {
                            label: 'Delete Record',
                            run: () =>
                                remove({
                                    path: `entries/${entry.id}`,
                                    title: 'Delete this record?',
                                    description: 'This reading record will be permanently deleted.',
                                    next: back,
                                }),
                        }
                    }
                />
            </fieldset>
        </form>
    );
}
