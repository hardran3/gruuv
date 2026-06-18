/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Track, AudioSettings } from '../types';
import { sanitizeArtworkUrl } from './nostr/constants';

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

/**
 * Groups tracks into logical albums using a hierarchy:
 * 1. Title + AlbumArtist
 * 2. Title + Artist
 * 3. Fallback: 2/3 match rule on (Title, Year, Image URL).
 */
export function groupTracksIntoAlbums(tracks: Track[], settings?: AudioSettings, userPubkey?: string, existingAlbums?: AlbumGroup[]): AlbumGroup[] {
  const groups: AlbumGroup[] = existingAlbums ? [...existingAlbums] : [];
  const activeTracks = tracks.filter(t => !t.deleted);

  // Optimization: Use Maps for O(1) lookups instead of nested find()
  const titleAlbumArtistMap = new Map<string, AlbumGroup>();
  const titleArtistMap = new Map<string, AlbumGroup>();
  const titleImageMap = new Map<string, AlbumGroup>();
  const titleYearMap = new Map<string, AlbumGroup>();
  const titleMap = new Map<string, AlbumGroup>();

  const genericTitles = new Set(['greatest hits', 'live', 'best of', 'unknown album', 'single', 'ep', 'remixes', 'deluxe edition', 'special edition', 'greatest hits vol. 1', 'greatest hits vol. 2', '']);

  // If we have existing albums, populate the maps first
  if (existingAlbums) {
    groups.forEach(album => {
      const titleKey = (album.name || '').toLowerCase().trim();
      const artistKey = (album.artist || '').toLowerCase().trim();
      const imageKey = (album.image || '').toLowerCase().trim();
      const yearKey = (album.year || '').toLowerCase().trim();
      
      const taaKey = `${titleKey}|${artistKey}`;
      const tiKey = `${titleKey}|${imageKey}`;
      const tyKey = `${titleKey}|${yearKey}`;
      
      if (artistKey) titleAlbumArtistMap.set(taaKey, album);
      if (artistKey) titleArtistMap.set(taaKey, album); // Simplified fallback
      if (imageKey) titleImageMap.set(tiKey, album);
      if (!genericTitles.has(titleKey)) {
        if (yearKey) titleYearMap.set(tyKey, album);
        titleMap.set(titleKey, album);
      }
    });
  }

  const dirtyAlbums = new Set<AlbumGroup>();

  activeTracks.forEach(track => {
    const title = (track.album || 'Unknown Album').trim();
    const year = (track.year || '').trim();
    const image = (track.image || '').trim();
    const albumArtist = (track.albumArtist || '').trim();
    const artist = (track.artist || '').trim();

    const titleKey = title.toLowerCase();
    const albumArtistKey = albumArtist.toLowerCase();
    const artistKey = artist.toLowerCase();
    const imageKey = image.toLowerCase();
    const yearKey = year.toLowerCase();

    const taaKey = `${titleKey}|${albumArtistKey}`;
    const taKey = `${titleKey}|${artistKey}`;
    const tiKey = `${titleKey}|${imageKey}`;
    const tyKey = `${titleKey}|${yearKey}`;

    const isGeneric = genericTitles.has(titleKey);

    // Find matching group using hierarchy
    let match: AlbumGroup | undefined;

    // 1. Exact Album Artist match
    if (albumArtistKey) match = titleAlbumArtistMap.get(taaKey);
    // 2. Exact Track Artist match
    if (!match && artistKey) match = titleArtistMap.get(taKey);
    
    // Fallbacks for Compilations missing albumArtist
    // 3. Exact Cover Art match (very strong indicator even for generic titles)
    if (!match && imageKey) match = titleImageMap.get(tiKey);

    if (!match && !isGeneric) {
      // 4. Exact Year match (only for unique titles)
      if (yearKey) match = titleYearMap.get(tyKey);
      // 5. Pure Title match (only for unique titles)
      if (!match) match = titleMap.get(titleKey);
    }

    if (!match) {
      match = {
        id: `album-${Math.random().toString(36).substr(2, 9)}`,
        name: title,
        artist: albumArtist || track.artist,
        year: track.year,
        image: track.image,
        tracks: [],
        bestTracks: [],
        count: 0,
        versions: [],
        availableFormats: [],
        pubkeys: [],
        lastUpdated: 0,
        pubkeyLastUpdated: {}
      };
      groups.push(match);
      
      // Index the new group
      if (albumArtistKey) titleAlbumArtistMap.set(taaKey, match);
      if (artistKey) titleArtistMap.set(taKey, match);
      if (imageKey) titleImageMap.set(tiKey, match);
      if (!isGeneric) {
        if (yearKey) titleYearMap.set(tyKey, match);
        titleMap.set(titleKey, match);
      }
    }

    // Performance: Only mark as dirty if the track is NOT already in the album
    // (This allows passing the full library but still being fast if most tracks are already grouped)
    if (!match.tracks.some(t => t.id === track.id)) {
      match.tracks.push(track);
      dirtyAlbums.add(match);
    }

    // Update metadata if missing
    if (!match.year && track.year) {
      match.year = track.year;
      if (!isGeneric) titleYearMap.set(`${titleKey}|${track.year.toLowerCase().trim()}`, match);
    }
    if (!match.image && track.image) {
      match.image = track.image;
      titleImageMap.set(`${titleKey}|${track.image.toLowerCase().trim()}`, match);
    }
    // Determine if the group represents a Compilation
    const trackIdentity = (albumArtist || track.artist || '').toLowerCase().trim();
    const matchArtistLower = (match.artist || '').toLowerCase().trim();
    if (matchArtistLower !== trackIdentity && matchArtistLower !== 'various artists') {
      match.artist = 'Various Artists';
    }

    // Performance: Track freshness in background thread
    if (track.createdAt > match.lastUpdated) {
      match.lastUpdated = track.createdAt;
    }
    
    // Per-pubkey freshness for fast profile activity sorting
    const currentPubkeyTime = match.pubkeyLastUpdated[track.pubkey] || 0;
    if (track.createdAt > currentPubkeyTime) {
      match.pubkeyLastUpdated[track.pubkey] = track.createdAt;
    }
    // Also track "seen" pubkeys freshness
    if (track.seenPubkeys) {
      track.seenPubkeys.forEach(pk => {
        if (!pk) return;
        const seenPubkeyTime = match.pubkeyLastUpdated[pk] || 0;
        if (track.createdAt > seenPubkeyTime) {
          match.pubkeyLastUpdated[pk] = track.createdAt;
        }
      });
    }
  });

  // Second pass: ONLY re-analyze albums that were touched/created (dirty)
  const targetAlbums = existingAlbums ? Array.from(dirtyAlbums) : groups;

  targetAlbums.forEach(group => {
    const formatMap = new Map<string, Track[]>();
    const formats = new Set<string>();
    const pks = new Set<string>();
    let maxBitrate = 0;

    group.tracks.forEach(t => {
      const format = normalizeFormat(t.format || '').toUpperCase() || 'UNKNOWN';
      const v = formatMap.get(format) || [];
      v.push(t);
      formatMap.set(format, v);
      
      pks.add(t.pubkey);
      if (format !== 'UNKNOWN') formats.add(format);
      
      if (t.bitrate) {
        const kbps = parseInt(t.bitrate);
        if (!isNaN(kbps) && kbps > maxBitrate) maxBitrate = kbps;
      }
    });

    group.versions = Array.from(formatMap.entries()).map(([format, vTracks]) => {
      // For each format group, we need to pick the "best" version of each song
      // to ensure the version list is deduplicated.
      const trackGroups = groupTracksByVersion(vTracks, settings, userPubkey);
      const dedupedTracks = trackGroups.map(tg => tg.bestVersion).sort(sortTracks);

      return {
        id: format,
        format,
        tracks: dedupedTracks,
        formatSummary: format
      };
    });

    group.availableFormats = Array.from(formats);
    group.pubkeys = Array.from(pks);
    if (maxBitrate > 0) group.maxBitrate = maxBitrate;

    // Deduplicate tracks to get the "Best Versions" list for the album
    const trackGroups = groupTracksByVersion(group.tracks, settings, userPubkey);
    
    // For compilations, we might have tracks from different pubkeys in the "best" version.
    // However, we still want a consistent display.
    group.bestTracks = trackGroups.map(tg => tg.bestVersion).sort(sortTracks);
    group.count = group.bestTracks.length;

    // Sort all tracks for the full list view
    group.tracks.sort(sortTracks);
    
    // Pick the best version of the first track as the "album's best version" for display
    if (group.bestTracks.length > 0) {
      group.bestVersion = group.bestTracks[0];
      
      // Robust Image Selection: Prioritize bestVersion, but fallback to ANY track in the group that has an image
      const firstValidImage = group.tracks.find(t => t.image)?.image;
      if (firstValidImage) {
        group.image = firstValidImage;
      }
    }
  });

  return groups.sort((a, b) => (b.year || '').localeCompare(a.year || '') || a.name.localeCompare(b.name));
}

