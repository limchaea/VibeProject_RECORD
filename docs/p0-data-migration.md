# P0 data model and migration notes

This document maps the current SQLite workspace to the approved RE:CORD. P0 model.
It is a migration plan only: no user data is copied, transformed, or deleted by this change.

## Target Firestore paths

```text
users/{firebaseUid}
  books/{bookId}
    comments/{commentId}
    sentences/{sentenceId}
    thoughts/{thoughtId}
  words/{wordId}
  readingTracker/{recordId}
```

`firestore.rules` restricts every listed path to the authenticated Firebase UID that owns it.
The Firebase client SDK and rules still need to be configured in the Firebase project before
these paths can be used.

## Current-to-target mapping

| Current SQLite field | Target | Notes |
| --- | --- | --- |
| `users.id` | `users/{firebaseUid}` | Integer IDs cannot become Firebase UIDs automatically. A verified account mapping is required. |
| `books.title`, `author`, `publisher`, `genre`, `isbn`, `description` | `books/{bookId}` | Preserve source values; normalize `author` to `authors` only after confirming consumers. |
| `books.total_pages` | `books.totalPages` | Preserve zero when unknown. |
| `books.status` | `books.status` | `reading` and `finished` map directly. `planned` cannot distinguish `Wish` from `Up Next`; decide before migration. |
| `books.color`, `design` | temporary presentation fields | Keep until the existing shelf UI no longer depends on them. |
| `entries.kind == 'quote'` | `books/{bookId}/sentences/{id}` | `text` becomes sentence text, `page` stays optional. Category/favorite have no legacy value. |
| `entries.kind == 'thought'` | `books/{bookId}/thoughts/{id}` | Existing rows do not say whether a thought belongs to a sentence or to the whole book; preserve as book thoughts unless reviewed. |
| `entries.kind == 'session'` | `users/{uid}/readingTracker/{id}` | Preserve `date`, `page`, `text`, `place`, `weather`, `music`, and `mood`. The existing `music` field is a single string. |
| `entries.created_at` | target `createdAt` | Preserve timestamp and stable legacy ID in migration metadata. |
| `entries.is_demo` | target migration metadata | Keep demo records distinguishable from user-created records. |

## Model gaps to settle during implementation

- No current fields or tables represent translators, series, publication date, language, format,
  collection/favorite flags, rating, or current page. Current page should be derived from the
  latest tracker page unless a verified use case requires a separate value.
- Book-level comment, sentence-linked thoughts, book thoughts, and words are separate concepts
  in the new plan; the current generic `entries` table cannot represent all their relationships.
- The provided specification describes the Notion workflow but does not include a Notion export
  or exact source-property names. Confirm these before importing Notion data.
- Preserve original SQLite data and keep the current API available until a migration has been
  reviewed and verified. Do not auto-copy guest/demo records into a signed-in Firebase account.

## Next implementation steps

1. Install the Firebase JavaScript SDK and initialize Auth/Firestore from `VITE_FIREBASE_*`.
2. Add Firebase Authentication while retaining the current SQLite path until configuration is supplied.
3. Implement a user-scoped Firestore repository and the P0 book, comment, sentence, thought, and word flows.
4. Add an explicit, reviewable import for existing SQLite data after UID mapping and status choices are confirmed.
