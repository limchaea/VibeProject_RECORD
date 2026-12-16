import { RecordSelect } from '../../components/RecordSelect';
import './css/library.css';
import { useState } from 'react';
import Icon from '../../components/Icon';
import BookShelf from './components/BookShelf';
import BookCoverGallery from './components/BookCoverGallery';
import { statusLabels, type Workspace, type Dialog, type ReadingStatus } from '../../types';
import { api } from '../../lib/api';

interface Props {
    data: Workspace;
    onDialog: (value: Dialog) => void;
    refresh: () => Promise<void>;
}

export default function Library({ data, onDialog, refresh }: Props) {
    const [query, setQuery] = useState('');
    const [status, setStatus] = useState('all');
    const [view, setView] = useState<'shelf' | 'cards'>('shelf');
    const [dimensionBusy, setDimensionBusy] = useState(false);
    const [dimensionMessage, setDimensionMessage] = useState('');
    async function fillDimensions() {
        setDimensionBusy(true);
        setDimensionMessage('');
        let after: number | null = 0,
            updated = 0;
        try {
            do {
                const response: Response = await api(`books/dimensions/backfill?after=${after}`, {
                    method: 'POST',
                });
                if (!response.ok) throw Error();
                const result: { updated: number; next: number | null } = await response.json();
                updated += result.updated;
                after = result.next;
            } while (after !== null);
            setDimensionMessage(`규격 ${updated}권 보완`);
        } catch {
            setDimensionMessage('규격 보완을 완료하지 못했어요.');
        } finally {
            await refresh().catch(() => {});
            setDimensionBusy(false);
        }
    }
    const search = query.trim().toLowerCase();
    const filtered = data.books.filter(
        (book) =>
            (status === 'all' || book.status === status) &&
            (!search || [book.title, book.author, book.series].some(
                value => (value ?? '').toLowerCase().includes(search),
            )),
    );
    const cardBooks = [...filtered].sort(
        (a, b) =>
            a.title.localeCompare(b.title, 'ko-KR', {
                sensitivity: 'base',
                numeric: true,
            }) || a.author.localeCompare(b.author, 'ko-KR', { sensitivity: 'base' }),
    );

    return (
        <>
            <header className='pageIntro'>
                <div className='sectionKicker'>
                    <span />
                    02 / MY COLLECTION
                </div>
                <div className='introLine'>
                    <h1>
                        Library<span>.</span>
                    </h1>
                    <button
                        className='primaryAction'
                        onClick={() => onDialog({ type: 'bookForm' })}>
                        <Icon name='plus' size={16} />
                        Add Book
                    </button>
                </div>
                <p>읽고, 기억하고, 간직하는 나만의 책장.</p>
            </header>
            <section className='librarySection' aria-label='나의 책장'>
                <div className='libraryTools'>
                    <label className='searchField'>
                        <Icon name='search' size={16} />
                        <input
                            type='search'
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder='책 제목, 저자 또는 시리즈명으로 검색'
                            aria-label='책 제목, 저자 또는 시리즈명으로 검색'
                        />
                    </label>
                    <div className='toolGroup'>
                        {data.books.some(
                            (b) =>
                                b.isbn && (!b.coverWidthMm || !b.coverHeightMm || !b.thicknessMm),
                        ) && (
                            <button
                                type='button'
                                className='modalButton'
                                disabled={dimensionBusy}
                                onClick={() => void fillDimensions()}
                                title='ISBN으로 YES24 및 국립중앙도서관 규격을 조회합니다'>
                                {dimensionBusy ? '규격 조회 중…' : '규격 보완'}
                            </button>
                        )}
                        <div className='selectWrap libraryStatusFilter'>
                            <Icon name='filter' size={15} />
                            <RecordSelect
                                id='library-status'
                                aria-label='독서 상태 필터'
                                value={status}
                                onChange={(event) => setStatus(event.target.value)}>
                                <option value='all'>All</option>
                                {(Object.keys(statusLabels) as ReadingStatus[]).map((item) => (
                                    <option key={item} value={item}>
                                        {statusLabels[item]}
                                    </option>
                                ))}
                            </RecordSelect>
                            <Icon name='down' size={11} />
                        </div>
                        <span className='toolDivider' />
                        <div className='viewSwitch' role='group' aria-label='보기 방식'>
                            <button
                                type='button'
                                aria-pressed={view === 'shelf'}
                                title='책장 보기'
                                onClick={() => setView('shelf')}>
                                <Icon name='library' size={15} />
                                <span>책장</span>
                            </button>
                            <button
                                type='button'
                                aria-pressed={view === 'cards'}
                                title='카드 보기'
                                onClick={() => setView('cards')}>
                                <Icon name='grid' size={15} />
                                <span>카드</span>
                            </button>
                        </div>
                    </div>
                </div>
                {dimensionMessage && <p role='status'>{dimensionMessage}</p>}
                {view === 'shelf' ? (
                    <div className='libraryShelfBackdrop'>
                        <div className='shelfPanel shelfPanelBare'>
                            <BookShelf
                                books={filtered}
                                allBooks={data.books}
                                onSelect={(book) => onDialog({ type: 'book', id: book.id })}
                            />
                            {!filtered.length && (
                                <div className='libraryShelfEmptyMessage'>
                                    <Icon name='book' size={18} />
                                    <span>
                                        {data.books.length
                                            ? '검색 결과가 없어요'
                                            : '아직 등록된 책이 없어요'}
                                    </span>
                                </div>
                            )}
                        </div>
                        <div className='libraryEmptyShelfSlot' aria-label='빈 선반'>
                            <div className='shelfLedge libraryEmptyShelf' aria-hidden='true' />
                        </div>
                    </div>
                ) : filtered.length ? (
                    <BookCoverGallery
                        books={cardBooks}
                        onSelect={(book) => onDialog({ type: 'book', id: book.id })}
                    />
                ) : (
                    <div className='emptyPanel'>
                        <Icon name='book' size={28} />
                        <h3>
                            {data.books.length ? '검색 결과가 없어요' : '아직 등록된 책이 없어요'}
                        </h3>
                        <button
                            onClick={() =>
                                data.books.length
                                    ? (setQuery(''), setStatus('all'))
                                    : onDialog({ type: 'bookForm' })
                            }>
                            {data.books.length ? '전체 책 보기' : '첫 책 등록하기'}{' '}
                            <Icon name='arrow' size={14} />
                        </button>
                    </div>
                )}
            </section>
        </>
    );
}