/**
 * Finds all other tracks in the global library that share the same SHA256 hash
 * or match semantically (Title + Artist).
 */
export function findTrackMetadataVariants(track: Track, allTracks: Track[]): Track[] {
  const variants: Track[] = [];
  const seenIds = new Set<string>();

  const targetSha = track.sha256;
  const targetTitle = normalizeTitleForGrouping(track.title);
  const targetArtist = normalizeTitleForGrouping(track.artist || track.albumArtist || '');

  allTracks.forEach(t => {
    if (seenIds.has(t.id)) return;
    if (t.deleted) return;

    let isMatch = false;

    // 1. Exact hash match (High confidence)
    if (targetSha && t.sha256 === targetSha) {
      isMatch = true;
    } 
    // 2. Semantic match (Title + Artist) (Medium confidence)
    // We REQUIRE both to match to avoid collisions between common titles like "Intro"
    else if (targetTitle && targetArtist && targetArtist.length > 1) {
      const otherTitle = normalizeTitleForGrouping(t.title);
      const otherArtist = normalizeTitleForGrouping(t.artist || t.albumArtist || '');
      
      if (otherTitle === targetTitle && otherArtist === targetArtist) {
        isMatch = true;
      }
    }

    if (isMatch) {
      variants.push(t);
      seenIds.add(t.id);
    }
  });

  // Sort: Original variant (the one passed in) first, then by date
  return variants.sort((a, b) => {
    if (a.id === track.id) return -1;
    if (b.id === track.id) return 1;
    return b.createdAt - a.createdAt;
  });
}

