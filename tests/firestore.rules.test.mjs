import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import {
    assertFails,
    assertSucceeds,
    initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
    collection,
    deleteDoc,
    deleteField,
    doc,
    getCountFromServer,
    getDoc,
    getDocs,
    orderBy,
    query,
    serverTimestamp,
    setDoc,
    setLogLevel,
    Timestamp,
    updateDoc,
    where,
    writeBatch,
} from 'firebase/firestore';

setLogLevel('error');

const projectId = 'demo-re-cord';
const host = '127.0.0.1';
const port = 8080;
const base = 'users/user-a';
const shelf = base + '/books';
const bookPath = shelf + '/book-a';
const other = 'users/user-b';
const profile = { name: 'Reader', theme: 'dark' };
const book = {
    title: 'Book',
    author: 'Author',
    status: 'planned',
    totalPages: 240,
    design: 1,
    color: '#3E4A87',
    finished: false,
    collect: false,
    favorite: false,
};
const records = [
    [
        bookPath + '/comments/comment',
        { content: 'Note' },
        { content: 'Edited' },
        { content: false },
    ],
    [
        bookPath + '/sentences/sentence',
        { text: 'Quote', category: 'highlight', favorite: false },
        { favorite: true },
        { favorite: 1 },
    ],
    [
        bookPath + '/thoughts/thought',
        { content: 'Thought', date: '2026-11-10' },
        { content: 'Edited' },
        { date: '2026-13-10' },
    ],
    [
        bookPath + '/imageCrops/crop',
        { kind: 'cover', url: 'https://example.test/c.jpg', x: 0, y: 0, width: 1, height: 1 },
        { width: 0.75 },
        { x: 0.5, width: 0.6 },
    ],
    [base + '/words/word', { bookId: 'book-a', word: 'word' }, { meaning: 'Meaning' }, { page: 0 }],
    [
        base + '/readingTracker/activity',
        { bookId: 'book-a', date: '2026-11-10', page: 5 },
        { notes: 'Read' },
        { date: 20261110 },
    ],
];
const create = (db, path, data) =>
    setDoc(doc(db, path), { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
const update = (db, path, data) =>
    updateDoc(doc(db, path), { ...data, updatedAt: serverTimestamp() });
let env, a, b, guest;

before(async () => {
    assert.equal(
        process.env.FIRESTORE_EMULATOR_HOST,
        host + ':' + port,
        'Run npm run test:firestore against the local demo emulator.',
    );
    assert.equal(process.env.GCLOUD_PROJECT, projectId, 'Unexpected emulator project.');
    env = await initializeTestEnvironment({
        projectId,
        firestore: {
            host,
            port,
            rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8'),
        },
    });
    await env.clearFirestore();
    a = env.authenticatedContext('user-a').firestore();
    b = env.authenticatedContext('user-b').firestore();
    guest = env.unauthenticatedContext().firestore();
    const time = Timestamp.fromMillis(1000);
    await env.withSecurityRulesDisabled(async (context) => {
        const db = context.firestore();
        const batch = writeBatch(db);
        const seed = (path, fields) =>
            batch.set(doc(db, path), { ...fields, createdAt: time, updatedAt: time });
        seed(bookPath, { ...book, legacyId: 42 });
        seed(shelf + '/book-b', book);
        seed(other, profile);
        seed(other + '/books/foreign', book);
        batch.set(doc(db, base + '/private/hidden'), { value: true });
        await batch.commit();
    });
});

after(async () => {
    if (!env) return;
    try {
        await env.clearFirestore();
    } finally {
        await env.cleanup();
    }
});

test('owner can create, read and update a profile; outsiders cannot read or write it', async () => {
    await assertSucceeds(create(a, base, profile));
    await assertSucceeds(update(a, base, { theme: 'system' }));
    assert.equal((await assertSucceeds(getDoc(doc(a, base)))).data().theme, 'system');
    await assertFails(update(a, base, { theme: 'unknown' }));
    await assertFails(update(a, base, { uid: 'user-b' }));
    await assertFails(getDoc(doc(a, other)));
    await assertFails(update(a, other, { name: 'Changed' }));
    await assertFails(create(a, 'users/user-c', profile));
    await assertFails(getDoc(doc(guest, base)));
    await assertFails(getDocs(collection(a, 'users')));
    await assertFails(deleteDoc(doc(a, base)));
});

test('owner book CRUD and Library list, foreign and guest book access rejected', async () => {
    await assertSucceeds(create(a, shelf + '/manual', book));
    await assertSucceeds(
        create(a, shelf + '/isbn', {
            ...book,
            isbn: '9781234567890',
            rating: null,
            currentPage: null,
            coverWidthMm: null,
            customCoverUrl: null,
        }),
    );
    await assertSucceeds(update(a, shelf + '/isbn', { format: 'E-book', currentPage: 1 }));
    assert.ok(
        (await assertSucceeds(getDocs(query(collection(a, shelf), orderBy('createdAt'))))).size >=
            4,
    );
    await assertSucceeds(getDoc(doc(a, bookPath)));
    await assertFails(deleteDoc(doc(a, bookPath)));
    for (const actor of [b, guest]) {
        await assertFails(getDoc(doc(actor, bookPath)));
        await assertFails(getDocs(collection(actor, shelf)));
        await assertFails(create(actor, shelf + '/foreign-write', book));
        await assertFails(update(actor, bookPath, { title: 'Changed' }));
        await assertFails(deleteDoc(doc(actor, bookPath)));
    }
});

test('unknown paths and non-authorized deeper paths are denied', async () => {
    await assertFails(getDoc(doc(a, base + '/private/hidden')));
    await assertFails(getDocs(collection(a, base + '/private')));
    await assertFails(create(a, base + '/private/new', profile));
    await assertFails(getDocs(collection(a, bookPath + '/comments/c/private')));
    await assertFails(create(a, bookPath + '/fake/r', { content: 'Not allowed' }));
});

test('required fields, server timestamps and protected book identifiers', async () => {
    const { title, ...missingTitle } = book;
    await assertFails(create(a, shelf + '/missing', missingTitle));
    await assertFails(update(a, bookPath, { title: deleteField() }));
    await assertFails(create(a, shelf + '/legacy', { ...book, legacyId: 43 }));
    await assertFails(update(a, bookPath, { legacyId: 43 }));
    await assertFails(update(a, bookPath, { legacyId: deleteField() }));
    await assertFails(update(a, bookPath, { id: 'another' }));
    await assertFails(update(a, bookPath, { createdAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(a, bookPath), { title }));
    await assertFails(
        setDoc(doc(a, shelf + '/clock'), {
            ...book,
            createdAt: Timestamp.fromMillis(0),
            updatedAt: Timestamp.fromMillis(0),
        }),
    );
    assert.equal((await getDoc(doc(a, bookPath))).data().legacyId, 42);
});

for (const [name, bad] of [
    ['unknown fields', { ownerUid: 'user-a' }],
    ['metadata types', { author: 42 }],
    ['ISBN shape', { isbn: '1234' }],
    ['status enum', { status: 'abandoned' }],
    ['format type', { format: 1 }],
    ['rating range', { rating: 6 }],
    ['total pages range', { totalPages: -1 }],
    ['current page range', { currentPage: 0 }],
    ['cover width range', { coverWidthMm: 1001 }],
    ['cover height range', { coverHeightMm: 2001 }],
    ['spine thickness range', { thicknessMm: 301 }],
    ['dimension source keys', { dimensionSources: { bogus: 'legacy' } }],
    ['dimension source values', { dimensionSources: { thicknessMm: 'unknown' } }],
    ['original image URL type', { coverUrl: 1 }],
    ['original spine URL size', { sideCoverUrl: 'x'.repeat(2001) }],
    ['custom image URL scheme', { customCoverUrl: 'file:///a.jpg' }],
    ['custom spine URL whitespace', { customSideCoverUrl: 'https://example.test/a b' }],
]) {
    test('invalid book create and update: ' + name, async () => {
        await assertFails(create(a, shelf + '/invalid', { ...book, ...bad }));
        await assertFails(update(a, bookPath, bad));
    });
}

test('valid dimensions, sources and image URLs are accepted', async () => {
    await assertSucceeds(
        update(a, bookPath, {
            coverWidthMm: 130,
            coverHeightMm: 198,
            thicknessMm: 25,
            rating: 5,
            dimensionSources: { coverWidthMm: 'yes24', coverHeightMm: 'edition:9781234567890' },
            coverUrl: 'https://example.test/cover.jpg',
            customSideCoverUrl: 'https://example.test/spine.jpg',
        }),
    );
});

for (const [path, fields, changes, invalid] of records) {
    const group = path.split('/').at(-2);
    const parent = path.slice(0, path.lastIndexOf('/'));
    test(group + ': owner CRUD, lists, schema and outsider isolation', async () => {
        await assertSucceeds(create(a, path, fields));
        await assertSucceeds(update(a, path, changes));
        await assertSucceeds(getDoc(doc(a, path)));
        assert.equal((await assertSucceeds(getDocs(collection(a, parent)))).size, 1);
        await assertFails(create(a, path + '-bad', { ...fields, ...invalid }));
        await assertFails(update(a, path, invalid));
        await assertFails(update(a, path, { extra: true }));
        for (const actor of [b, guest]) {
            await assertFails(getDoc(doc(actor, path)));
            await assertFails(getDocs(collection(actor, parent)));
            await assertFails(create(actor, path + '-other', fields));
            await assertFails(update(actor, path, changes));
            await assertFails(deleteDoc(doc(actor, path)));
        }
        await assertSucceeds(deleteDoc(doc(a, path)));
    });

    test(group + ': parent must exist in owner namespace', async () => {
        if (fields.bookId) {
            for (const bookId of ['missing', 'foreign', '../book-a', 42]) {
                await assertFails(create(a, path, { ...fields, bookId }));
            }
        } else {
            await assertFails(create(a, path.replace('/book-a/', '/missing/'), fields));
        }
    });
}

test('crop identity, record references and legacy IDs cannot change', async () => {
    const crop = records[3];
    const activity = records[5];
    await assertSucceeds(create(a, crop[0], crop[1]));
    await assertFails(update(a, crop[0], { kind: 'spine' }));
    await assertFails(update(a, crop[0], { url: 'https://example.test/other.jpg' }));
    await assertSucceeds(create(a, activity[0], activity[1]));
    await assertFails(update(a, activity[0], { bookId: 'book-b' }));
    await assertFails(update(a, activity[0], { legacyEntryId: 123 }));
    await assertSucceeds(deleteDoc(doc(a, crop[0])));
    await assertSucceeds(deleteDoc(doc(a, activity[0])));
});

test('Calendar date range, selected book records and Statistics count', async () => {
    const tracker = base + '/readingTracker';
    await assertSucceeds(create(a, tracker + '/inside', { bookId: 'book-a', date: '2026-11-10' }));
    await assertSucceeds(create(a, tracker + '/outside', { bookId: 'book-b', date: '2026-12-10' }));
    const range = (db) =>
        query(
            collection(db, tracker),
            where('date', '>=', '2026-11-01'),
            where('date', '<', '2026-12-01'),
            orderBy('date'),
        );
    const perBook = query(
        collection(a, tracker),
        where('bookId', '==', 'book-a'),
        orderBy('date', 'desc'),
    );
    assert.equal((await assertSucceeds(getDocs(range(a)))).size, 1);
    assert.equal((await assertSucceeds(getDocs(perBook))).size, 1);
    assert.equal((await assertSucceeds(getCountFromServer(range(a)))).data().count, 1);
    await assertFails(getDocs(range(b)));
    await assertFails(getCountFromServer(range(guest)));
});

test('soft deletion blocks new and updated records; existing records remain readable and removable', async () => {
    for (const [path, fields] of records) await assertSucceeds(create(a, path, fields));
    await assertFails(update(a, bookPath, { deletedAt: Timestamp.fromMillis(0) }));
    await assertFails(update(a, bookPath, { deletedAt: serverTimestamp(), title: 'Others' }));
    await assertSucceeds(update(a, bookPath, { deletedAt: serverTimestamp() }));
    await assertFails(update(a, bookPath, { deletedAt: deleteField() }));
    for (const [path, fields, changes] of records) {
        await assertFails(create(a, path + '-new', fields));
        await assertFails(update(a, path, changes));
        await assertSucceeds(getDoc(doc(a, path)));
        await assertSucceeds(deleteDoc(doc(a, path)));
    }
});

test('a batch cannot delete a book and add a child in the same commit', async () => {
    const target = shelf + '/book-b';
    const batch = writeBatch(a);
    batch.update(doc(a, target), { deletedAt: serverTimestamp(), updatedAt: serverTimestamp() });
    batch.set(doc(a, target + '/comments/race'), {
        content: 'Late',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
    });
    await assertFails(batch.commit());
});
