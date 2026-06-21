/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Track, Playlist, NostrProfile } from '../types';

// A simple IndexedDB utility to store local audio tracks and cover assets
const DB_NAME = 'GrooveNostrDB';
const DB_VERSION = 5;
export const CACHE_VERSION = 23; // Increment to force a full metadata cache rebuild
const HISTORY_STORE = 'uploadHistory';
const TRACKS_STORE = 'tracks';
const PLAYLISTS_STORE = 'playlists';
const PROFILES_STORE = 'profiles';

function getDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(HISTORY_STORE)) {
        db.createObjectStore(HISTORY_STORE, { keyPath: 'id' });
      }
      
      // Update or create tracks store with sha256 index
      if (!db.objectStoreNames.contains(TRACKS_STORE)) {
        const trackStore = db.createObjectStore(TRACKS_STORE, { keyPath: 'id' });
        trackStore.createIndex('sha256', 'sha256', { unique: false });
      } else {
        const tx = (event.target as IDBOpenDBRequest).transaction!;
        const trackStore = tx.objectStore(TRACKS_STORE);
        if (!trackStore.indexNames.contains('sha256')) {
          trackStore.createIndex('sha256', 'sha256', { unique: false });
        }
      }

      // Update or create playlists store with dTag index
      if (!db.objectStoreNames.contains(PLAYLISTS_STORE)) {
        const playlistStore = db.createObjectStore(PLAYLISTS_STORE, { keyPath: 'id' });
        playlistStore.createIndex('dTag_creator', ['dTag', 'creator'], { unique: false });
      } else {
        const tx = (event.target as IDBOpenDBRequest).transaction!;
        const playlistStore = tx.objectStore(PLAYLISTS_STORE);
        if (!playlistStore.indexNames.contains('dTag_creator')) {
          playlistStore.createIndex('dTag_creator', ['dTag', 'creator'], { unique: false });
        }
      }

      // Create profiles store
      if (!db.objectStoreNames.contains(PROFILES_STORE)) {
        db.createObjectStore(PROFILES_STORE, { keyPath: 'pubkey' });
      }
    };

    request.onsuccess = (event) => {
      resolve((event.target as IDBOpenDBRequest).result);
    };

    request.onerror = (event) => {
      reject((event.target as IDBOpenDBRequest).error);
    };
  });
}

function getMergedTrack(existing: Track, incoming: Track, currentPubkey?: string): Track {
  const ids = new Set([...(existing.seenEventIds || [existing.id]), ...(incoming.seenEventIds || [incoming.id])].filter(Boolean));
  const pubkeys = new Set([...(existing.seenPubkeys || [existing.pubkey]), ...(incoming.seenPubkeys || [incoming.pubkey])].filter(Boolean));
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

  const likesCount = Math.max(existing.likesCount || 0, incoming.likesCount || 0, likedEventIds.size);
  const zapsCount = Math.max(existing.zapsCount || 0, incoming.zapsCount || 0);
  const commentsCount = Math.max(existing.commentsCount || 0, incoming.commentsCount || 0);
  const userLiked = existing.userLiked || incoming.userLiked;

  return {
    ...base,
    deleted: isDeleted,
    seenEventIds: Array.from(ids),
    seenPubkeys: Array.from(pubkeys),
    duplicatesCount: pubkeys.size > 1 ? pubkeys.size : undefined,
    likedEventIds: likedEventIds.size > 0 ? Array.from(likedEventIds) : undefined,
    likesCount,
    zapsCount,
    commentsCount,
    userLiked
  };
}

async function performSaveTrack(store: IDBObjectStore, track: Track, currentPubkey?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const handleSave = (existing?: Track) => {
      if (existing) {
        const merged = getMergedTrack(existing, track, currentPubkey);

        // If the ID changed (e.g. we matched by hash but IDs differ), 
        // we should keep one canonical record.
        if (existing.id !== merged.id) {
          store.delete(existing.id);
        }
        
        const putReq = store.put(merged);
        putReq.onsuccess = () => resolve();
        putReq.onerror = () => reject(putReq.error);
      } else {
        const putReq = store.put(track);
        putReq.onsuccess = () => resolve();
        putReq.onerror = () => reject(putReq.error);
      }
    };

    const getReq = store.get(track.id);
    getReq.onsuccess = () => handleSave(getReq.result);
    getReq.onerror = () => reject(getReq.error);
  });
}