/**
 * Finds other album metadata versions on the network.
 * 1. Decomposes the current merged album into per-publisher versions.
 * 2. Finds other merged albums that match semantically or by hash.
 */
export function findAlbumMetadataVariants(album: AlbumGroup, allAlbums: AlbumGroup[]): AlbumGroup[] {
  const variants: AlbumGroup[] = [];
  const seenPubkeys = new Set<string>();

  // 1. Internal Decomp: Create virtual albums for every individual publisher in THIS merged group
  const pubkeyMap = new Map<string, Track[]>();
  album.tracks.forEach(t => {
    const list = pubkeyMap.get(t.pubkey) || [];
    list.push(t);
    pubkeyMap.set(t.pubkey, list);
  });

  pubkeyMap.forEach((tracks, pubkey) => {
    seenPubkeys.add(pubkey);
    // Create a virtual AlbumGroup for this specific publisher's curation
    variants.push({
      id: `${album.id}:${pubkey}`,
      name: tracks[0]?.album || album.name,
      artist: tracks[0]?.albumArtist || tracks[0]?.artist || album.artist,
      tracks: tracks,
      bestTracks: tracks,
      count: tracks.length,
      bestVersion: tracks[0],
      versions: [],
      availableFormats: Array.from(new Set(tracks.map(t => normalizeFormat(t.format || '').toUpperCase()))),
      pubkeys: [pubkey],
      lastUpdated: Math.max(...tracks.map(t => t.createdAt)),
      pubkeyLastUpdated: { [pubkey]: Math.max(...tracks.map(t => t.createdAt)) }
    });
  });

  // 2. External Search: Find other merged groups that correlate
  const albumHashes = new Set(album.tracks.map(t => t.sha256).filter(Boolean));
  const albumName = (album.name || '').toLowerCase().trim();
  const albumArtist = (album.artist || '').toLowerCase().trim();

  allAlbums.forEach(other => {
    if (other.id === album.id) return;
    
    let isMatch = false;

    // Hash correlation (> 50%)
    if (albumHashes.size > 0) {
      const otherHashes = other.tracks.map(t => t.sha256).filter(Boolean);
      const matchCount = otherHashes.filter(h => albumHashes.has(h)).length;
      const matchPercentage = matchCount / Math.max(album.tracks.length, other.tracks.length);
      if (matchPercentage >= 0.5) isMatch = true;
    }

    // Semantic match (Title + Artist)
    if (!isMatch && albumName.length > 1 && albumArtist.length > 1) {
      const otherName = (other.name || '').toLowerCase().trim();
      const otherArtist = (other.artist || '').toLowerCase().trim();
      if (otherName === albumName && otherArtist === albumArtist) isMatch = true;
    }

    if (isMatch) {
      // For external matches, we add the other group as-is 
      variants.push(other);
    }
  });

  // Sort: Newest first
  return variants.sort((a, b) => b.lastUpdated - a.lastUpdated);
}

