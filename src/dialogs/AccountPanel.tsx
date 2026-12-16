import { useState } from 'react';
import type { FormEvent } from 'react';
import Icon from '../components/Icon';
import type { Workspace } from '../types';
import { controlIssues, formValues, TextField } from './shared';
import type { ActionProps } from './shared';

export default function AccountPanel({
    user,
    busy,
    issues,
    fail,
    navigate,
    mutate,
}: ActionProps & { user: Workspace['user'] }) {
    const [signup, setSignup] = useState(false);
    const action = signup ? '회원가입' : '로그인';

    if (!user.isGuest)
        return (
            <>
                <div className='modalAccountCard'>
                    <span className='modalAccountIcon'>
                        <Icon name='user' size={23} />
                    </span>
                    <div>
                        <strong>{user.name}</strong>
                        <p>{user.email}</p>
                    </div>
                </div>
                <p className='modalHint'>로그아웃해도 책과 기록은 계정에 보관돼요.</p>
                <div className='modalActions'>
                    <button
                        className='modalButton'
                        type='button'
                        disabled={busy}
                        onClick={() => navigate(null)}>
                        Close
                    </button>
                    <button
                        className='modalButton modalPrimary'
                        type='button'
                        disabled={busy}
                        onClick={() => void mutate('POST', 'auth/logout')}>
                        <Icon name='logout' size={16} />
                        {busy ? '로그아웃 중…' : '로그아웃'}
                    </button>
                </div>
            </>
        );

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const read = formValues(event.currentTarget);
        const email = read('email').trim();
        const password = read('password');
        const errors = controlIssues(event.currentTarget);
        if (!/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email))
            errors.email = '올바른 이메일 주소를 입력해 주세요.';
        if (!password) errors.password = '비밀번호를 입력해 주세요.';
        else if (signup && [...password].length < 8)
            errors.password = '비밀번호는 8자 이상이어야 해요.';
        if (Object.keys(errors).length) return fail(errors);
        const body = signup
            ? { email, password, name: read('name').trim() || null }
            : { email, password };
        void mutate('POST', signup ? 'auth/signup' : 'auth/login', body);
    }

    return (
        <>
            <p className='modalHint'>
                계정으로 로그인하면 개인 서재를 다시 열 수 있어요. 게스트 서재의 책과 기록은
                계정으로 옮겨지지 않아요.
            </p>
            <div className='modalSegments' role='group' aria-label='계정 작업 선택'>
                {[false, true].map((option) => (
                    <button
                        key={String(option)}
                        type='button'
                        aria-pressed={option === signup}
                        disabled={busy}
                        onClick={() => {
                            if (option !== signup) {
                                setSignup(option);
                                fail({});
                            }
                        }}>
                        {option ? '회원가입' : '로그인'}
                    </button>
                ))}
            </div>
            <form onSubmit={submit} noValidate>
                <fieldset className='modalFields' disabled={busy}>
                    <TextField
                        label='이메일'
                        name='email'
                        issues={issues}
                        type='email'
                        autoComplete='email'
                        maxLength={254}
                        required
                        focus
                    />
                    {signup && (
                        <TextField
                            label='이름 (선택)'
                            name='name'
                            issues={issues}
                            autoComplete='nickname'
                            maxLength={80}
                        />
                    )}
                    <TextField
                        key={action}
                        label='비밀번호'
                        name='password'
                        issues={issues}
                        type='password'
                        required
                        maxLength={256}
                        autoComplete={signup ? 'new-password' : 'current-password'}
                        placeholder={signup ? '8자 이상' : undefined}
                    />
                    <div className='modalActions'>
                        <button
                            className='modalButton'
                            type='button'
                            onClick={() => navigate(null)}>
                            취소
                        </button>
                        <button className='modalButton modalPrimary' type='submit'>
                            {busy ? `${action} 중…` : action}
                        </button>
                    </div>
                </fieldset>
            </form>
        </>
    );
}
