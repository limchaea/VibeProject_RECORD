import Icon from '../../../components/Icon';
import { kindLabels, type Book, type Entry } from '../../../types';
interface Props {
    entry: Entry;
    book?: Book;
    onSelect: () => void;
}
const english = { session: 'READING SESSION', thought: 'THOUGHT', quote: 'QUOTE' };
export default function RecordCard({ entry, book, onSelect }: Props) {
    return (
        <button
            className='recordCard'
            onClick={onSelect}
            aria-label={`${book?.title} ${kindLabels[entry.kind]} 열기`}>
            <span className='recordMeta'>
                <span className={`recordKind kind${entry.kind}`}>
                    <i />
                    {english[entry.kind]}
                </span>
                <time dateTime={entry.date}>{entry.date.replace(/-/g, '.')}</time>
            </span>
            <strong className='recordTitle'>{book?.title ?? '독서 기록'}</strong>
            <span className='recordExcerpt'>{entry.text || `${entry.page}쪽까지 읽었어요.`}</span>
            <span className='recordFoot'>
                {entry.page !== null ? (
                    <>
                        <Icon name='book' size={13} />
                        p. {entry.page}
                    </>
                ) : entry.place ? (
                    <>
                        <Icon name='pin' size={13} />
                        {entry.place}
                    </>
                ) : (
                    <>
                        <Icon name='note' size={13} />
                        {kindLabels[entry.kind]}
                    </>
                )}
                <span className='recordFootLine' />
                <Icon name='diagonal' size={12} />
            </span>
        </button>
    );
}