function cleanTrackNumber(val: string | undefined): string | undefined {
  if (!val) return undefined;
  const cleaned = val.toString().split('/')[0].trim();
  const parsed = parseInt(cleaned, 10);
  return isNaN(parsed) ? cleaned : parsed.toString();
}

function parseTrackNum(val: string | undefined): number {
  if (!val) return 0;
  const cleaned = val.toString().split('/')[0].trim();
  const parsed = parseInt(cleaned, 10);
  return isNaN(parsed) ? 0 : parsed;
}

const titleCache = new Map<string, string>();

function normalizeTitleForGrouping(title: string): string {
  if (!title) return '';
  
  if (titleCache.has(title)) {
    return titleCache.get(title)!;
  }

  let t = title.toLowerCase();
  // Remove common file extensions
  t = t.replace(/\.(mp3|flac|wav|m4a|ogg|aac|aiff)$/, '');
  // Remove leading track numbers (e.g. "01 - ", "1. ", "01 ")
  t = t.replace(/^\d+[\s.-]+/, '');
  
  // Remove common parenthetical metadata like (feat. ...), (remastered), [feat. ...], etc.
  t = t.replace(/\s*[([].*?(?:feat|featuring|remaster|single|album|live|acoustic|version|mix|edit).*?[\])]/gi, '');
  
  // Also remove free-standing "feat. ..." or "- remastered" outside parentheses
  t = t.replace(/\s+feat\.?\s+.*/gi, '');
  t = t.replace(/\s+featuring\s+.*/gi, '');
  t = t.replace(/[\s.-]+remastered.*/gi, '');
  t = t.replace(/[\s.-]+remaster.*/gi, '');
  t = t.replace(/[\s.-]+single\s+version.*/gi, '');
  t = t.replace(/[\s.-]+acoustic.*/gi, '');
  t = t.replace(/[\s.-]+live.*/gi, '');
  
  // Remove all non-alphanumeric characters (including spaces) for bulletproof matching
  t = t.replace(/[^\w]/g, '');
  
  // Keep cache bounded to prevent memory leaks in extreme edge cases
  if (titleCache.size > 20000) {
    titleCache.clear();
  }
  
  titleCache.set(title, t);
  return t;
}

/**
 * Groups tracks into logical track entities (versions of the same song).
 * Within an album, titles are aggressively normalized to ensure tracks from 
 * different publishers with different tagging conventions perfectly deduplicate.
 */
