/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface Track {
  id: string; // Event ID if Nostr, or UUID if local
  dTag?: string; // NIP-33 addressable identifier for Kind 36787
  eventKind?: number; // Keeps track of 1063 vs 36787
  title: string;
  artist: string;
  albumArtist?: string;
  album: string;
  year?: string; // Release year mapped to/from 'released' tag
  url: string; // Blossom URL or native blob URL
  duration: number; // in seconds
  size: number; // in bytes
  audioSize?: number; // size of audio stream without metadata
  pubkey: string; // Nostr pubkey of publisher
  sha256?: string; // hex sha256 (file integrity key)
  image?: string; // album art URL/placeholder
  fallbackUrls?: string[]; // NIP-94 fallback URLs
  source: 'local' | 'nostr';
  createdAt: number; // timestamp in seconds
  zapsCount: number;
  likesCount: number;
  userLiked?: boolean;
  commentsCount: number;
  genre?: string;
  trackNumber?: string;
  discNumber?: string;
  mime?: string;
  format?: string;
  bitrate?: string;
  deleted?: boolean;
  duplicatesCount?: number;
  seenEventIds?: string[];
  seenPubkeys?: string[];
  likedEventIds?: string[];
  lastPublishReport?: PublishReport;
  lastUploadReport?: UploadReport;
}

export interface Playlist {
  id: string; // Nostr d-tag or local UUID
  title: string;
  description: string;
  image?: string;
  alt?: string;
  trackIds: string[]; // List of track references (36787:<pubkey>:<d-tag>)
  creator: string; // pubkey, npub or "Local User"
  creatorName?: string;
  createdAt: number;
  isPublic: boolean; // boolean if published to Nostr as Kind 34139
  dTag?: string; // standard Nostr identifier for parameterizable replaceable events
  eventId?: string; // the raw nostr event ID of this specific iteration
  deleted?: boolean;
}

export interface NostrProfile {
  pubkey: string;
  npub: string;
  nsec?: string; // if locally entered
  privkey?: string; // raw hex key
  name: string;
  about?: string;
  picture?: string;
  banner?: string;
  lud16?: string;
  outboxRelays?: string[]; // Lightning Address (e.g., wallet@getalby.com) for Zaps
  createdAt?: number; // timestamp of the last metadata update (Kind 0)
  isGuest?: boolean; // flag for auto-generated guest accounts
  lastFetched?: number; // local timestamp when this profile was last checked from network
}

export interface UserStatus {
  pubkey: string;
  content: string;
  type: string; // 'music', 'general', etc.
  link?: string; // a, e, or r tag identifier
  links?: string[]; // All a, r, e, p tags found
  expiration?: number;
  createdAt: number;
}

export interface PublishReport {
  eventId: string;
  results: Array<{
    relay: string;
    status: 'ok' | 'error' | 'timeout' | 'pending';
    message?: string;
  }>;
}

export interface UploadReport {
  url: string;
  server: string;
  sha256: string;
  mirrorResults?: Array<{
    server: string;
    status: 'ok' | 'skipped' | 'failed';
    message?: string;
  }>;
}

export interface Comment {
  id: string;
  pubkey: string;
  authorName: string;
  authorPicture?: string;
  content: string;
  createdAt: number;
}

export interface Zap {
  id: string;
  pubkey: string;
  senderName: string;
  amount: number; // in satoshis!
  comment?: string;
  createdAt: number;
}

export interface NostrRelay {
  url: string;
  connected: boolean;
  status: 'connecting' | 'connected' | 'error' | 'disconnected';
  isTransient?: boolean;
}

export type AudioQualityMode = 'mobile' | 'normal' | 'high';

export interface AudioSettings {
  qualityMode: AudioQualityMode;
  autoMp3Bitrate?: 'off' | 192 | 256 | 320;
}

export interface ConnectionSettings {
  relays: NostrRelay[];
  blossomServers: string[];
  useExtensionIfAvailable: boolean;
  cacheMode?: 'all' | 'library';
  paranoiaMode?: boolean;
  audioSettings?: AudioSettings;
}

export interface CompanionFile {
  id: string;
  file?: File;
  status: 'pending' | 'encoding' | 'hashing' | 'uploading' | 'publishing' | 'success' | 'err';
  progress: number;
  error?: string;
  message?: string;
}

export interface UploadQueueItem {
  id: string;
  file: File;
  companion?: CompanionFile;
  title: string;
  artist: string;
  albumArtist?: string;
  album: string;
  genre: string;
  coverUrl: string;
  trackNumber: string;
  discNumber: string;
  year: string;
  duration: number;
  tagSize?: number;
  status: 'pending' | 'hashing' | 'uploading' | 'publishing' | 'cloning' | 'success' | 'err';
  progress: number;
  error?: string;
  message?: string;
  resultTrack?: Track;
  metadataMatch?: Track;
}

export interface MusicalProfile {
  pubkey: string;
  pinnedTracks: string[]; // List of track references (36787:<pubkey>:<d-tag> or just dTag/ID)
  pinnedAlbums: Array<{ title: string, artist: string }>;
  pinnedArtists: string[];
  pinnedPlaylists: string[]; // List of playlist d-tags
}

export interface AlbumGroup {
  id: string;
  name: string;
  artist: string;
  year?: string;
  image?: string;
  tracks: Track[]; // All versions of all tracks
  bestTracks: Track[]; // Exactly one version of each track, respecting settings
  count: number; // Number of unique songs
  versions: AlbumVersion[];
  availableFormats: string[];
  maxBitrate?: number;
  bestVersion?: Track; // Best track for the "album" overall (e.g. first track's best version)
  pubkeys: string[]; // List of all publishers for this album
  lastUpdated: number; // Max createdAt of any track in the album
  pubkeyLastUpdated: Record<string, number>; // Max createdAt per pubkey for fast profile sorting
}

export interface AlbumVersion {
  id: string; // unique identifier: now just the format (e.g. FLAC)
  format: string;
  tracks: Track[];
  formatSummary: string;
}

export interface TrackGroup {
  title: string;
  artist: string;
  album: string;
  year?: string;
  trackNumber?: string;
  discNumber?: string;
  versions: Track[]; // Different publisher versions of the same logical track
  bestVersion: Track;
}

export interface ActivityTask {
  id: string;
  type: 'import' | 'upload' | 'broadcast';
  label: string;
  progress: number; // 0 to 100
  status: 'pending' | 'working' | 'success' | 'failed';
  message?: string;
}

export interface LiveRoom {
  id: string; // Host pubkey
  host: string; 
  title: string;
  description?: string;
  queue: Track[]; // From Kind 32401
  status: 'PLAYING' | 'PAUSED'; // From Kind 32402
  currentTrackId?: string; // SHA256 or ID from Kind 32402
  position: number; // From Kind 32402
  lastUpdate: number; // Heartbeat timestamp
}

export interface LiveChatMessage {
  id: string;
  pubkey: string;
  content: string;
  createdAt: number;
  roomId: string;
  request?: Track;
}

export type NotificationType = 'chat' | 'playback' | 'task_success' | 'task_failed' | 'info';

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  image?: string;
  timestamp: number;
  duration?: number; // ms to show in UI
  data?: any; // extra info
  silent?: boolean; // If true, only show OS notification, skip UI toast
}