export async function saveTrack(track: Track, currentPubkey?: string): Promise<void> {
  const db = await getDB();
  const transaction = db.transaction(TRACKS_STORE, 'readwrite');
  const store = transaction.objectStore(TRACKS_STORE);
  await performSaveTrack(store, track, currentPubkey);
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function saveTracksBatch(tracks: Track[], currentPubkey?: string): Promise<void> {
  if (tracks.length === 0) return;
  
  // SAFE BATCHING: process in smaller sub-chunks to avoid 'Out of Memory 30' errors.
  // Mandate: ALWAYS use sequential sub-batching (chunks of 50) for large IndexedDB writes.
  // Mandate: NEVER yield the event loop inside an active transaction.
  const CHUNK_SIZE = 50;
  
  for (let i = 0; i < tracks.length; i += CHUNK_SIZE) {
    const chunk = tracks.slice(i, i + CHUNK_SIZE);
    const db = await getDB();
    
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(TRACKS_STORE, 'readwrite');
      const store = transaction.objectStore(TRACKS_STORE);
      
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(new Error('Transaction aborted (likely memory limits)'));
      
      // Fire all requests for this chunk synchronously on the same transaction
      chunk.forEach(track => {
        performSaveTrack(store, track, currentPubkey).catch(err => {
          console.warn('Individual track save failed in batch:', err);
        });
      });
    });
  }
}

export async function getAllTracks(): Promise<Track[]> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(TRACKS_STORE, 'readonly');
    const store = transaction.objectStore(TRACKS_STORE);
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

export async function getTracksBySHA256(sha256Hex: string): Promise<Track[]> {
  if (!sha256Hex) return [];
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(TRACKS_STORE, 'readonly');
    const store = transaction.objectStore(TRACKS_STORE);
    const index = store.index('sha256');
    const request = index.getAll(sha256Hex);
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

export async function getTrackBySHA256AndPubkey(sha256Hex: string, pubkey: string): Promise<Track | undefined> {
  if (!sha256Hex || !pubkey) return undefined;
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(TRACKS_STORE, 'readonly');
    const store = transaction.objectStore(TRACKS_STORE);
    const index = store.index('sha256');
    const request = index.getAll(sha256Hex);
    request.onsuccess = () => {
      const results = request.result || [];
      const found = results.find(t => t.pubkey === pubkey);
      resolve(found);
    };
    request.onerror = () => reject(request.error);
  });
}

export async function deleteTrack(id: string): Promise<void> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(TRACKS_STORE, 'readwrite');
    const store = transaction.objectStore(TRACKS_STORE);
    const request = store.delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function performSavePlaylist(store: IDBObjectStore, playlist: Playlist): Promise<void> {
  return new Promise((resolve, reject) => {
    const handleSave = (existing?: Playlist) => {
      if (existing) {
        const isDeleted = (existing.deleted && existing.createdAt >= playlist.createdAt) || 
                          (playlist.deleted && playlist.createdAt >= existing.createdAt);

        if (playlist.createdAt > existing.createdAt || isDeleted !== existing.deleted) {
          const putReq = store.put({ ...playlist, deleted: isDeleted });
          putReq.onsuccess = () => resolve();
          putReq.onerror = () => reject(putReq.error);
        } else {
          resolve();
        }
      } else {
        const putReq = store.put(playlist);
        putReq.onsuccess = () => resolve();
        putReq.onerror = () => reject(putReq.error);
      }
    };

    if (playlist.dTag) {
      const index = store.index('dTag_creator');
      const getReq = index.get([playlist.dTag, playlist.creator]);
      getReq.onsuccess = () => {
        if (getReq.result) {
          handleSave(getReq.result);
        } else {
          const idReq = store.get(playlist.id);
          idReq.onsuccess = () => handleSave(idReq.result);
          idReq.onerror = () => reject(idReq.error);
        }
      };
      getReq.onerror = () => reject(getReq.error);
    } else {
      const getReq = store.get(playlist.id);
      getReq.onsuccess = () => handleSave(getReq.result);
      getReq.onerror = () => reject(getReq.error);
    }
  });
}

