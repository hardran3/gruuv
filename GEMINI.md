# Project Mandates (GEMINI.md)

## Foundational Architecture Rules

### 1. High-Performance Scanning and Ingestion
All modifications to scanning (Nostr) and ingestion (React) MUST adhere to the [SCANNING_SPEC.md](./SCANNING_SPEC.md).

**CRITICAL MANDATES**:
- NEVER remove the **50ms yield** between scan batches. This prevents CPU exhaustion and UI lockup.
- NEVER process ingestion buffers in small chunks (e.g. 1000 at a time). **Always process the entire buffer in one tick** to minimize Map rebuilding overhead.
- ALWAYS rebuild deduplication Maps from scratch during merges. Do not use complex persistent indexing for the main library.
- NEVER use `useDeferredValue` for the tracks array; it creates severe performance regressions in large libraries.

### 2. Database Integrity
- ALWAYS use **sequential sub-batching** (chunks of 50) for large IndexedDB writes to prevent "Out of Memory 30" errors.
- NEVER yield the event loop (`setTimeout`, `sleep`) inside an active transaction.

### 3. Strict Filtering
- Only discover tracks tagged with `gruuv` or `grooveblossom`. Do NOT expand to generic 'music' or 'audio' tags.
- Kind 36787 tracks MUST have the application tags to be included.

### 4. Code Quality and Maintainability
- **No Quick Hacks**: Always solve bugs at their root cause. Avoid temporary hotfixes, surface-level workarounds, or UI-level filtering of bad data. Data must be sanitized at boundaries, and logic must be correct.
- **Keep Files & Functions Small**: Break down large, complex hooks (like `useUpload.ts`) and files. Extract standalone business logic, network requests, and helper functions into separate utility modules or smaller hooks. Long functions must be refactored into smaller, well-scoped sub-functions.
- **Minimize & Deduplicate**: Actively look to eliminate code duplication. Share common hooks, components, helper functions, and types rather than duplicating logic.
- **Design for the Future**: Avoid tight coupling and brittle assumptions. Build modular, clean APIs that are easy to refactor, test, and expand as the application grows.

---
*These rules are absolute. Any deviation will lead to performance degradation, data corruption, browser crashes, or technical debt.*
