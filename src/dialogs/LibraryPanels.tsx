import {useState} from 'react'
import type {FormEvent} from 'react'
import Icon from '../components/Icon'
import ReadingCalendar from '../components/ReadingCalendar'
import {kindLabels, statusLabels} from '../types'
import type {Book, Dialog, Entry, Workspace} from '../types'
import {controlIssues, Field, formValues, FormActions, TextField} from './shared'
import type {ActionProps, Deletion} from './shared'
function bookDeletion(book: Book): Deletion {
  return {
    path: `books/${book.id}`,
    title: '책을 삭제할까요?',
    description: `『${book.title}』와 연결된 독서 기록을 모두 삭제해요. 삭제한 내용은 복구할 수 없어요.`,
    next: null,
  }
}
export function BookDetail({book, entries, navigate, remove}: {
  book: Book; entries: Entry[]; navigate: ActionProps['navigate']; remove: (target: Deletion) => void
}) {
  const [journalView, setJournalView] = useState<'all'|'calendar'|Entry['kind']>('all')
  const latestPage = entries.find(item => item.kind === 'session' && item.page !== null)?.page
  const shownEntries = journalView === 'all' ? entries : entries.filter(item => item.kind === journalView)
  const metadata = [book.publisher, book.genre, book.totalPages ? `${book.totalPages.toLocaleString('ko-KR')}쪽` : '전체 쪽수 미등록'].filter(Boolean)
  return <>
    <div className="modalBookOverview">
      <div className="modalBookStamp" aria-hidden="true" style={{backgroundColor: book.color}}><Icon name="book" size={25}/></div>
      <div className="modalBookInfo">
        <span className="modalBadge">{statusLabels[book.status]}</span>
        <strong>{book.author}</strong><p>{metadata.join(' · ')}</p>
        {book.isbn && <p>ISBN {book.isbn}</p>}
        {latestPage != null && <p>{latestPage}쪽까지 읽음{book.totalPages > 0 && ` · ${Math.round(latestPage / book.totalPages * 100)}%`}</p>}
      </div>
    </div>
    {book.description && <p className="modalProse">{book.description}</p>}
    <div className="modalActions modalBookActions">
      <button className="modalButton modalRemove" type="button" data-modal-delete onClick={() => remove(bookDeletion(book))}>책 삭제</button>
      <button className="modalButton" type="button" onClick={() => navigate({type: 'bookForm', id: book.id})}>책 정보 편집</button>
    </div>
    <section className="modalJournal" aria-label="독서 기록">
      <div className="modalJournalHeader">
        <div><p className="modalEyebrow">READING JOURNAL</p><h3>독서 기록 <span>{entries.length}건</span></h3></div>
        <button className="modalButton modalPrimary" type="button" onClick={() => navigate({type: 'entry', bookId: book.id})}>
          <Icon name="plus" size={16}/> 기록 추가
        </button>
      </div>
      <div className="modalSegments" role="group" aria-label="책별 기록 보기">
        {(['all','session','quote','thought','calendar'] as const).map(v => <button type="button" key={v}
          aria-pressed={journalView === v} onClick={() => setJournalView(v)}>
          {v === 'all' ? '전체' : v === 'calendar' ? '달력' : kindLabels[v]}</button>)}
      </div>
      {journalView === 'calendar' && <ReadingCalendar entries={entries} books={[book]} onDialog={navigate} compact/>}
      {journalView !== 'calendar' && !shownEntries.length && <p className="modalEmpty">아직 해당하는 기록이 없어요. 오늘의 독서 경험을 남겨 보세요.</p>}
      {journalView !== 'calendar' && shownEntries.length > 0 && <ul className="modalJournalList">
        {shownEntries.map((entry: Entry & {isDemo?: boolean}) => {
          const context = [entry.place, entry.weather, entry.music, entry.mood].filter(Boolean)
          return <li className="modalJournalItem" key={entry.id}>
            <div className="modalJournalMeta">
              <span className="modalBadge">{kindLabels[entry.kind]}</span>
              <time dateTime={entry.date}>{entry.date.replace(/-/g, '.')}</time>
              {entry.page != null && <span>{entry.page}쪽</span>}
              {entry.isDemo && <span>예시 기록</span>}
              <button className="modalButton modalEditEntry" type="button" aria-label={`${entry.date} ${kindLabels[entry.kind]} 기록 편집`}
                onClick={() => navigate({type: 'entry', id: entry.id, bookId: book.id})}>편집</button>
            </div>
            {entry.text && (entry.kind === 'quote' ? <blockquote className="modalProse modalQuote">{entry.text}</blockquote> : <p className="modalProse">{entry.text}</p>)}
            {context.length > 0 && <p className="modalHint">{context.join(' · ')}</p>}
          </li>
        })}
      </ul>}
    </section>
  </>
}
export function BookEditor({book, entries, busy, issues, fail, mutate, navigate, remove}: ActionProps & {
  book?: Book; entries: Entry[]; remove: (target: Deletion) => void
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const read = formValues(event.currentTarget)
    const errors = controlIssues(event.currentTarget)
    const title = read('title').trim()
    const author = read('author').trim()
    const totalPages = Number(read('totalPages'))
    const isbn = read('isbn').replace(/[\s-]/g, '').toUpperCase()
    if (!title) errors.title = '책 제목을 입력해 주세요.'
    if (!author) errors.author = '저자 이름을 입력해 주세요.'
    if (isbn && !/^(?:\d{9}[\dX]|\d{13})$/.test(isbn)) errors.isbn = 'ISBN은 10자리 또는 13자리로 입력해 주세요.'
    if (book && totalPages > 0 && entries.some(entry => entry.bookId === book.id && (entry.page ?? 0) > totalPages)) {
      errors.totalPages = '기존 기록의 쪽수보다 작게 설정할 수 없어요.'
    }
    if (Object.keys(errors).length) return fail(errors)
    const body = {title, author, totalPages, isbn: isbn || null, publisher: read('publisher').trim(), genre: read('genre').trim(),
      status: read('status'), description: read('description').trim(), color: read('color'), design: book?.design ?? 0}
    void mutate(book ? 'PUT' : 'POST', book ? `books/${book.id}` : 'books', body, result => {
      const id = book?.id ?? result.id
      return id ? {type: 'book', id} : null
    })
  }
  return <form onSubmit={submit} noValidate>
    <fieldset className="modalFields" disabled={busy}>
      <TextField label="책 제목" name="title" issues={issues} defaultValue={book?.title} maxLength={250} required focus/>
      <div className="modalGrid">
        <TextField label="저자" name="author" issues={issues} defaultValue={book?.author} maxLength={160} required/>
        <TextField label="출판사" name="publisher" issues={issues} defaultValue={book?.publisher} maxLength={160}/>
        <TextField label="장르" name="genre" issues={issues} defaultValue={book?.genre} maxLength={100}/>
        <Field label="독서 상태" name="status" issues={issues}>{props => <select {...props} defaultValue={book?.status ?? 'planned'}>
          {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>}</Field>
        <TextField label="전체 쪽수" name="totalPages" issues={issues} type="number" min={0} max={100000} step={1}
          defaultValue={book?.totalPages || undefined} placeholder="모르면 비워 두세요"/>
        <TextField label="ISBN (선택)" name="isbn" issues={issues} defaultValue={book?.isbn} maxLength={32}/>
      </div>
      <TextField label="표지 색상" name="color" issues={issues} type="color" defaultValue={book?.color ?? '#3e4a87'}/>
      <Field label="책 소개 또는 메모" name="description" issues={issues}>{props =>
        <textarea {...props} defaultValue={book?.description} rows={3} maxLength={10000}/>
      }</Field>
      <FormActions busy={busy} submit={book ? '변경 저장' : '책 추가'} cancel={() => navigate(book ? {type: 'book', id: book.id} : null)}
        remove={book && {label: '책 삭제', run: () => remove(bookDeletion(book))}}/>
    </fieldset>
  </form>
}
const todayKst = () => new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
const journalFields = [['place', '장소', 160], ['weather', '날씨', 100], ['music', '음악', 240], ['mood', '기분', 100]] as const
export function EntryEditor({books, entry, contextId, initialKind, busy, issues, fail, mutate, navigate, remove}: ActionProps & {
  books: Workspace['books']; entry?: Entry; contextId?: number; initialKind?: Entry['kind']; remove: (target: Deletion) => void
}) {
  const [bookId, setBookId] = useState(entry?.bookId ?? contextId ?? (books.length === 1 ? books[0].id : 0))
  const [kind, setKind] = useState<Entry['kind']>(entry?.kind ?? initialKind ?? 'session')
  const book = books.find(item => item.id === bookId)
  const back: Dialog = contextId ? {type: 'book', id: contextId} : null
  if (!books.length) return <>
    <p className="modalEmpty">독서 기록을 연결할 책을 먼저 추가해 주세요.</p>
    <div className="modalActions">
      <button className="modalButton" type="button" onClick={() => navigate(null)}>닫기</button>
      <button className="modalButton modalPrimary" type="button" onClick={() => navigate({type: 'bookForm'})}><Icon name="plus" size={16}/> 책 추가</button>
    </div>
  </>
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const read = formValues(event.currentTarget)
    const errors = controlIssues(event.currentTarget)
    const text = read('text').trim()
    const page = read('page') ? Number(read('page')) : null
    const date = read('date')
    if (!book) errors.bookId = '기록을 남길 책을 선택해 주세요.'
    if (!date) errors.date = '기록 날짜를 선택해 주세요.'
    if (page !== null && book?.totalPages && page > book.totalPages) errors.page = `전체 ${book.totalPages}쪽을 넘을 수 없어요.`
    if (!text && !(kind === 'session' && page !== null)) errors.text = kind === 'session' ? '읽은 쪽수나 내용을 입력해 주세요.' : '기록 내용을 입력해 주세요.'
    if (Object.keys(errors).length) return fail(errors)
    const body = {bookId, kind, date, text, page, place: read('place').trim(), weather: read('weather').trim(),
      music: read('music').trim(), mood: read('mood').trim()}
    void mutate(entry ? 'PUT' : 'POST', entry ? `entries/${entry.id}` : 'entries', body, contextId ? {type: 'book', id: bookId} : null)
  }
  return <form onSubmit={submit} noValidate>
    <fieldset className="modalFields" disabled={busy}>
      <Field label="책" name="bookId" issues={issues}>{props => <select {...props} required data-modal-focus
        value={book ? bookId : ''} onChange={e => setBookId(Number(e.currentTarget.value))}>
        <option value="" disabled>책을 선택하세요</option>
        {books.map(item => <option value={item.id} key={item.id}>{item.title} — {item.author}</option>)}
      </select>}</Field>
      <div className="modalGrid">
        <Field label="기록 유형" name="kind" issues={issues}>{props => <select {...props} value={kind}
          onChange={e => setKind(e.currentTarget.value as Entry['kind'])}>
          {Object.entries(kindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>}</Field>
        <TextField label="기록 날짜" name="date" issues={issues} type="date" min="0001-01-01" max="9999-12-31" defaultValue={entry?.date ?? todayKst()} required/>
      </div>
      <TextField label={kind === 'session' ? '마지막으로 읽은 쪽' : '쪽수 (선택)'} name="page" issues={issues} type="number" min={1}
        max={book?.totalPages || 100000} defaultValue={entry?.page ?? undefined} placeholder={book?.totalPages ? `1–${book.totalPages}쪽` : undefined}/>
      <Field label="기록 내용" name="text" issues={issues}>{props => <textarea {...props} rows={4} maxLength={20000}
        required={kind !== 'session'} defaultValue={entry?.text}
        placeholder={kind === 'quote' ? '기억하고 싶은 문장을 적어 보세요.' : '독서하며 든 생각을 남겨 보세요.'}/>}</Field>
      <div className="modalGrid">
        {journalFields.map(([key, label, maxLength]) => <TextField key={key} label={`${label} (선택)`} name={key}
          issues={issues} maxLength={maxLength} defaultValue={entry?.[key]}/>)}
      </div>
      <FormActions busy={busy} submit={entry ? '변경 저장' : '기록 추가'} cancel={() => navigate(back)} remove={entry && {
        label: '기록 삭제', run: () => remove({path: `entries/${entry.id}`, title: '기록을 삭제할까요?',
          description: '이 독서 기록을 삭제해요. 삭제한 내용은 복구할 수 없어요.', next: back}),
      }}/>
    </fieldset>
  </form>
}
