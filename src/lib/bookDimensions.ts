import type { Book, DimensionField } from '../types';

const fields: DimensionField[] = ['coverWidthMm', 'coverHeightMm', 'thicknessMm'];
const priority: Record<string, number> = { user: 4, yes24: 3, 'national-library': 2, legacy: 0 };
export function editionIsbn(value?: string) {
    const digits = (value ?? '').replace(/[\s-]/g, '').toUpperCase();
    const check13 = (body: string) => (10 - [...body].reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 3 : 1), 0) % 10) % 10;
    if (/^97[89]\d{10}$/.test(digits) && check13(digits.slice(0, 12)) === Number(digits[12])) return digits;
    if (/^\d{9}[\dX]$/.test(digits) && [...digits].reduce((sum, d, i) => sum + (d === 'X' ? 10 : Number(d)) * (10 - i), 0) % 11 === 0) {
        const body = `978${digits.slice(0, 9)}`;
        return body + check13(body);
    }
    return '';
}
export const estimatedDimensions = (book: Pick<Book, 'totalPages'>) => ({
    coverWidthMm: 148,
    coverHeightMm: (book.totalPages || 0) > 600 ? 225 : 210,
    thicknessMm: book.totalPages ? Math.min(65, Math.max(8, Math.round(book.totalPages * .05 + 3))) : 18,
});
const defaults = estimatedDimensions;

// Resolve once across the whole collection, before filtering or considering images.
export function resolveDimensions(books: Book[]) {
    const editions = new Map<string, Book[]>();
    const key = (book: Book) => editionIsbn(book.isbn) || `book:${book.id}`;
    for (const book of books) editions.set(key(book), [...(editions.get(key(book)) ?? []), book]);
    const result = new Map<number, ReturnType<typeof defaults>>();
    for (const group of editions.values()) {
        const resolved = defaults(group[0]);
        for (const field of fields) {
            let best = -1;
            for (const book of group) {
                const value = book[field];
                const source = book.dimensionSources?.[field] ?? 'legacy';
                const rank = source.startsWith('edition:') ? 1 : priority[source] ?? 0;
                if (value && Number.isFinite(value) && rank > best) { resolved[field] = value; best = rank; }
            }
        }
        for (const book of group) result.set(book.id, resolved);
    }
    return result;
}

export const dimensionFields = fields;
const normalizedText = (s: string) => s.toLowerCase().replace(/\s+/g, '').trim();
const baseTitle = (s: string) => normalizedText(s.replace(/리커버|한정판|특별판|일반판|re.?cover|limited edition/gi, '').replace(/[\[\]()（）·:：-]/g, ''));
const binding = (b: Book) => {
    const text = `${b.title} ${b.bookInfo} ${b.description}`;
    const kinds = ['양장', '무선', '문고', '반양장', '개정판'].filter(k => text.includes(k));
    return kinds.sort().join('|');
};
export function editionCandidates(target: Book, books: Book[]) {
    const isbn = editionIsbn(target.isbn);
    if (!isbn) return [];
    return books.filter(b => {
        const other = editionIsbn(b.isbn);
        if (!other || other === isbn || !baseTitle(target.title) || baseTitle(b.title) !== baseTitle(target.title) ||
            !target.author || normalizedText(b.author) !== normalizedText(target.author) ||
            normalizedText(b.translator) !== normalizedText(target.translator) || !target.publisher ||
            normalizedText(b.publisher) !== normalizedText(target.publisher) || !target.totalPages || b.totalPages !== target.totalPages) return false;
        const aBinding = binding(target), bBinding = binding(b);
        if (aBinding && bBinding && aBinding !== bBinding) return false;
        if (fields.some(f => target[f] && b[f] && target[f] !== b[f])) return false;
        return fields.some(f => !target[f] && b[f] && ['user', 'yes24', 'national-library'].includes(b.dimensionSources?.[f] ?? ''));
    });
}

export function shelfScale(dimensions: Iterable<{ coverHeightMm: number }>, availableHeight: number) {
    const maximum = Math.max(210, ...Array.from(dimensions, d => d.coverHeightMm));
    return Math.max(0, Math.min(230 / 210 * .78, availableHeight / maximum));
}

// Image resolution and crop coordinates never determine the physical slot.
export function shelfBookSize(dimensions: ReturnType<typeof defaults>, scale: number) {
    return {
        height: dimensions.coverHeightMm * scale,
        width: dimensions.thicknessMm * scale,
        coverWidth: dimensions.coverWidthMm * scale,
    };
}

export function shelfRows<T extends { id: number }>(books: T[], widths: Map<number, number>, available: number, gap: number): T[][] {
    const rows: T[][] = [[]];
    let used = 0;
    for (const book of books) {
        const width = widths.get(book.id) ?? 0;
        if (rows[rows.length - 1].length && used + gap + width > available) { rows.push([]); used = 0; }
        const row = rows[rows.length - 1];
        used += (row.length ? gap : 0) + width;
        row.push(book);
    }
    return rows;
}
