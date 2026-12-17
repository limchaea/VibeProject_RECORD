export type ReadingStatus = 'reading' | 'finished' | 'planned';
export type Theme = 'light' | 'dark' | 'system';
export interface ImageCrop { x: number; y: number; width: number; height: number }
export type ImageCrops = Record<string, ImageCrop>;
export type DimensionField = 'coverWidthMm' | 'coverHeightMm' | 'thicknessMm';
export type DimensionSources = Partial<Record<DimensionField, 'user' | 'yes24' | 'national-library' | 'legacy' | `edition:${string}`>>;
export interface Book {
    id: number;
    title: string;
    author: string;
    publisher: string;
    category: string;
    genre: string;
    status: ReadingStatus;
    totalPages: number;
    description: string;
    design: number;
    color?: string;
    createdAt: string;
    isbn?: string;
    translator: string;
    publicationDate: string;
    series: string;
    language: string;
    bookInfo: string;
    format: string;
    year: number | null;
    currentPage: number | null;
    startDate: string;
    endDate: string;
    rating: number | null;
    finished: boolean;
    collect: boolean;
    favorite: boolean;
    url: string;
    playlistUrl: string;
    coverUrl: string;
    sideCoverUrl: string;
    customCoverUrl?: string;
    customSideCoverUrl?: string;
    coverCrops?: ImageCrops;
    sideCoverCrops?: ImageCrops;
    coverWidthMm?: number | null;
    coverHeightMm?: number | null;
    thicknessMm?: number | null;
    dimensionSources?: DimensionSources;
}
export interface Entry {
    id: number;
    bookId: number;
    kind: 'session' | 'quote' | 'thought';
    date: string;
    text: string;
    page: number | null;
    place: string;
    weather: string;
    music: string;
    mood: string;
    createdAt: string;
}
export interface BookComment {
    id: number;
    bookId: number;
    content: string;
    createdAt: string;
    updatedAt: string;
}
export interface Sentence {
    id: number;
    bookId: number;
    page: number | null;
    text: string;
    thoughts: string;
    category: 'highlight' | 'favorite';
    favorite: boolean;
    legacyEntryId: number | null;
    createdAt: string;
    updatedAt: string;
}
export interface BookThought {
    id: number;
    bookId: number;
    content: string;
    legacyEntryId: number | null;
    createdAt: string;
    updatedAt: string;
}
export interface Word {
    id: number;
    bookId: number;
    word: string;
    meaning: string;
    page: number | null;
    sentence: string;
    createdAt: string;
    updatedAt: string;
}
export interface ReadingTracker extends Pick<Entry, 'place' | 'weather' | 'music' | 'mood'> {
    id: number;
    bookId: number;
    date: string;
    title: string;
    page: number | null;
    notes: string;
    legacyEntryId: number | null;
    createdAt: string;
    updatedAt: string;
}
export interface Workspace {
    user: { id: number; name: string; email: string; isGuest: boolean; firebaseUid?: string | null };
    books: Book[];
    entries: Entry[];
    comments: BookComment[];
    sentences: Sentence[];
    thoughts: BookThought[];
    words: Word[];
    readingTracker: ReadingTracker[];
    theme: Theme;
}
export type Dialog =
    | null
    | { type: 'book'; id: number }
    | { type: 'bookForm'; id?: number }
    | { type: 'entry'; bookId?: number; id?: number; kind?: Entry['kind'] }
    | {
          type: 'bookRecord';
          bookId: number;
          recordKind: 'comment' | 'sentence' | 'thought' | 'word' | 'tracker';
          id?: number;
      }
    | { type: 'auth' };
export const sectionLabels = {
    home: 'Home',
    library: 'Library',
    records: 'Records',
    archive: 'Archive',
    calendar: 'Calendar',
    statistics: 'Statistics',
} as const;
export type Section = keyof typeof sectionLabels;
export const statusLabels: Record<ReadingStatus, string> = {
    reading: 'Reading',
    finished: 'Done',
    planned: 'Wish',
};
export const kindLabels: Record<Entry['kind'], string> = {
    session: 'Reading Session',
    quote: 'Quote',
    thought: 'Thought',
};