export function groupTracksByVersion(tracks: Track[], settings?: AudioSettings, userPubkey?: string, existingGroups?: TrackGroup[]): TrackGroup[] {
  const groups: TrackGroup[] = existingGroups ? [...existingGroups] : [];
  
  // Maps for O(1) lookups
  const indexMap = new Map<string, TrackGroup>();
  const titleMap = new Map<string, TrackGroup>();

  // Pre-populate maps if we have existing groups
  if (existingGroups) {
    groups.forEach(g => {
      const albumKey = normalizeTitleForGrouping(g.album || '');
      const titleKey = normalizeTitleForGrouping(g.title || '');
      const disc = parseTrackNum(g.discNumber || '1');
      const trackNum = parseTrackNum(g.trackNumber);

      if (trackNum > 0) {
        indexMap.set(`${albumKey}|${disc}|${trackNum}`, g);
      }
      if (titleKey) {
        titleMap.set(`${albumKey}|${titleKey}`, g);
      }
    });
  }

  const dirtyGroups = new Set<TrackGroup>();

  tracks.forEach(track => {
    const titleKey = normalizeTitleForGrouping(track.title);
    const albumKey = normalizeTitleForGrouping(track.album || '');
    const disc = parseTrackNum(track.discNumber || '1');
    const trackNum = parseTrackNum(track.trackNumber);

    let match: TrackGroup | undefined;

    // 1. Try to match by disc + track number if valid
    if (trackNum > 0) {
      const indexKey = `${albumKey}|${disc}|${trackNum}`;
      match = indexMap.get(indexKey);
    }

    // 2. Try to match by normalized title
    if (!match && titleKey) {
      const titleLookupKey = `${albumKey}|${titleKey}`;
      match = titleMap.get(titleLookupKey);
    }

    if (!match) {
      match = {
        title: track.title,
        artist: track.artist,
        album: track.album,
        year: track.year,
        trackNumber: track.trackNumber,
        discNumber: track.discNumber,
        versions: [],
        bestVersion: track // Temporary
      };
      groups.push(match);
      
      // Register new group in maps
      if (trackNum > 0) indexMap.set(`${albumKey}|${disc}|${trackNum}`, match);
      if (titleKey) titleMap.set(`${albumKey}|${titleKey}`, match);
    }

    // Performance: Only mark as dirty if the track is NOT already in the group
    if (!match.versions.some(v => v.id === track.id)) {
      match.versions.push(track);
      dirtyGroups.add(match);
    }
  });

  const targetGroups = existingGroups ? Array.from(dirtyGroups) : groups;

  targetGroups.forEach(g => {
    let best = getBestVersion(g.versions, settings, userPubkey);
    
    // Metadata Inheritance: If the chosen best version is missing crucial metadata,
    // borrow it from other versions in the same group.
    const bestClone = { ...best };
    
    if (!bestClone.trackNumber) {
      bestClone.trackNumber = g.versions.find(v => v.trackNumber)?.trackNumber;
    }
    if (bestClone.trackNumber) {
      bestClone.trackNumber = cleanTrackNumber(bestClone.trackNumber);
    }
    
    if (!bestClone.discNumber) {
      bestClone.discNumber = g.versions.find(v => v.discNumber)?.discNumber;
    }
    if (bestClone.discNumber) {
      bestClone.discNumber = cleanTrackNumber(bestClone.discNumber);
    }

    if (!bestClone.year) {
      bestClone.year = g.versions.find(v => v.year)?.year;
    }
    
    const sanitizedBestImage = sanitizeArtworkUrl(bestClone.image);
    if (!sanitizedBestImage) {
      for (const v of g.versions) {
        const sanitized = sanitizeArtworkUrl(v.image);
        if (sanitized) {
          bestClone.image = sanitized;
          break;
        }
      }
    }
    
    if (!bestClone.albumArtist) {
      bestClone.albumArtist = g.versions.find(v => v.albumArtist)?.albumArtist;
    }
    
    if (!bestClone.genre) {
      bestClone.genre = g.versions.find(v => v.genre)?.genre;
    }
    
    if (!bestClone.album || bestClone.album === 'Single' || bestClone.album === 'Unknown Album') {
      const betterAlbum = g.versions.find(v => v.album && v.album !== 'Single' && v.album !== 'Unknown Album')?.album;
      if (betterAlbum) bestClone.album = betterAlbum;
    }

    if (!bestClone.title || bestClone.title === 'Unknown Song') {
      const betterTitle = g.versions.find(v => v.title && v.title !== 'Unknown Song')?.title;
      if (betterTitle) bestClone.title = betterTitle;
    }
    
    best = bestClone;

    // AGGREGATION: Combine all unique publishers across all versions of this track
    const allPubkeys = new Set<string>();
    g.versions.forEach(v => {
      allPubkeys.add(v.pubkey);
      if (v.seenPubkeys) v.seenPubkeys.forEach(pk => { if (pk) allPubkeys.add(pk); });
    });
    
    // Attach aggregated stats to the best version for UI display (badges, leaderboard)
    const aggregatedBest = { ...best };
    aggregatedBest.seenPubkeys = Array.from(allPubkeys);
    aggregatedBest.duplicatesCount = allPubkeys.size > 1 ? allPubkeys.size : undefined;
    
    g.bestVersion = aggregatedBest;
  });

  return groups;
}

/**
 * Selection Logic:
 * 1. Tier 1: Quality Setting (High, Normal, Mobile)
 * 2. Tier 2: Ownership (Prefer current user)
 * 3. Tier 3: Newest
 */
