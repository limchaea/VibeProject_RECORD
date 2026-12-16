import { RecordSelect } from '../../components/RecordSelect';
import './css/records.css';
import { useState, useMemo } from 'react';
import Icon from '../../components/Icon';
import RecordCard from './components/RecordCard';
import type { Workspace, Dialog, Section } from '../../types';
interface Props {
    data: Workspace;
    onDialog: (dialog: Dialog) => void;
    onNavigate: (s: Section) => void;
}
type RecordTab = 'quote' | 'thought';
export default function Records({ data, onDialog, onNavigate }: Props) {
    const [tab, setTab] = useState<RecordTab>(() =>
        data.entries.find((e) => e.kind !== 'session')?.kind === 'thought' ? 'thought' : 'quote',
    );
    const [bookFilter, setBookFilter] = useState<string>('all');
    const [dateFilter, setDateFilter] = useState<string>('all');
    // Books that have entries of the relevant kind
    const booksWithEntries = useMemo(() => {
        const ids = new Set(data.entries.filter((e) => e.kind === tab).map((e) => e.bookId));
        return data.books.filter((b) => ids.has(b.id));
    }, [data.books, data.entries, tab]);
    const availableDates = useMemo(() => {
        const dates = new Set(data.entries.filter((e) => e.kind === tab).map((e) => e.date));
        return [...dates].sort().reverse();
    }, [data.entries, tab]);
    const filtered = useMemo(() => {
        return data.entries.filter((e) => {
            if (e.kind !== tab) return false;
            if (bookFilter !== 'all' && String(e.bookId) !== bookFilter) return false;
            if (dateFilter !== 'all' && !e.date.startsWith(dateFilter)) return false;
            return true;
        });
    }, [data.entries, tab, bookFilter, dateFilter]);
    function resetFilters() {
        setBookFilter('all');
        setDateFilter('all');
    }
    const hasActiveFilter = bookFilter !== 'all' || dateFilter !== 'all';
    const tabLabel: Record<RecordTab, string> = { quote: 'Quotes', thought: 'Thoughts' };
    return (
        <div className='recordsPage'>
            {/* ── Header ── */}
            <header className='pageIntro'>
                <div className='sectionKicker'>
                    <span />
                    03 / READING NOTES
                </div>
                <div className='introLine'>
                    <h1>
                        Records<span className='titleDot'>.</span>
                    </h1>
                    <button
                        className='primaryAction'
                        onClick={() =>
                            onDialog(
                                data.books.length
                                    ? {
                                          type: 'entry',
                                          kind: tab,
                                          bookId:
                                              bookFilter === 'all' ? undefined : Number(bookFilter),
                                      }
                                    : { type: 'bookForm' },
                            )
                        }>
                        <Icon name='plus' size={16} />
                        Add Record
                    </button>
                </div>
                <p>책에서 발견한 문장과 생각을 모아두는 곳이에요.</p>
            </header>
            {/* ── Tabs ── */}
            <div className='recordsTabs' role='group' aria-label='기록 종류'>
                {(['quote', 'thought'] as RecordTab[]).map((t) => (
                    <button
                        key={t}
                        aria-pressed={tab === t}
                        className={`recordsTab ${tab === t ? 'recordsTabActive' : ''}`}
                        onClick={() => {
                            setTab(t);
                            setBookFilter('all');
                            setDateFilter('all');
                        }}>
                        <span className={`recordsTabDot recordsTabDot${t}`} aria-hidden='true' />
                        {tabLabel[t]}
                        <span className='recordsTabCount'>
                            {data.entries.filter((e) => e.kind === t).length}
                        </span>
                    </button>
                ))}
            </div>
            {/* ── Filters ── */}
            <div className='recordsFilters' aria-label='필터'>
                <div className='selectWrap recordsBookFilter'>
                    <Icon name='book' size={14} />
                    <RecordSelect
                        id='records-book'
                        aria-label='책 필터'
                        value={bookFilter}
                        onChange={(e) => setBookFilter(e.target.value)}>
                        <option value='all'>All Books</option>
                        {booksWithEntries.map((b) => (
                            <option key={b.id} value={String(b.id)}>
                                {b.title}
                            </option>
                        ))}
                    </RecordSelect>
                    <Icon name='down' size={11} />
                </div>
                <div className='selectWrap recordsDateFilter'>
                    <Icon name='archive' size={14} />
                    <RecordSelect
                        id='records-date'
                        aria-label='날짜 필터'
                        value={dateFilter}
                        onChange={(e) => setDateFilter(e.target.value)}>
                        <option value='all'>All Dates</option>
                        {availableDates.map((m) => (
                            <option key={m} value={m}>
                                {m.replace(/-/g, '. ')}
                            </option>
                        ))}
                    </RecordSelect>
                    <Icon name='down' size={11} />
                </div>
                {hasActiveFilter && (
                    <button
                        className='recordsResetBtn'
                        onClick={resetFilters}
                        aria-label='필터 초기화'>
                        <Icon name='close' size={13} />
                        초기화
                    </button>
                )}
                <span className='recordsCount' aria-live='polite' aria-atomic='true'>
                    {filtered.length}개
                </span>
            </div>
            {/* ── Grid ── */}
            <section aria-label={`${tabLabel[tab]} 목록`}>
                {filtered.length > 0 ? (
                    <div className='recordGrid recordsGrid'>
                        {filtered.map((entry) => (
                            <RecordCard
                                key={entry.id}
                                entry={entry}
                                book={data.books.find((b) => b.id === entry.bookId)}
                                onSelect={() =>
                                    onDialog({ type: 'entry', id: entry.id, bookId: entry.bookId })
                                }
                            />
                        ))}
                    </div>
                ) : (
                    <div className='emptyPanel recordsEmpty'>
                        <Icon name='note' size={28} />
                        {hasActiveFilter ? (
                            <>
                                <h3>해당하는 기록이 없어요</h3>
                                <p>다른 조건으로 검색해 보거나 필터를 초기화해 주세요.</p>
                                <button onClick={resetFilters}>
                                    필터 초기화 <Icon name='arrow' size={14} />
                                </button>
                            </>
                        ) : (
                            <>
                                <h3>아직 {tab === 'quote' ? '문장' : '생각'}이 없어요</h3>
                                <p>
                                    책을 읽다가 마음에 남은 {tab === 'quote' ? '문장' : '생각'}을
                                    기록해 보세요.
                                </p>
                                <button
                                    onClick={() =>
                                        onDialog(
                                            data.books.length
                                                ? { type: 'entry', kind: tab }
                                                : { type: 'bookForm' },
                                        )
                                    }>
                                    첫 기록 남기기 <Icon name='arrow' size={14} />
                                </button>
                            </>
                        )}
                    </div>
                )}
            </section>
            {/* ── Footer link to Archive ── */}
            <div className='recordsArchiveLink'>
                <button className='textLink' onClick={() => onNavigate('archive')}>
                    All Record
                    <Icon name='arrow' size={14} />
                </button>
            </div>
        </div>
    );
}
