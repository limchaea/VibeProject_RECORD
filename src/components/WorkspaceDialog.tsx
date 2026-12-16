import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import type { Dialog, Workspace } from '../types';
import AccountPanel from '../dialogs/AccountPanel';
import { BookDetail, BookEditor, BookRecordEditor, EntryEditor } from '../dialogs/LibraryPanels';
import { RequestProblem, sendChange } from '../dialogs/shared';
import type { ActionProps, Deletion, Issues, Mutation } from '../dialogs/shared';
import Icon from './Icon';
import '../modal.css';
interface Props {
    dialog: Dialog;
    data: Workspace;
    onClose: () => void;
    onDialog: (dialog: Dialog) => void;
    refresh: () => Promise<void>;
}
type Sync = { next: Dialog; accountChanged: boolean };
function keepTabInside(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== 'Tab' || event.defaultPrevented) return;
    const targets = Array.from(
        event.currentTarget.querySelectorAll<HTMLElement>(
            'button, a[href], input, select, textarea',
        ),
    ).filter(
        (node) => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length,
    );
    const active = document.activeElement;
    if (
        !targets.length ||
        (event.shiftKey
            ? active === targets[0] || !targets.includes(active as HTMLElement)
            : active === targets[targets.length - 1])
    ) {
        event.preventDefault();
        const target = event.shiftKey ? targets[targets.length - 1] : targets[0];
        target?.focus();
    }
}
export function WorkspaceDialog(props: Props) {
    return props.dialog ? <OpenDialog {...props} dialog={props.dialog} /> : null;
}
export default WorkspaceDialog;
function OpenDialog({
    dialog,
    data,
    onClose,
    onDialog,
    refresh,
}: Omit<Props, 'dialog'> & { dialog: NonNullable<Dialog> }) {
    const panel = useRef<HTMLDialogElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const body = useRef<HTMLDivElement>(null);
    const locked = useRef(false);
    const onBackdrop = useRef(false);
    const titleId = useId();
    const descriptionId = useId();
    const [busy, setBusy] = useState(false);
    const [issues, setIssues] = useState<Issues>({});
    const [confirm, setConfirm] = useState<Deletion | null>(null);
    const [sync, setSync] = useState<Sync | null>(null);
    const restoreDelete = useRef(false);
    const route = `${dialog.type}:${'id' in dialog ? (dialog.id ?? '') : ''}:${'bookId' in dialog ? (dialog.bookId ?? '') : ''}`;
    useLayoutEffect(() => {
        const el = panel.current!;
        const previous = document.activeElement;
        const originalOverflow = document.body.style.overflow;
        el.showModal();
        document.body.style.overflow = 'hidden';
        return () => {
            el.close();
            document.body.style.overflow = originalOverflow;
            if (
                previous instanceof HTMLElement &&
                previous !== document.body &&
                previous.getClientRects().length
            ) {
                previous.focus({ preventScroll: true });
            } else {
                Array.from(
                    document.querySelectorAll<HTMLElement>(
                        'main button:not(:disabled), main a[href]',
                    ),
                )
                    .find((node) => node.getClientRects().length)
                    ?.focus({ preventScroll: true });
            }
        };
    }, []);
    useLayoutEffect(() => {
        if (restoreDelete.current) {
            restoreDelete.current = false;
            const removeButton = body.current?.querySelector<HTMLElement>('[data-modal-delete]');
            if (removeButton) {
                removeButton.focus();
                return;
            }
        }
        if (body.current) body.current.scrollTop = 0;
        const target =
            body.current?.querySelector<HTMLElement>('[data-modal-focus]:not([hidden] *)') ??
            heading.current;
        target?.focus({ preventScroll: true });
    }, [route, confirm, sync]);
    useLayoutEffect(() => {
        if (busy) {
            heading.current?.focus({ preventScroll: true });
            return;
        }
        const invalid = body.current?.querySelector<HTMLElement>(
            '[aria-invalid="true"]:not([hidden] *)',
        );
        if (invalid) invalid.focus();
        else if (issues._form)
            body.current?.querySelector<HTMLElement>('[data-modal-error]')?.focus();
    }, [issues, busy]);
    function reset(next: Dialog) {
        setIssues({});
        setConfirm(null);
        setSync(null);
        if (next) onDialog(next);
        else onClose();
    }
    function navigate(next: Dialog) {
        if (!locked.current && !sync?.accountChanged) reset(next);
    }
    function remove(target: Deletion) {
        setIssues({});
        setConfirm(target);
    }
    function dismiss() {
        if (locked.current || sync?.accountChanged) return;
        if (confirm && !sync) {
            restoreDelete.current = true;
            setIssues({});
            setConfirm(null);
        } else reset(null);
    }
    async function syncWorkspace(pending: Sync) {
        try {
            await refresh();
            reset(pending.next);
        } catch {
            setSync(pending);
            setIssues({
                _form: '변경은 완료됐지만 서재를 다시 불러오지 못했어요. 다시 불러와 주세요.',
            });
        }
    }
    const mutate: Mutation = async (method, path, payload, next = null) => {
        if (locked.current || sync) return;
        locked.current = true;
        setBusy(true);
        setIssues({});
        try {
            const result = await sendChange(method, path, payload);
            await syncWorkspace({
                next: typeof next === 'function' ? next(result) : next,
                accountChanged: path.startsWith('auth/'),
            });
        } catch (error) {
            setIssues(
                error instanceof RequestProblem
                    ? error.issues
                    : { _form: '연결이 끊겼어요. 잠시 후 다시 시도해 주세요.' },
            );
        } finally {
            locked.current = false;
            setBusy(false);
        }
    };
    async function retry() {
        if (!sync || locked.current) return;
        locked.current = true;
        setBusy(true);
        setIssues({});
        try {
            await syncWorkspace(sync);
        } finally {
            locked.current = false;
            setBusy(false);
        }
    }
    const actions: ActionProps = { busy, issues, fail: setIssues, mutate, navigate };
    const selectedBookId =
        dialog.type === 'book' || dialog.type === 'bookForm'
            ? dialog.id
            : dialog.type === 'bookRecord'
              ? dialog.bookId
              : undefined;
    const book = selectedBookId ? data.books.find((item) => item.id === selectedBookId) : undefined;
    const entry =
        dialog.type === 'entry' ? data.entries.find((item) => item.id === dialog.id) : undefined;
    const contextId =
        dialog.type === 'entry' && data.books.some((item) => item.id === dialog.bookId)
            ? dialog.bookId
            : undefined;
    let eyebrow: string;
    let title: string;
    let content: ReactNode;
    switch (dialog.type) {
        case 'book':
            eyebrow = 'LIBRARY / BOOK DETAIL';
            title = book?.title ?? '책을 찾을 수 없어요';
            content = book && (
                <BookDetail
                    key={book.id}
                    book={book}
                    entries={data.entries.filter((item) => item.bookId === book.id)}
                    comments={data.comments}
                    sentences={data.sentences}
                    thoughts={data.thoughts}
                    words={data.words}
                    readingTracker={data.readingTracker}
                    navigate={navigate}
                    remove={remove}
                />
            );
            break;
        case 'bookForm':
            eyebrow = 'LIBRARY / BOOK';
            title = dialog.id ? '책 정보 편집' : 'New Book';
            content =
                !dialog.id || book ? (
                    <BookEditor
                        {...actions}
                        book={book}
                        books={data.books}
                        entries={data.entries}
                        remove={remove}
                    />
                ) : null;
            break;
        case 'entry':
            eyebrow = 'ARCHIVE / READING JOURNAL';
            title = dialog.id ? 'Edit Reading Record' : 'Add Reading Record';
            content =
                !dialog.id || entry ? (
                    <EntryEditor
                        {...actions}
                        books={data.books}
                        entry={entry}
                        contextId={contextId}
                        initialKind={dialog.kind}
                        remove={remove}
                    />
                ) : null;
            break;
        case 'bookRecord': {
            const { recordKind, id, bookId } = dialog;
            const record =
                recordKind === 'comment'
                    ? data.comments.find((x) => x.id === id && x.bookId === bookId)
                    : recordKind === 'sentence'
                      ? data.sentences.find((x) => x.id === id && x.bookId === bookId)
                      : recordKind === 'thought'
                        ? data.thoughts.find((x) => x.id === id && x.bookId === bookId)
                        : recordKind === 'word'
                          ? data.words.find((x) => x.id === id && x.bookId === bookId)
                          : data.readingTracker.find((x) => x.id === id && x.bookId === bookId);
            eyebrow = 'LIBRARY / BOOK NOTES';
            title = record ? '기록 편집' : '책별 기록 추가';
            content = book && (!id || record) && (
                <BookRecordEditor
                    {...actions}
                    book={book}
                    kind={recordKind}
                    record={record}
                    remove={remove}
                />
            );
            break;
        }
        case 'auth':
            eyebrow = 'WORKSPACE / ACCOUNT';
            title = data.user.isGuest ? '내 서재 시작하기' : '내 계정';
            content = <AccountPanel {...actions} user={data.user} />;
            break;
    }
    return (
        <dialog
            ref={panel}
            className={`workspaceModal ${dialog.type === 'auth' || confirm || sync ? 'workspaceModalCompact' : ''} ${dialog.type === 'book' ? 'workspaceModalBookDetail' : ''}`}
            aria-labelledby={titleId}
            aria-describedby={confirm && !sync ? descriptionId : undefined}
            aria-modal='true'
            role={confirm && !sync ? 'alertdialog' : undefined}
            onCancel={(event) => {
                event.preventDefault();
                dismiss();
            }}
            onKeyDown={keepTabInside}
            onPointerDown={(event) => {
                onBackdrop.current = event.target === event.currentTarget;
            }}
            onClick={(event) => {
                if (onBackdrop.current && event.target === event.currentTarget) dismiss();
                onBackdrop.current = false;
            }}>
            <header className='modalHeader'>
                <div>
                    <p className='modalEyebrow'>
                        {sync ? 'WORKSPACE' : confirm ? 'CONFIRM DELETE' : eyebrow}
                    </p>
                    {dialog.type === 'book' && book && !confirm && !sync && (
                        <span className='modalBookStatusBadge' data-status={book.status}>
                            {{ reading: 'Reading', finished: 'Done', planned: 'Wish' }[book.status]}
                        </span>
                    )}
                    <div className='modalBookHeaderTitleRow'>
                        <h2 ref={heading} id={titleId} tabIndex={-1}>
                            {sync ? '서재 다시 불러오기' : (confirm?.title ?? title)}
                        </h2>
                    </div>
                </div>
                <button
                    className='modalClose'
                    type='button'
                    aria-label='대화상자 닫기'
                    disabled={busy || sync?.accountChanged}
                    onClick={dismiss}>
                    <Icon name='close' size={21} />
                </button>
            </header>
            <div className='modalBody' ref={body}>
                {busy && (
                    <p className='modalAnnounce' role='status'>
                        요청을 처리 중이에요.
                    </p>
                )}
                {issues._form && (
                    <p className='modalError' role='alert' tabIndex={-1} data-modal-error>
                        {issues._form}
                    </p>
                )}
                <div className='modalContent' key={route} hidden={!!(confirm || sync)}>
                    {content || <p className='modalEmpty'>책 또는 기록이 더 이상 서재에 없어요.</p>}
                </div>
                {sync ? (
                    <div className='modalActions'>
                        {sync.accountChanged && (
                            <button
                                className='modalButton'
                                type='button'
                                disabled={busy}
                                onClick={() => window.location.reload()}>
                                페이지 새로고침
                            </button>
                        )}
                        <button
                            className='modalButton modalPrimary'
                            type='button'
                            disabled={busy}
                            onClick={() => void retry()}>
                            {busy ? '불러오는 중…' : '다시 불러오기'}
                        </button>
                    </div>
                ) : (
                    confirm && (
                        <>
                            <p id={descriptionId} className='modalHint'>
                                {confirm.description}
                            </p>
                            <div className='modalActions'>
                                <button
                                    className='modalButton'
                                    type='button'
                                    disabled={busy}
                                    data-modal-focus
                                    onClick={dismiss}>
                                    취소
                                </button>
                                <button
                                    className='modalButton modalDanger'
                                    type='button'
                                    disabled={busy}
                                    onClick={() =>
                                        void mutate('DELETE', confirm.path, undefined, confirm.next)
                                    }>
                                    {busy ? '삭제 중…' : '삭제'}
                                </button>
                            </div>
                        </>
                    )
                )}
            </div>
        </dialog>
    );
}