export function getBestVersion(versions: Track[], settings?: AudioSettings, userPubkey?: string): Track {
  if (versions.length === 0) throw new Error('No versions provided');
  if (versions.length === 1) return versions[0];

  const qualityMode = settings?.qualityMode || 'normal';

  return [...versions].sort((a, b) => {
    const bitrateA = parseInt(a.bitrate || '0') || 0;
    const bitrateB = parseInt(b.bitrate || '0') || 0;
    const isLosslessA = isLossless(a);
    const isLosslessB = isLossless(b);

    if (qualityMode === 'high') {
      if (isLosslessA !== isLosslessB) return isLosslessA ? -1 : 1;
      if (bitrateA !== bitrateB) return bitrateB - bitrateA;
    } else if (qualityMode === 'normal') {
      if (isLosslessA !== isLosslessB) return isLosslessB ? -1 : 1; // Prefer compressed in "normal"
      if (bitrateA !== bitrateB) return bitrateB - bitrateA;
    } else if (qualityMode === 'mobile') {
      if (isLosslessA !== isLosslessB) return isLosslessB ? -1 : 1; // Prefer compressed
      if (bitrateA > 0 && bitrateB > 0 && bitrateA !== bitrateB) return bitrateA - bitrateB; // Prefer lowest bitrate
    }

    // Tie-breaker 1: Ownership (prefer current user's tracks)
    if (userPubkey) {
      const isMineA = a.pubkey === userPubkey;
      const isMineB = b.pubkey === userPubkey;
      if (isMineA !== isMineB) return isMineA ? -1 : 1;
    }

    // Tie-breaker 2: Newest
    return b.createdAt - a.createdAt;
  })[0];
}

function isLossless(track: Track): boolean {
  const f = normalizeFormat(track.format || '').toLowerCase();
  return f === 'flac' || f === 'wav' || f === 'alac' || f === 'aiff';
}

export function normalizeFormat(format: string): string {
  if (!format) return '';
  const f = format.toLowerCase().trim();
  
  // Handle long MIME types or verbose strings
  if (f.includes('aac')) return 'AAC';
  if (f.includes('m4a') || f.includes('audio/mp4') || f.includes('mp4')) return 'M4A';
  if (f.includes('audio/mpeg') || f.includes('mp3')) return 'MP3';
  if (f.includes('flac')) return 'FLAC';
  if (f.includes('wav')) return 'WAV';
  if (f.includes('ogg')) return 'OGG';
  if (f.includes('opus')) return 'OPUS';
  if (f.includes('aiff')) return 'AIFF';
  
  // Default to first word if it's some other long string
  const derived = f.split(/[\/\s]/)[0].toUpperCase();
  if (derived.length > 8) {
    return 'UNKNOWN'; // Probably a hex string or garbage
  }
  return derived;
}

export function sortTracks(a: Track, b: Track): number {
  const discA = parseTrackNum(a.discNumber || '1');
  const discB = parseTrackNum(b.discNumber || '1');
  if (discA !== discB) return discA - discB;
  
  const numA = parseTrackNum(a.trackNumber);
  const numB = parseTrackNum(b.trackNumber);
  return numA - numB;
}

