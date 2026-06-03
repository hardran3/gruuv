import { Track, AlbumGroup, AudioSettings, AlbumVersion, TrackGroup } from '../types';

function normalizeFormat(format: string): string {
  if (!format) return '';
  const f = format.toLowerCase().trim();
  
  if (f.includes('aac')) return 'AAC';
  if (f.includes('m4a') || f.includes('audio/mp4') || f.includes('mp4')) return 'M4A';
  if (f.includes('audio/mpeg') || f.includes('mp3')) return 'MP3';
  if (f.includes('flac')) return 'FLAC';
  if (f.includes('wav')) return 'WAV';
  if (f.includes('ogg')) return 'OGG';
  if (f.includes('opus')) return 'OPUS';
  if (f.includes('aiff')) return 'AIFF';
  
  const derived = f.split(/[\/\s]/)[0].toUpperCase();
  if (derived.length > 8) {
    return 'UNKNOWN';
  }
  return derived;
}

function parseTrackNum(val: string | undefined): number {
  if (!val) return 0;
  const cleaned = val.toString().split('/')[0].trim();
  const parsed = parseInt(cleaned, 10);
  return isNaN(parsed) ? 0 : parsed;
}

function normalizeTitleForGrouping(title: string): string {
  if (!title) return '';
  let t = title.toLowerCase();
  t = t.replace(/\.(mp3|flac|wav|m4a|ogg|aac|aiff)$/, '');
  t = t.replace(/^\d+[\s.-]+/, '');
  t = t.replace(/[^\w]/g, '');
  return t;
}

function isLossless(track: Track): boolean {
  const f = normalizeFormat(track.format || '').toLowerCase();
  return f === 'flac' || f === 'wav' || f === 'alac' || f === 'aiff';
}

function sortTracks(a: Track, b: Track): number {
  const discA = parseTrackNum(a.discNumber || '1');
  const discB = parseTrackNum(b.discNumber || '1');
  if (discA !== discB) return discA - discB;
  
  const numA = parseTrackNum(a.trackNumber);
  const numB = parseTrackNum(b.trackNumber);
  return numA - numB;
}

function getBestVersion(versions: Track[], settings?: AudioSettings, userPubkey?: string): Track {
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
      if (isLosslessA !== isLosslessB) return isLosslessB ? -1 : 1;
      if (bitrateA !== bitrateB) return bitrateB - bitrateA;
    } else if (qualityMode === 'mobile') {
      if (isLosslessA !== isLosslessB) return isLosslessB ? -1 : 1;
      if (bitrateA > 0 && bitrateB > 0 && bitrateA !== bitrateB) return bitrateA - bitrateB;
    }

    if (userPubkey) {
      const isMineA = a.pubkey === userPubkey;
      const isMineB = b.pubkey === userPubkey;
      if (isMineA !== isMineB) return isMineA ? -1 : 1;
    }

    return b.createdAt - a.createdAt;
  })[0];
}

function groupTracksByVersion(tracks: Track[], settings?: AudioSettings, userPubkey?: string): TrackGroup[] {
  const groups: TrackGroup[] = [];
  const versionMap = new Map<string, TrackGroup>();

  tracks.forEach(track => {
    const titleKey = normalizeTitleForGrouping(track.title);
    const albumKey = normalizeTitleForGrouping(track.album || '');
    const key = `${albumKey}|${titleKey}`;

    let match = versionMap.get(key);
    if (!match) {
      match = {
        title: track.title,
        artist: track.artist,
        album: track.album,
        year: track.year,
        trackNumber: track.trackNumber,
        discNumber: track.discNumber,
        versions: [],
        bestVersion: track
      };
      groups.push(match);
      versionMap.set(key, match);
    }
    match.versions.push(track);
  });

  groups.forEach(g => {
    let best = getBestVersion(g.versions, settings, userPubkey);
    if (!best.trackNumber || !best.discNumber || !best.year) {
      const bestClone = { ...best };
      if (!bestClone.trackNumber) {
        const fallbackTrackNum = g.versions.find(v => v.trackNumber)?.trackNumber;
        if (fallbackTrackNum) bestClone.trackNumber = fallbackTrackNum;
      }
      if (!bestClone.discNumber) {
        const fallbackDiscNum = g.versions.find(v => v.discNumber)?.discNumber;
        if (fallbackDiscNum) bestClone.discNumber = fallbackDiscNum;
      }
      if (!bestClone.year) {
        const fallbackYear = g.versions.find(v => v.year)?.year;
        if (fallbackYear) bestClone.year = fallbackYear;
      }
      best = bestClone;
    }
    g.bestVersion = best;
  });

  return groups;
}

