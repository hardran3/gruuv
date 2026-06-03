# Scanning and Ingestion Architecture Specification

This document defines the "Gold Standard" for Gruuv's scanning and ingestion logic. Any changes to these core parameters or algorithms MUST be verified against this specification to prevent performance regressions or data integrity loss.

## 1. Nostr Scanning Parameters (`src/utils/nostr.ts`)

These settings are optimized for high-speed discovery without saturating the browser's main thread or triggering rate-limits on relays.

| Parameter | Value | Rationale |
| :--- | :--- | :--- |
| **Batch Size** | 250 | Maximizes per-request throughput. |
| **Relay Concurrency** | 4 | Balances network speed with browser stability. |
| **Batch Yield** | 50ms | **CRITICAL**: Prevents UI freeze and fan spinning by yielding to the event loop. |
| **Search Filter** | `['gruuv', 'grooveblossom']` | **STRICT**: Do not expand to generic 'music' tags to avoid library clutter. |
| **Discovery Logic** | Exhaustive Backward | Must continue until `batchCount === 0` or `oldestInBatch` matches `currentUntil`. |

## 2. UI Ingestion Pipeline (`src/App.tsx`)

The ingestion loop must handle thousands of events per second during active scans.

### Core Mandates:
1.  **Process Whole Buffer**: Every interval tick (1000ms), the **entire** `pendingTracksRef` buffer must be processed in a single `mergeTrackBatches` call. 
    - *Why*: Chunking ingestion (e.g., 1000 at a time) is a **de-optimization**. It forces the CPU to rebuild internal library Maps many times per second. Rebuilding once for 10k tracks is faster than rebuilding 10 times for 1k tracks.
2.  **$O(N)$ Map Rebuilding**: Rebuild deduplication Maps (ID, SHA256, NIP-33) from scratch inside every merge call.
    - *Why*: Persistent Map indices are fragile and prone to corruption during large prepends. $O(N)$ rebuild is safe and takes <10ms for up to 50k tracks.
3.  **Throttled Stats**: Header stats must be derived from the single source of truth (the `tracks` array).
4.  **No `useDeferredValue`**: Do not use `useDeferredValue` for the tracks array. The overhead of deferred rendering with 10k+ items creates significant lag and ghost re-renders.

## 3. Database Persistence (`src/utils/db.ts`)

To prevent "Out of Memory 30" (OOM) errors during massive scans:

1.  **Sequential Sub-Batching**: Split large saves into chunks of 50.
2.  **No Yields Mid-Transaction**: Never use `setTimeout` or `await sleep()` inside an active IndexedDB transaction. Doing so allows the browser to auto-commit/close the transaction, leading to "object no longer usable" errors.
3.  **Atomic Transactions**: Use one transaction per track batch for maximum write throughput.

## 4. Merging and Data Integrity

### Deduplication Rules:
1.  **SHA256 Match**: Highest priority. Identifies exact file duplicates.
2.  **Identity (NIP-33)**: Match by `36787:pubkey:dTag`. Essential for track updates/clones.
3.  **ID Match**: Fallback for non-addressable events.

### Safety Pass:
Always include a final `.filter()` pass at the end of merging to guarantee unique `id` keys. This prevents React "duplicate key" crashes that break the UI completely.