export const mergeTracks = (existing: Track, incoming: Track, currentPubkey: string | undefined): Track => {
  if (!existing) return incoming;

  const ids = new Set([...(existing.seenEventIds || [existing.id]), ...(incoming.seenEventIds || [incoming.id])].filter(Boolean));
  const pubkeys = new Set([...(existing.seenPubkeys || [existing.pubkey]), ...(incoming.seenPubkeys || [incoming.pubkey])].filter(Boolean));
  const fallbackUrls = new Set([...(existing.fallbackUrls || []), ...(incoming.fallbackUrls || [])].filter(Boolean));
  const likedEventIds = new Set([...(existing.likedEventIds || []), ...(incoming.likedEventIds || [])]);
  
  const weOwnExisting = currentPubkey && existing.pubkey === currentPubkey;
  const weOwnIncoming = currentPubkey && incoming.pubkey === currentPubkey;
  
  // Selection logic for the "base" version (metadata provider)
  let base;
  if (weOwnIncoming && !weOwnExisting) {
    base = incoming;
  } else if (weOwnExisting && !weOwnIncoming) {
    base = existing;
  } else if (existing.pubkey === incoming.pubkey) {
    // Same publisher: strictly follow the newest event
    base = incoming.createdAt >= existing.createdAt ? incoming : existing;
  } else {
    // Different publishers, none of which are us:
    // Prefer non-deleted versions so the track remains visible if someone is still sharing it.
    if (incoming.deleted && !existing.deleted) {
      base = existing;
    } else if (existing.deleted && !incoming.deleted) {
      base = incoming;
    } else {
      base = incoming.createdAt > existing.createdAt ? incoming : existing;
    }
  }

  // A track is considered deleted for the current view if:
  // 1. We chose our own version as base, and it is deleted.
  // 2. Both versions have the same publisher and the newest is deleted.
  // 3. Different publishers, neither is ours, and BOTH are deleted (universal consensus).
  let isDeleted = base.deleted;
  if (!weOwnIncoming && !weOwnExisting && existing.pubkey !== incoming.pubkey) {
    isDeleted = existing.deleted && incoming.deleted;
  }

  const isValidFormat = (f: string | undefined) => {
    if (!f) return false;
    const norm = normalizeFormat(f);
    return norm !== '' && norm !== 'UNKNOWN';
  };

  const format = isValidFormat(base.format) ? base.format :
                 isValidFormat(existing.format) ? existing.format :
                 isValidFormat(incoming.format) ? incoming.format :
                 base.format;

  const getBetterAlbum = (...albums: (string | undefined)[]): string | undefined => {
    for (const alb of albums) {
      if (alb && alb !== 'Single' && alb !== 'Unknown Album') return alb;
    }
    return albums.find(alb => alb);
  };
  
  const getBetterTitle = (...titles: (string | undefined)[]): string | undefined => {
    for (const t of titles) {
      if (t && t !== 'Unknown Song') return t;
    }
    return titles.find(t => t);
  };

  const getBetterArtist = (...artists: (string | undefined)[]): string | undefined => {
    for (const a of artists) {
      if (a && a !== 'Unknown Nostr Artist' && a !== 'Unknown Artist') return a;
    }
    return artists.find(a => a);
  };

  const image = sanitizeArtworkUrl(base.image) || sanitizeArtworkUrl(existing.image) || sanitizeArtworkUrl(incoming.image);
  const title = getBetterTitle(base.title, existing.title, incoming.title) || base.title;
  const artist = getBetterArtist(base.artist, existing.artist, incoming.artist) || base.artist;
  const album = getBetterAlbum(base.album, existing.album, incoming.album) || base.album;
  const albumArtist = base.albumArtist || existing.albumArtist || incoming.albumArtist;
  const genre = base.genre || existing.genre || incoming.genre;
  const year = base.year || existing.year || incoming.year;
  const trackNumber = cleanTrackNumber(base.trackNumber || existing.trackNumber || incoming.trackNumber);
  const discNumber = cleanTrackNumber(base.discNumber || existing.discNumber || incoming.discNumber);
  const sha256 = base.sha256 || existing.sha256 || incoming.sha256;
  
  const duration = (base.duration !== 240) ? base.duration :
                   (existing.duration && existing.duration !== 240) ? existing.duration :
                   (incoming.duration && incoming.duration !== 240) ? incoming.duration :
                   base.duration;

  const size = (base.size !== 3000000) ? base.size :
               (existing.size && existing.size !== 3000000) ? existing.size :
               (incoming.size && incoming.size !== 3000000) ? incoming.size :
               base.size;

  const likesCount = Math.max(existing.likesCount || 0, incoming.likesCount || 0, likedEventIds.size);
  const zapsCount = Math.max(existing.zapsCount || 0, incoming.zapsCount || 0);
  const commentsCount = Math.max(existing.commentsCount || 0, incoming.commentsCount || 0);
  const userLiked = existing.userLiked || incoming.userLiked;

  return {
    ...base,
    title,
    artist,
    album,
    albumArtist,
    genre,
    year,
    trackNumber,
    discNumber,
    sha256,
    duration,
    size,
    image,
    format,
    bitrate: base.bitrate || existing.bitrate || incoming.bitrate,
    mime: base.mime || existing.mime || incoming.mime,
    deleted: isDeleted,
    seenEventIds: Array.from(ids),
    seenPubkeys: Array.from(pubkeys),
    fallbackUrls: fallbackUrls.size > 0 ? Array.from(fallbackUrls) : undefined,
    duplicatesCount: pubkeys.size > 1 ? pubkeys.size : undefined,
    likedEventIds: likedEventIds.size > 0 ? Array.from(likedEventIds) : undefined,
    likesCount,
    zapsCount,
    commentsCount,
    userLiked
  };
};

