import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDimensions, shelfRows, shelfScale, editionCandidates } from './bookDimensions.ts';
import { fitCrop, resizeFitted } from './imageCrop.ts';
import { slotGeometry, requiredOffset, packShelf } from './shelfPlacement.ts';

test('same edition shares dimensions independently of images and crops', () => {
    const books = [
        { id: 1, isbn: '9780306406157', coverHeightMm: 220, thicknessMm: 20, dimensionSources: { coverHeightMm: 'yes24' }, sideCoverUrl: 'a' },
        { id: 2, isbn: '0-306-40615-2', coverHeightMm: 230, dimensionSources: { coverHeightMm: 'user' }, sideCoverCrops: { b: {} } },
        { id: 3, isbn: '9788937460449', coverHeightMm: 200, thicknessMm: 12 },
    ];
    const dims = resolveDimensions(books);
    assert.deepEqual(dims.get(1), dims.get(2));
    assert.equal(dims.get(1).coverHeightMm, 230);
    assert.equal(dims.get(1).thicknessMm, 20);
    assert.equal(dims.get(3).coverHeightMm, 200);
});

test('edition suggestions require matching metadata and never replace known dimensions', () => {
    const base = { title: 'Book', author: 'A', translator: 'T', publisher: 'P', totalPages: 200,
        bookInfo: '', description: '', coverWidthMm: null, coverHeightMm: null, thicknessMm: null };
    const target = { ...base, id: 1, isbn: '9780306406157' };
    const source = { ...base, id: 2, isbn: '9788937460449', coverWidthMm: 150,
        dimensionSources: { coverWidthMm: 'yes24' } };
    assert.equal(editionCandidates(target, [source]).length, 1);
    assert.equal(editionCandidates(target, [{ ...source, publisher: 'Other' }]).length, 0);
    assert.equal(editionCandidates({ ...target, coverWidthMm: 140 }, [source]).length, 0);
});

test('fit crop and resizing preserve normalized aspect and image bounds', () => {
    const crop = fitCrop({ x: 0, y: 0, width: 1, height: 1 }, .2);
    assert.equal(crop.width / crop.height, .2);
    const resized = resizeFitted(crop, 'se', 2, 2, .2);
    assert.ok(Math.abs(resized.width / resized.height - .2) < 1e-9);
    assert.ok(resized.x + resized.width <= 1 && resized.y + resized.height <= 1);
});

test('shelf placement packs upright and leaning faces against the same baseline', () => {
    const straight = slotGeometry(20, 170, false), tilted = slotGeometry(20, 170, true);
    assert.equal(straight.polygon[0].y, 0);
    assert.equal(tilted.polygon[0].y, 0);
    assert.equal(requiredOffset(straight, straight), 20);
    assert.ok(requiredOffset(tilted, tilted) < tilted.width);
    const rows = packShelf([tilted, tilted], s => s, 55, 1);
    assert.equal(rows.length, 1);
    assert.ok(rows[1] === undefined);
    assert.ok(rows[0][1].x + tilted.width <= 55);
    assert.equal(packShelf([straight, straight], s => s, 40, 1).length, 2);
});

test('common scale fits height and rows wrap without compressing books', () => {
    const scale = shelfScale([{ coverHeightMm: 300 }, { coverHeightMm: 200 }], 180);
    assert.equal(scale, .6);
    const books = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const rows = shelfRows(books, new Map([[1, 40], [2, 40], [3, 30]]), 82, 2);
    assert.deepEqual(rows.map(row => row.map(b => b.id)), [[1, 2], [3]]);
});
