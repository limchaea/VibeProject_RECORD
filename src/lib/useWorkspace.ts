import { useState, useEffect, useCallback, useRef } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { api } from './api';
import { firebaseAuth } from './firebaseAuth';
import type { Workspace } from '../types';

async function fetchWorkspace(): Promise<Workspace> {
    const response = await api('workspace', { cache: 'no-store' });
    if (!response.ok) {
        const detail = await response.json().catch(() => null);
        throw new Error(typeof detail?.detail === 'string' ? detail.detail : '서재를 불러오지 못했어요.');
    }
    const result = await response.json();
    if (!Array.isArray(result.books) || !result.user)
        throw new Error('서재 정보를 다시 불러와 주세요.');
    return result;
}

export function useWorkspace() {
    const [data, setData] = useState<Workspace | null>(null);
    const [error, setError] = useState('');
    const generation = useRef(0);
    const connectedUid = useRef<string>();
    const refresh = useCallback(async () => {
        const current = ++generation.current;
        try {
            const uid = firebaseAuth?.currentUser?.uid;
            if (uid && connectedUid.current !== uid) {
                const session = await api('auth/firebase/session', { method: 'POST' });
                if (!session.ok) {
                    const detail = await session.json().catch(() => null);
                    throw new Error(detail?.detail || '계정을 연결하지 못했어요.');
                }
                if (firebaseAuth?.currentUser?.uid === uid) connectedUid.current = uid;
            }
            const result = await fetchWorkspace();
            if (current === generation.current && uid === firebaseAuth?.currentUser?.uid) {
                setData(result);
                setError('');
            }
        } catch (err) {
            if (current === generation.current)
                setError(err instanceof Error ? err.message : '서재에 연결할 수 없어요.');
            throw err;
        }
    }, []);
    useEffect(() => {
        let active = true;
        const load = () => {
            if (!active) return;
            ++generation.current;
            connectedUid.current = undefined;
            setData(null);
            setError('');
            void refresh().catch(() => {});
        };
        const unsubscribe = firebaseAuth ? onAuthStateChanged(firebaseAuth, load) : undefined;
        if (!firebaseAuth) load();
        return () => {
            active = false;
            ++generation.current;
            unsubscribe?.();
        };
    }, [refresh]);
    return { data, refresh, error };
}
