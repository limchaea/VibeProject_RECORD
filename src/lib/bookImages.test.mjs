import test from 'node:test';
import assert from 'node:assert/strict';
import { isKnownSpinePlaceholder } from './bookImages.ts';

test('YES24 spine placeholders are identified by content, not dimensions alone', async () => {
    const fetchBefore = globalThis.fetch;
    const cryptoBefore = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    let calls = 0;
    let hash = '3bc59d18c1dc61bc6c4d1358f8d4d61bfebf438a006b149341f183619213d680';
    globalThis.fetch = async () => { calls++; return { ok: true, arrayBuffer: async () => new ArrayBuffer(1) }; };
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { subtle: {
        digest: async () => Uint8Array.from(hash.match(/../g), h => parseInt(h, 16)).buffer,
    } } });
    try {
        const base = 'https://image.yes24.com/goods/';
        assert.equal(await isKnownSpinePlaceholder(base + '1/SIDE/XL', 280, 400), true);
        assert.equal(await isKnownSpinePlaceholder(base + '1/SIDE/XL', 280, 400), true);
        hash = '0'.repeat(64);
        assert.equal(await isKnownSpinePlaceholder(base + '2/SIDE/XL', 280, 400), false);
        assert.equal(await isKnownSpinePlaceholder('https://example.com/goods/3/SIDE/XL', 280, 400), false);
        assert.equal(await isKnownSpinePlaceholder(base + '4/SIDE/XL', 100, 400), false);
        assert.equal(calls, 2);
    } finally {
        globalThis.fetch = fetchBefore;
        if (cryptoBefore) Object.defineProperty(globalThis, 'crypto', cryptoBefore);
        else delete globalThis.crypto;
    }
});

test('a failed cross-origin check does not reject a usable image', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error('CORS'); };
    try {
        assert.equal(await isKnownSpinePlaceholder('https://image.yes24.com/goods/5/SIDE/L', 280, 400), false);
    } finally { globalThis.fetch = original; }
});
