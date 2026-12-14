import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from './api';
import type { Theme, Workspace } from '../types';

export function useTheme(workspace: Workspace | null) {
    const [theme, setTheme] = useState<Theme>('system');
    const [systemDark, setSystemDark] = useState(
        () => matchMedia('(prefers-color-scheme: dark)').matches,
    );
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const lock = useRef(false);
    const owner = useRef<number>();
    const themeInitialized = useRef(false);
    const transitionTimer = useRef<number>();
    const dark = theme === 'dark' || (theme === 'system' && systemDark);

    useLayoutEffect(() => {
        owner.current = workspace?.user.id;
        setTheme(workspace?.theme ?? 'system');
        setMessage('');
    }, [workspace?.user.id, workspace?.theme]);

    useLayoutEffect(() => {
        const root = document.documentElement;
        const next = dark ? 'dark' : 'light';
        if (root.dataset.theme !== next) {
            if (themeInitialized.current) {
                root.classList.add('theme-transitioning');
                void root.offsetWidth;
                window.clearTimeout(transitionTimer.current);
                transitionTimer.current = window.setTimeout(
                    () => root.classList.remove('theme-transitioning'),
                    1250,
                );
            }
            root.dataset.theme = next;
        }
        root.style.colorScheme = next;
        themeInitialized.current = true;
    }, [dark]);

    useEffect(
        () => () => {
            window.clearTimeout(transitionTimer.current);
            document.documentElement.classList.remove('theme-transitioning');
        },
        [],
    );

    useEffect(() => {
        const query = matchMedia('(prefers-color-scheme: dark)');
        const sync = () => setSystemDark(query.matches);
        sync();
        query.addEventListener('change', sync);
        return () => query.removeEventListener('change', sync);
    }, []);

    async function choose(next: Theme) {
        if (!workspace || lock.current || theme === next) return;
        const account = workspace.user.id;
        const before = theme;
        lock.current = true;
        setBusy(true);
        setTheme(next);
        setMessage('');
        try {
            const res = await api('preferences', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ theme: next }),
            });
            if (!res.ok) throw new Error();
            if (owner.current === account) {
                setMessage(
                    next === 'system'
                        ? '시스템 테마를 적용했어요.'
                        : `${next === 'dark' ? '다크' : '라이트'} 모드를 저장했어요.`,
                );
            }
        } catch {
            if (owner.current === account) {
                setTheme(before);
                setMessage('테마를 저장하지 못했어요. 다시 시도해 주세요.');
            }
        } finally {
            lock.current = false;
            setBusy(false);
        }
    }
    return { theme, dark, busy, choose, message };
}
