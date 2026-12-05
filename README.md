# gruuv

A decentralized music sharing, social discovery, and curation client powered by [Nostr](https://nostr.com/) and [Blossom](https://github.com/hzrd149/blossom) file servers.

## Features

- **Decentralized Music Library & Discovery**
  - Discover tracks published on Nostr (`Kind 36787` addressable music tracks and `Kind 1063` NIP-94 file metadata) tagged for the `gruuv` / `grooveblossom` ecosystem.
  - Browse grouped **Albums** (including multi-format/version grouping such as FLAC and MP3), **Artists**, and public or personal **Playlists** (`Kind 34139`).
  - Pin favorite tracks, albums, artists, and playlists to your musical profile.
- **Audio Upload & Blossom Mirroring**
  - Drag-and-drop upload queue with automatic client-side audio tag parsing (`jsmediatags` for ID3v1, ID3v2, MP4, FLAC) and Web Worker SHA-256 hashing.
  - SHA-256 deduplication against existing library tracks.
  - Multi-server Blossom upload and mirroring using BUD-01/BUD-02 authorization (`Kind 24242`), with relay publish verification reports.
- **Nostr Identity & Custom Connections**
  - Sign in with a NIP-07 browser extension (e.g., Alby), restore or generate a local keypair (`nsec`/`npub`), or browse immediately with a local guest profile.
  - Manage Nostr relays and Blossom storage servers in **Settings**, with support for NIP-65 (`Kind 10002`) relay lists and `Kind 10063` Blossom server lists.
- **Social Feed & Live Listening Rooms**
  - Real-time "Now Playing" status updates via NIP-38 (`Kind 30315`), plus track likes, comments, and Lightning zaps (`lud16`).
  - Host or join live listening rooms with synchronized queue/playback state (`Kind 32401` / `32402`), live chat, and track requests.
- **Persistent Audio Player & Offline-Friendly Caching**
  - Continuous playback bar with queue management, drag/reorder, repeat/shuffle, save-queue-as-playlist, and configurable audio quality modes (`mobile`, `normal`, `high`).
  - Local IndexedDB caching (`GrooveNostrDB`) for fast startup and large-library browsing, plus PWA support (`manifest.json` and service worker).

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4
- **Protocol & Crypto:** `nostr-tools`, `js-sha256`, `jsmediatags`
- **UI & Motion:** `lucide-react`, `motion`
- **Storage & Background Processing:** IndexedDB, Web Workers, Service Worker (PWA)

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v18+ recommended)
- npm

### Installation & Local Development

1. Install dependencies:
   ```bash
   npm install
   ```

2. (Optional) Copy `.env.example` to `.env` if configuring environment variables for your hosting setup:
   ```bash
   cp .env.example .env
   ```

3. Start the development server (runs on `http://localhost:3000`):
   ```bash
   npm run dev
   ```

### Available Scripts

| Script | Description |
| :--- | :--- |
| `npm run dev` | Start the Vite development server on port `3000` |
| `npm run build` | Build the production bundle into `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run TypeScript type-checking (`tsc --noEmit`) |
| `npm run clean` | Remove build artifacts (`dist`, `server.js`) |

## Nostr Event Kinds Used

| Kind | Purpose |
| :--- | :--- |
| `36787` | Addressable Music Track (NIP-33) |
| `34139` | Music Playlist |
| `30315` | Now Playing User Status (NIP-38) |
| `1063` | File Metadata (NIP-94) |
| `24242` | Blossom Authorization (BUD-01 / BUD-02) |
| `10002` | Relay List Metadata (NIP-65) |
| `10063` | Blossom Server List |
| `32401` / `32402` | Live Listening Room Queue & Playback State |
| `5` | Event Deletion (NIP-09) |

## Project Structure

```text
├── index.html              # App entry HTML, PWA meta tags, jsmediatags CDN
├── public/                 # Fonts, icons, PWA manifest, and service worker (sw.js)
├── src/
│   ├── App.tsx             # Root application shell and view orchestration
│   ├── types.ts            # Core TypeScript interfaces (Track, Playlist, LiveRoom, etc.)
│   ├── components/         # UI views, player, modals, library tabs, and upload components
│   ├── hooks/              # Audio engine, Nostr store, identity, navigation, and upload hooks
│   ├── utils/              # IndexedDB persistence, grouping, Nostr client, and Blossom helpers
│   └── workers/            # Web Worker for upload/hash processing
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## License

Apache-2.0 (see source file SPDX headers).