export const mergeTrackBatches = (
  newTracksBatch: Track[],
  existingTracks: Track[],
  currentPubkey: string | undefined
): Track[] => {
  if (newTracksBatch.length === 0) return existingTracks;

  // Build lookups from scratch for safety - O(N) is fast for up to 50k tracks
  const idMap = new Map<string, number>();
  const identityMap = new Map<string, number>(); // "36787:pubkey:dTag"

  existingTracks.forEach((t, idx) => {
    idMap.set(t.id, idx);
    if (t.eventKind === 36787 && t.dTag) {
      identityMap.set(`36787:${t.pubkey}:${t.dTag}`, idx);
    }
  });

  const resultTracks = [...existingTracks];
  const trulyNew: Track[] = [];

  newTracksBatch.forEach(incoming => {
    let existingIdx = -1;

    // 1. Match by ID
    if (idMap.has(incoming.id)) {
      existingIdx = idMap.get(incoming.id)!;
    }
    // 2. Match by Identity (NIP-33)
    else if (incoming.eventKind === 36787 && incoming.dTag) {
      const key = `36787:${incoming.pubkey}:${incoming.dTag}`;
      if (identityMap.has(key)) {
        existingIdx = identityMap.get(key)!;
      }
    }

    if (existingIdx !== -1) {
      // It exists either in resultTracks or already added to trulyNew
      if (existingIdx < resultTracks.length) {
        const target = resultTracks[existingIdx];
        if (target) {
          resultTracks[existingIdx] = mergeTracks(target, incoming, currentPubkey);
        } else {
          trulyNew.push(incoming);
        }
      } else {
        const newArrIdx = existingIdx - resultTracks.length;
        const target = trulyNew[newArrIdx];
        if (target) {
          trulyNew[newArrIdx] = mergeTracks(target, incoming, currentPubkey);
        } else {
          trulyNew.push(incoming);
        }
      }
    } else {
      trulyNew.push(incoming);
      // Index the trulyNew entry as well so multi-mentions in the SAME batch merge correctly
      const newIdx = resultTracks.length + trulyNew.length - 1;
      idMap.set(incoming.id, newIdx);
      if (incoming.eventKind === 36787 && incoming.dTag) {
        identityMap.set(`36787:${incoming.pubkey}:${incoming.dTag}`, newIdx);
      }
    }
  });

  const merged = [...trulyNew, ...resultTracks];

  // FINAL DEDUPLICATION SAFETY PASS
  const seenIds = new Set<string>();
  return merged.filter(t => {
    if (seenIds.has(t.id)) return false;
    seenIds.add(t.id);
    return true;
  });
};

export const mergePlaylistBatches = (newPlaylistsBatch: import('../types').Playlist[], existingPlaylists: import('../types').Playlist[]): import('../types').Playlist[] => {
  if (newPlaylistsBatch.length === 0) return existingPlaylists;

  const idMap = new Map<string, number>();
  const identityMap = new Map<string, number>(); // "pubkey:dTag"

  const resultPlaylists = [...existingPlaylists];
  const trulyNew: import('../types').Playlist[] = [];

  existingPlaylists.forEach((p, idx) => {
    idMap.set(p.eventId || p.id, idx);
    idMap.set(p.id, idx);
    if (p.dTag) identityMap.set(`${p.creator}:${p.dTag}`, idx);
  });

  newPlaylistsBatch.forEach(incoming => {
    let existingIdx = -1;
    if (idMap.has(incoming.eventId || incoming.id)) {
      existingIdx = idMap.get(incoming.eventId || incoming.id)!;
    } else if (idMap.has(incoming.id)) {
      existingIdx = idMap.get(incoming.id)!;
    } else if (incoming.dTag) {
      const key = `${incoming.creator}:${incoming.dTag}`;
      if (identityMap.has(key)) {
        existingIdx = identityMap.get(key)!;
      }
    }

    if (existingIdx !== -1) {
      const existing = resultPlaylists[existingIdx];
      // Keep the newest version
      if (incoming.createdAt > existing.createdAt) {
        resultPlaylists[existingIdx] = incoming;
      }
    } else {
      trulyNew.push(incoming);
    }
  });

  return [...resultPlaylists, ...trulyNew];
};