function groupTracksIntoAlbums(tracks: Track[], settings?: AudioSettings, userPubkey?: string): AlbumGroup[] {
  const groups: AlbumGroup[] = [];
  const activeTracks = tracks.filter(t => !t.deleted);

  const titleAlbumArtistMap = new Map<string, AlbumGroup>();
  const titleArtistMap = new Map<string, AlbumGroup>();
  const titleYearMap = new Map<string, AlbumGroup>();
  const titleImageMap = new Map<string, AlbumGroup>();
  const yearImageMap = new Map<string, AlbumGroup>();

  activeTracks.forEach(track => {
    const title = (track.album || 'Unknown Album').trim();
    const year = (track.year || '').trim();
    const image = (track.image || '').trim();
    const albumArtist = (track.albumArtist || '').trim();
    const artist = (track.artist || '').trim();

    const titleKey = title.toLowerCase();
    const yearKey = year.toLowerCase();
    const imageKey = image.toLowerCase();
    const albumArtistKey = albumArtist.toLowerCase();
    const artistKey = artist.toLowerCase();

    const taaKey = `${titleKey}|${albumArtistKey}`;
    const taKey = `${titleKey}|${artistKey}`;
    const tyKey = `${titleKey}|${yearKey}`;
    const tiKey = `${titleKey}|${imageKey}`;
    const yiKey = `${yearKey}|${imageKey}`;

    let match: AlbumGroup | undefined;
    if (albumArtistKey) match = titleAlbumArtistMap.get(taaKey);
    if (!match && artistKey) match = titleArtistMap.get(taKey);
    if (!match) match = titleYearMap.get(tyKey) || titleImageMap.get(tiKey) || yearImageMap.get(yiKey);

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
        pubkeys: []
      };
      groups.push(match);
      if (title && albumArtist) titleAlbumArtistMap.set(taaKey, match);
      if (title && artist) titleArtistMap.set(taKey, match);
      if (title && year) titleYearMap.set(tyKey, match);
      if (title && image) titleImageMap.set(tiKey, match);
      if (year && image) yearImageMap.set(yiKey, match);
    }

    if (!match.year && track.year) {
      match.year = track.year;
      const newTyKey = `${titleKey}|${track.year.toLowerCase()}`;
      const newYiKey = `${track.year.toLowerCase()}|${imageKey}`;
      if (title && !titleYearMap.has(newTyKey)) titleYearMap.set(newTyKey, match);
      if (image && !yearImageMap.has(newYiKey)) yearImageMap.set(newYiKey, match);
    }
    if (!match.image && track.image) {
      match.image = track.image;
      const newTiKey = `${titleKey}|${track.image.toLowerCase()}`;
      const newYiKey = `${yearKey}|${track.image.toLowerCase()}`;
      if (title && !titleImageMap.has(newTiKey)) titleImageMap.set(newTiKey, match);
      if (year && !yearImageMap.has(newYiKey)) yearImageMap.set(newYiKey, match);
    }
    // Determine if the group represents a Compilation
    const trackIdentity = (albumArtist || track.artist || '').toLowerCase().trim();
    const matchArtistLower = (match.artist || '').toLowerCase().trim();
    if (matchArtistLower !== trackIdentity && matchArtistLower !== 'various artists') {
      match.artist = 'Various Artists';
    }

    match.tracks.push(track);
  });

  groups.forEach(group => {
    const versionsMap = new Map<string, Track[]>();
    const formats = new Set<string>();
    const pks = new Set<string>();
    let maxBitrate = 0;

    group.tracks.forEach(t => {
      const format = normalizeFormat(t.format || '').toUpperCase() || 'UNKNOWN';
      const versionId = `${t.pubkey}:${format}`;
      
      const v = versionsMap.get(versionId) || [];
      v.push(t);
      versionsMap.set(versionId, v);
      pks.add(t.pubkey);
      if (format !== 'UNKNOWN') formats.add(format);
      if (t.bitrate) {
        const kbps = parseInt(t.bitrate);
        if (!isNaN(kbps) && kbps > maxBitrate) maxBitrate = kbps;
      }
    });

    group.versions = Array.from(versionsMap.entries()).map(([versionId, vTracks]) => {
      const parts = versionId.split(':');
      return {
        id: versionId,
        pubkey: parts[0],
        format: parts[1],
        tracks: vTracks,
        formatSummary: parts[1]
      };
    });

    group.availableFormats = Array.from(formats);
    group.pubkeys = Array.from(pks);
    if (maxBitrate > 0) group.maxBitrate = maxBitrate;

    const trackGroups = groupTracksByVersion(group.tracks, settings, userPubkey);
    group.bestTracks = trackGroups.map(tg => tg.bestVersion).sort(sortTracks);
    group.count = group.bestTracks.length;
    group.tracks.sort(sortTracks);
    if (group.bestTracks.length > 0) {
      group.bestVersion = group.bestTracks[0];
    }
  });

  return groups.sort((a, b) => (b.year || '').localeCompare(a.year || '') || a.name.localeCompare(b.name));
}

