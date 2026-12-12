export type ReadingStatus = 'reading' | 'finished' | 'planned'
export type Theme = 'light' | 'dark' | 'system'
export interface Book {
  id: number
  title: string
  author: string
  publisher: string
  genre: string
  status: ReadingStatus
  totalPages: number
  description: string
  color: string
  design: number
  createdAt: string
  isbn?: string
}
export interface Entry {
  id: number
  bookId: number
  kind: 'session' | 'quote' | 'thought'
  date: string
  text: string
  page: number | null
  place: string
  weather: string
  music: string
  mood: string
  createdAt: string
}
export interface Workspace {
  user: {id: number; name: string; email: string; isGuest: boolean}
  books: Book[]
  entries: Entry[]
  theme: Theme
}
export type Dialog = null | {type: 'book'; id: number} | {type: 'bookForm'; id?: number}
  | {type: 'entry'; bookId?: number; id?: number; kind?: Entry['kind']} | {type: 'auth'}
export const sectionLabels = {home:'Home', library:'Library', records:'Records', archive:'Archive', statistics:'Statistics'} as const
export type Section = keyof typeof sectionLabels
export const statusLabels: Record<ReadingStatus, string> = {
  reading: '읽는 중', finished: '완독', planned: '읽을 책',
}
export const kindLabels: Record<Entry['kind'], string> = {
  session: '독서 세션', quote: '문장', thought: '생각',
}
