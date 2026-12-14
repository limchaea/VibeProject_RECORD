import './css/library.css';
import { useState } from 'react';
import Icon from '../../components/Icon';
import BookShelf from './components/BookShelf';
import RecordCard from '../records/components/RecordCard';
import { statusLabels, type Workspace, type Dialog, type ReadingStatus } from '../../types';
interface Props {
    data: Workspace;
    onDialog: (value: Dialog) => void;
    onArchive: () => void;
}
export default function Library({ data, onDialog, onArchive }: Props) {
    const [query, setQuery] = useState('');
    const [status, setStatus] = useState('all');
    const [view, setView] = useState<'shelf' | 'list'>('shelf');
    const shown = data.books.filter(
        (b) =>
            (status === 'all' || b.status === status) &&
            `${b.title} ${b.author}`.toLowerCase().includes(query.trim().toLowerCase()),
    );
    const count = (n: number) => String(n).padStart(2, '0');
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
                        <Icon name='plus' size={16} />책 등록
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
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder='책 제목, 저자로 검색'
                            aria-label='책 제목, 저자로 검색'
                        />
                    </label>
                    <div className='toolGroup'>
                        <div className='selectWrap'>
                            <Icon name='filter' size={15} />
                            <select
                                aria-label='독서 상태 필터'
                                value={status}
                                onChange={(e) => setStatus(e.target.value)}>
                                <option value='all'>전체 상태</option>
                                {(Object.keys(statusLabels) as ReadingStatus[]).map((s) => (
                                    <option key={s} value={s}>
                                        {statusLabels[s]}
                                    </option>
                                ))}
                            </select>
                            <Icon name='down' size={11} />
                        </div>
                        <span className='toolDivider' />
                        <div className='viewSwitch' aria-label='보기 방식'>
                            <button
                                aria-pressed={view === 'shelf'}
                                title='책장 보기'
                                onClick={() => setView('shelf')}>
                                <Icon name='library' size={15} />
                                <span>책장</span>
                            </button>
                            <button
                                aria-pressed={view === 'list'}
                                title='목록 보기'
                                onClick={() => setView('list')}>
                                <Icon name='list' size={15} />
                                <span>목록</span>
                            </button>
                        </div>
                    </div>
                </div>
                <div className='shelfPanel'>
                    <div className='shelfHeader'>
                        <span className='shelfLabel'>
                            <i />
                            {view === 'shelf' ? 'THE BOOKSHELF' : 'BOOK INDEX'}
                        </span>
                        <span className='shelfNumber'>
                            COLLECTION <b>{count(shown.length)}</b>
                        </span>
                    </div>
                    {!shown.length ? (
                        <div className='emptyPanel'>
                            <Icon name='book' size={28} />
                            <h3>
                                {data.books.length
                                    ? '검색 결과가 없어요'
                                    : '아직 책장이 비어 있어요'}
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
                    ) : view === 'shelf' ? (
                        <BookShelf
                            books={shown}
                            onSelect={(b) => onDialog({ type: 'book', id: b.id })}
                        />
                    ) : (
                        <div className='bookList'>
                            {shown.map((b, i) => (
                                <button
                                    key={b.id}
                                    onClick={() => onDialog({ type: 'book', id: b.id })}>
                                    <small>{count(i + 1)}</small>
                                    <i style={{ background: b.color }} />
                                    <strong>{b.title}</strong>
                                    <span>{b.author}</span>
                                    <em>{statusLabels[b.status]}</em>
                                    <Icon name='chevron' size={13} />
                                </button>
                            ))}
                        </div>
                    )}
                    <div className='shelfFooter'>
                        <span>
                            <Icon name='library' size={14} />
                            나의 서재<span className='footerDot'>·</span>총 {shown.length}권
                        </span>
                        <span className='catalogCode'>
                            SHELF Nº 001
                            <span className='miniBarcode' />
                        </span>
                    </div>
                </div>
                <div className='shelfLegend'>
                    {(['reading', 'finished', 'planned'] as ReadingStatus[]).map((s) => (
                        <button
                            key={s}
                            onClick={() => setStatus(status === s ? 'all' : s)}
                            aria-pressed={status === s}
                            className={`legendItem legend${s}`}>
                            <i />
                            {statusLabels[s]}
                            <b>{data.books.filter((b) => b.status === s).length}</b>
                        </button>
                    ))}
                </div>
            </section>
            <section className='recentSection' aria-labelledby='recentHeading'>
                <div className='sectionTitleRow'>
                    <div>
                        <span className='sectionKicker'>
                            <span />
                            FROM THE JOURNAL
                        </span>
                        <h2 id='recentHeading'>
                            Recent Records<span className='titleDot'>.</span>
                        </h2>
                    </div>
                    <button className='textLink' onClick={onArchive}>
                        전체 기록
                        <Icon name='arrow' size={14} />
                    </button>
                </div>
                {data.entries.length ? (
                    <div className='recordGrid'>
                        {data.entries.slice(0, 3).map((e) => (
                            <RecordCard
                                key={e.id}
                                entry={e}
                                book={data.books.find((b) => b.id === e.bookId)}
                                onSelect={() =>
                                    onDialog({ type: 'entry', id: e.id, bookId: e.bookId })
                                }
                            />
                        ))}
                    </div>
                ) : (
                    <div className='emptyPanel'>
                        <p>책에서 만난 문장과 생각을 남겨보세요.</p>
                        <button
                            onClick={() =>
                                onDialog(
                                    data.books.length ? { type: 'entry' } : { type: 'bookForm' },
                                )
                            }>
                            첫 기록 시작하기 <Icon name='arrow' size={14} />
                        </button>
                    </div>
                )}
            </section>
        </>
    );
}