const mergeTracks = (existing: Track, incoming: Track, currentPubkey: string | undefined): Track => {
  if (!existing) return incoming;

  const ids = new Set([...(existing.seenEventIds || [existing.id]), ...(incoming.seenEventIds || [incoming.id])].filter(Boolean));
  const pubkeys = new Set([...(existing.seenPubkeys || [existing.pubkey]), ...(incoming.seenPubkeys || [incoming.pubkey])].filter(Boolean));
  const fallbackUrls = new Set([...(existing.fallbackUrls || []), ...(incoming.fallbackUrls || [])].filter(Boolean));
  
  const weOwnExisting = currentPubkey && existing.pubkey === currentPubkey;
  const weOwnIncoming = currentPubkey && incoming.pubkey === currentPubkey;
  
  let base;
  if (weOwnIncoming && !weOwnExisting) {
    base = incoming;
  } else if (weOwnExisting && !weOwnIncoming) {
    base = existing;
  } else if (existing.pubkey === incoming.pubkey) {
    base = incoming.createdAt >= existing.createdAt ? incoming : existing;
  } else {
    if (incoming.deleted && !existing.deleted) {
      base = existing;
    } else if (existing.deleted && !incoming.deleted) {
      base = incoming;
    } else {
      base = incoming.createdAt > existing.createdAt ? incoming : existing;
    }
  }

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

  return {
    ...base,
    format,
    bitrate: base.bitrate || existing.bitrate || incoming.bitrate,
    mime: base.mime || existing.mime || incoming.mime,
    deleted: isDeleted,
    seenEventIds: Array.from(ids),
    seenPubkeys: Array.from(pubkeys),
    fallbackUrls: fallbackUrls.size > 0 ? Array.from(fallbackUrls) : undefined,
    duplicatesCount: pubkeys.size > 1 ? pubkeys.size : undefined
  };
};

const mergeTrackBatches = (
  newTracksBatch: Track[], 
  existingTracks: Track[], 
  currentPubkey: string | undefined
): Track[] => {
  if (newTracksBatch.length === 0) return existingTracks;

  const sha256Map = new Map<string, number>();
  const idMap = new Map<string, number>();
  const identityMap = new Map<string, number>();

  existingTracks.forEach((t, idx) => {
    if (t.sha256) sha256Map.set(t.sha256, idx);
    idMap.set(t.id, idx);
    if (t.eventKind === 36787 && t.dTag) {
      identityMap.set(`36787:${t.pubkey}:${t.dTag}`, idx);
    }
  });

  const resultTracks = [...existingTracks];
  const trulyNew: Track[] = [];

  newTracksBatch.forEach(incoming => {
    let existingIdx = -1;
    if (incoming.sha256 && sha256Map.has(incoming.sha256)) {
      existingIdx = sha256Map.get(incoming.sha256)!;
    } else if (idMap.has(incoming.id)) {
      existingIdx = idMap.get(incoming.id)!;
    } else if (incoming.eventKind === 36787 && incoming.dTag) {
      const key = `36787:${incoming.pubkey}:${incoming.dTag}`;
      if (identityMap.has(key)) {
        existingIdx = identityMap.get(key)!;
      }
    }

    if (existingIdx !== -1) {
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
      const newIdx = resultTracks.length + trulyNew.length - 1;
      if (incoming.sha256) sha256Map.set(incoming.sha256, newIdx);
      idMap.set(incoming.id, newIdx);
      if (incoming.eventKind === 36787 && incoming.dTag) {
        identityMap.set(`36787:${incoming.pubkey}:${incoming.dTag}`, newIdx);
      }
    }
  });

  const merged = [...trulyNew, ...resultTracks];
  const seenIds = new Set<string>();
  return merged.filter(t => {
    if (seenIds.has(t.id)) return false;
    seenIds.add(t.id);
    return true;
  });
};

self.onmessage = (event: MessageEvent) => {
  const { newTracksBatch, existingTracks, currentPubkey, audioSettings } = event.data;
  const merged = mergeTrackBatches(newTracksBatch, existingTracks, currentPubkey);
  const albums = groupTracksIntoAlbums(merged, audioSettings, currentPubkey);
  
  // Calculate topTracks efficiently using pre-existing duplicatesCount
  const topTracks = [...merged]
    .filter(t => !t.deleted)
    .sort((a, b) => (b.duplicatesCount || 1) - (a.duplicatesCount || 1))
    .slice(0, 50);

  self.postMessage({ type: 'merged', mergedTracks: merged, albums, topTracks });
};
