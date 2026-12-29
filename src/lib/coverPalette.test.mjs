import test from 'node:test';
import assert from 'node:assert/strict';
import { spineFinish, paletteInk, extractCoverPalette, loadCoverPalette } from './coverPalette.ts';

test('finish is stable per record and approximately 70/30 across records', () => {
    const ids = Array.from({ length: 1000 }, (_, i) => i + 1);
    const gradients = ids.filter(id => spineFinish(id) === 'gradient');
    assert.ok(gradients.length > 250 && gradients.length < 350);
    assert.deepEqual([...ids].reverse().map(spineFinish).reverse(), ids.map(spineFinish));
});

test('ink accounts for all gradient stops', () => {
    assert.equal(paletteInk(['#eeeeee', '#dddddd']), '#10232b');
    assert.equal(paletteInk(['#101010', '#222222']), '#ffffff');
});

test('palette extraction uses the crop and handles inaccessible pixels', () => {
    let drawn;
    const pixels = new Uint8ClampedArray([200, 40, 40, 255, 40, 180, 80, 255]);
    globalThis.document = { createElement: () => ({ getContext: () => ({
        drawImage: (...args) => { drawn = args; },
        getImageData: () => ({ data: pixels }),
    }) }) };
    try {
        const image = { naturalWidth: 200, naturalHeight: 400 };
        assert.equal(extractCoverPalette(image, { x: .1, y: .2, width: .5, height: .5 }).length, 2);
        assert.deepEqual(drawn.slice(1, 5), [20, 80, 100, 200]);
        globalThis.document.createElement = () => ({ getContext: () => { throw new Error('CORS'); } });
        assert.deepEqual(extractCoverPalette(image), []);
    } finally { delete globalThis.document; }
});

test('identical image and crop share a failed load', async () => {
    let count = 0;
    globalThis.Image = class {
        constructor() { count++; }
        set src(_) { queueMicrotask(() => this.onerror()); }
    };
    try {
        const first = loadCoverPalette('https://example.test/cover');
        assert.equal(first, loadCoverPalette('https://example.test/cover'));
        assert.deepEqual(await first, []);
        assert.equal(count, 1);
    } finally { delete globalThis.Image; }
});