export async function savePlaylist(playlist: Playlist): Promise<void> {
  const db = await getDB();
  const transaction = db.transaction(PLAYLISTS_STORE, 'readwrite');
  const store = transaction.objectStore(PLAYLISTS_STORE);
  await performSavePlaylist(store, playlist);
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function savePlaylistsBatch(playlists: Playlist[]): Promise<void> {
  if (playlists.length === 0) return;
  
  const CHUNK_SIZE = 50;
  
  for (let i = 0; i < playlists.length; i += CHUNK_SIZE) {
    const chunk = playlists.slice(i, i + CHUNK_SIZE);
    const db = await getDB();
    
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(PLAYLISTS_STORE, 'readwrite');
      const store = transaction.objectStore(PLAYLISTS_STORE);
      
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      
      chunk.forEach(playlist => {
        performSavePlaylist(store, playlist).catch(err => {
          console.warn('Individual playlist save failed in batch:', err);
        });
      });
    });
  }
}

export async function getAllPlaylists(): Promise<Playlist[]> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(PLAYLISTS_STORE, 'readonly');
    const store = transaction.objectStore(PLAYLISTS_STORE);
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

export async function deletePlaylist(id: string): Promise<void> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(PLAYLISTS_STORE, 'readwrite');
    const store = transaction.objectStore(PLAYLISTS_STORE);
    const request = store.delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function clearMetadataCache(): Promise<void> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([TRACKS_STORE, PLAYLISTS_STORE], 'readwrite');
    transaction.objectStore(TRACKS_STORE).clear();
    transaction.objectStore(PLAYLISTS_STORE).clear();
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function saveUploadLog(log: any): Promise<void> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(HISTORY_STORE, 'readwrite');
    const store = transaction.objectStore(HISTORY_STORE);
    const request = store.put(log);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function getUploadLogs(): Promise<any[]> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(HISTORY_STORE, 'readonly');
    const store = transaction.objectStore(HISTORY_STORE);
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

export async function updateUploadLog(id: string, updates: any): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(HISTORY_STORE, 'readwrite');
  const store = tx.objectStore(HISTORY_STORE);
  
  return new Promise((resolve, reject) => {
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const data = getReq.result;
      if (!data) return resolve();
      const updated = { ...data, ...updates };
      const putReq = store.put(updated);
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => reject(putReq.error);
    };
    getReq.onerror = () => reject(getReq.error);
  });
}

export async function deleteUploadLog(id: string): Promise<void> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(HISTORY_STORE, 'readwrite');
    const store = transaction.objectStore(HISTORY_STORE);
    const request = store.delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function cleanupUploadHistory(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(HISTORY_STORE, 'readwrite');
  const store = tx.objectStore(HISTORY_STORE);
  const sevenDaysAgo = Math.floor(Date.now() / 1000) - (7 * 24 * 60 * 60);

  return new Promise((resolve, reject) => {
    const request = store.openCursor();
    request.onsuccess = (event: any) => {
      const cursor = event.target.result;
      if (cursor) {
        if (cursor.value.createdAt < sevenDaysAgo) {
          cursor.delete();
        }
        cursor.continue();
      } else {
        resolve();
      }
    };
    request.onerror = () => reject(request.error);
  });
}

export async function saveProfile(profile: NostrProfile): Promise<void> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(PROFILES_STORE, 'readwrite');
    const store = transaction.objectStore(PROFILES_STORE);
    const request = store.put(profile);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function saveProfilesBatch(profiles: NostrProfile[]): Promise<void> {
  if (profiles.length === 0) return;
  const db = await getDB();
  const transaction = db.transaction(PROFILES_STORE, 'readwrite');
  const store = transaction.objectStore(PROFILES_STORE);
  
  const SUB_BATCH_SIZE = 50;
  
  const processBatch = async () => {
    for (let i = 0; i < profiles.length; i += SUB_BATCH_SIZE) {
      const chunk = profiles.slice(i, i + SUB_BATCH_SIZE);
      const promises = chunk.map(profile => {
        return new Promise<void>((res, rej) => {
          const req = store.put(profile);
          req.onsuccess = () => res();
          req.onerror = () => rej(req.error);
        });
      });
      await Promise.all(promises);
    }
  };

  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(new Error('Transaction aborted (likely memory limits)'));
    
    processBatch().catch(err => {
      console.warn('Profile batch processing logic failed:', err);
    });
  });
}

export async function getAllProfiles(): Promise<NostrProfile[]> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(PROFILES_STORE, 'readonly');
    const store = transaction.objectStore(PROFILES_STORE);
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
