'use client';
import { useState, useEffect, useCallback } from 'react';
import { api } from './api';
import type { Workspace } from '../types';

let firstRequest: Promise<Workspace> | undefined;
async function fetchWorkspace(): Promise<Workspace> {
    const response = await api('workspace', { cache: 'no-store' });
    if (!response.ok) throw new Error('서재를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.');
    const result = await response.json();
    if (!Array.isArray(result.books) || !result.user)
        throw new Error('서재 정보를 다시 불러와 주세요.');
    return result;
}
export function useWorkspace() {
    const [data, setData] = useState<Workspace | null>(null);
    const [error, setError] = useState('');
    const refresh = useCallback(async () => {
        try {
            setData(await fetchWorkspace());
            setError('');
        } catch (err) {
            setError(err instanceof Error ? err.message : '서재에 연결할 수 없어요.');
            throw err;
        }
    }, []);
    useEffect(() => {
        let mounted = true;
        firstRequest ??= fetchWorkspace();
        firstRequest
            .then((d) => {
                if (mounted) setData(d);
            })
            .catch(() => {
                if (mounted) setError('서재를 불러오지 못했어요. 다시 시도해 주세요.');
            })
            .finally(() => {
                firstRequest = undefined;
            });
        return () => {
            mounted = false;
        };
    }, []);
    return { data, refresh, error };
}
