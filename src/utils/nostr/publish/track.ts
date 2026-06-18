/**
 * Nostr track publishing functions (Kind 36787).
 */
import { hexToBytes, sanitizeArtworkUrl, _localTracks } from '../constants';
import { finalizeEvent } from 'nostr-tools/pure';
import { Track, NostrProfile, PublishReport, UploadReport } from '../../../types';
import type { NostrBlossomManager } from '../index';

export async function publishTrack(
  core: NostrBlossomManager,
  mirroredImages: Set<string>,
  trackData: Omit<Track, 'id' | 'createdAt' | 'pubkey' | 'zapsCount' | 'likesCount' | 'commentsCount' | 'source'>,
  authorProfile: { pubkey: string; name: string },
  uploadReport?: UploadReport,
  tempPrivKey?: string,
  skipMirror?: boolean
): Promise<Track> {
  const timestamp = Math.floor(Date.now() / 1000);
  const eventId = 'ntrk-' + Math.random().toString(36).substr(2, 9) + timestamp;
  const dTag = trackData.dTag || `track-${Math.random().toString(36).substr(2, 9)}`;

  const track: Track = {
    ...trackData,
    image: sanitizeArtworkUrl(trackData.image),
    id: eventId,
    dTag: dTag,
    eventKind: 36787,
    pubkey: authorProfile.pubkey || 'local-user-pubkey',
    createdAt: timestamp,
    source: authorProfile.pubkey ? 'nostr' : 'local',
    zapsCount: 0,
    likesCount: 0,
    commentsCount: 0,
    lastUploadReport: uploadReport
  };

  let signedEvent: any = null;
  const fallbackAudioUrls: string[] = trackData.fallbackUrls ? [...trackData.fallbackUrls] : [];
  const allMirrorResults: Array<{ server: string; status: 'ok' | 'skipped' | 'failed'; message?: string }> = [];

  try {
    let resolvedSha256 = track.sha256;
    if (!resolvedSha256 && track.url) {
      const hex64Match = track.url.match(/\/([0-9a-fA-F]{64})(?:\.[^.]+)?$/i);
      if (hex64Match) {
        resolvedSha256 = hex64Match[1].toLowerCase();
        track.sha256 = resolvedSha256;
      }
    }

    if (!skipMirror) {
      if (track.url && resolvedSha256) {
        const audioResults = await core.mirrorToAllBlossomServers(track.url, resolvedSha256, tempPrivKey, track.size);
        allMirrorResults.push(...audioResults);
        audioResults.forEach(r => {
          if (r.status === 'ok' || (r.status === 'skipped' && r.message !== 'Source server')) {
            fallbackAudioUrls.push(`${r.server}/${resolvedSha256}`);
          }
        });
      }
      if (track.image && track.image.startsWith('http')) {
        const coverMatch = track.image.match(/([a-f0-9]{64})/i);
        if (coverMatch) {
          const coverHash = coverMatch[1].toLowerCase();
          if (!mirroredImages.has(coverHash)) {
            const coverResults = await core.mirrorToAllBlossomServers(track.image, coverHash, tempPrivKey);
            coverResults.forEach(r => { r.message = `[cover] ${r.message || r.status}`; });
            allMirrorResults.push(...coverResults);
            mirroredImages.add(coverHash);
          }
        }
      }
    }
  } catch (e) {
    console.warn('Mirroring error (non-fatal):', e);
  }

  if (track.lastUploadReport && allMirrorResults.length > 0) {
    track.lastUploadReport.mirrorResults = allMirrorResults;
  } else if (uploadReport && allMirrorResults.length > 0) {
    uploadReport.mirrorResults = allMirrorResults;
    track.lastUploadReport = uploadReport;
  }

  const buildRawEvent = (pubkey: string) => {
    const raw: any = {
      kind: 36787,
      created_at: timestamp,
      content: `${track.artist} - ${track.title}`,
      pubkey,
      tags: [
        ['d', dTag], ['url', track.url], ['title', track.title], ['artist', track.artist],
        ['album', track.album], ['duration', String(track.duration)], ['size', String(track.size)],
        ['alt', `Song: ${track.title} - ${track.artist}`], ['t', 'music'], ['t', 'gruuv']
      ]
    };

    const formatMatch = track.url.match(/\.([^.]+)$/);
    const determinedFormat = track.format || (formatMatch ? formatMatch[1].toLowerCase() : 'mp3');
    raw.tags.push(['format', determinedFormat]);

    if (track.albumArtist) raw.tags.push(['albumArtist', track.albumArtist]);
    if (track.mime) raw.tags.push(['m', track.mime]);
    if (track.bitrate) raw.tags.push(['bitrate', track.bitrate]);
    if (track.trackNumber) raw.tags.push(['track_number', track.trackNumber]);
    if (track.discNumber && track.discNumber !== '1' && track.discNumber !== '1/1') {
      raw.tags.push(['disc_number', track.discNumber]);
    }
    if (track.genre) { raw.tags.push(['genre', track.genre]); raw.tags.push(['t', track.genre.toLowerCase()]); }
    if (track.image) raw.tags.push(['image', track.image]);
    if (track.sha256) raw.tags.push(['x', track.sha256]);
    if (track.year) raw.tags.push(['released', `${track.year}-01-01`]);

    const getHostOrigin = (urlStr?: string): string | null => {
      if (!urlStr) return null;
      try {
        const parsed = new URL(urlStr);
        const hostLower = parsed.hostname.toLowerCase();
        if (hostLower.includes('blossom.band')) return 'https://blossom.band';
        if (hostLower.includes('azzamo.media')) return 'https://blossom.azzamo.media';
        const parts = parsed.hostname.split('.');
        if (parts.length > 2 && parts[0].length >= 50) { parts.shift(); parsed.hostname = parts.join('.'); }
        return `${parsed.protocol}//${parsed.host}`;
      } catch { return null; }
    };

    const sourceOrigin = getHostOrigin(track.url);
    const uniqueFallbacks = Array.from(new Set(fallbackAudioUrls)).filter(url => {
      const cleanF = url.replace(/\/+$/, '').toLowerCase();
      const cleanT = track.url.replace(/\/+$/, '').toLowerCase();
      if (cleanF === cleanT) return false;
      const fallbackOrigin = getHostOrigin(url);
      if (sourceOrigin && fallbackOrigin && sourceOrigin.toLowerCase().trim() === fallbackOrigin.toLowerCase().trim()) return false;
      return true;
    });
    uniqueFallbacks.forEach(url => raw.tags.push(['fallback', url]));
    return raw;
  };

  if (!core.activeProfile?.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try {
      const ext = (window as any).nostr;
      const pubkey = await ext.getPublicKey();
      signedEvent = await ext.signEvent(buildRawEvent(pubkey));
    } catch (err) {
      console.warn('Publish track extension sign failed, trying local...', err);
    }
  }

  if (!signedEvent && core.activeProfile?.privkey) {
    try {
      const skBytes = hexToBytes(core.activeProfile.privkey);
      signedEvent = finalizeEvent(buildRawEvent(core.activeProfile.pubkey), skBytes);
    } catch (err) {
      console.error('Failed to sign track event locally:', err);
    }
  }

  if (signedEvent) {
    const report = await core.publishWithConfirmation(signedEvent);
    track.id = dTag;
    track.pubkey = signedEvent.pubkey;
    track.source = 'nostr';
    track.lastPublishReport = report;
    const publishedId = signedEvent.id;
    core.recentlyPublishedIds.add(publishedId);
    setTimeout(() => core.recentlyPublishedIds.delete(publishedId), 30000);
    _localTracks.unshift(track);
    return track;
  }

  _localTracks.unshift(track);
  return track;
}

export async function softDeleteTrack(core: NostrBlossomManager, track: Track): Promise<Track> {
  const timestamp = Math.floor(Date.now() / 1000);
  const dTag = track.dTag || `track-${Math.random().toString(36).substr(2, 9)}`;

  const trackData: Omit<Track, 'id' | 'createdAt' | 'pubkey' | 'zapsCount' | 'likesCount' | 'commentsCount' | 'source'> = {
    title: track.title, artist: track.artist, album: track.album, url: track.url,
    duration: track.duration, size: track.size, image: track.image, sha256: track.sha256,
    year: track.year, genre: track.genre, trackNumber: track.trackNumber, discNumber: track.discNumber,
    dTag: dTag, deleted: true
  };

  const buildRawEvent = (pubkey: string) => {
    const raw: any = {
      kind: 36787, created_at: timestamp,
      content: `Track removed from library - ${track.title} by ${track.artist}`,
      pubkey,
      tags: [
        ['d', dTag], ['url', track.url], ['title', track.title], ['artist', track.artist],
        ['album', track.album], ['duration', String(track.duration)], ['size', String(track.size)],
        ['deleted'], ['t', 'gruuv']
      ]
    };
    if (track.image) raw.tags.push(['image', track.image]);
    if (track.sha256) raw.tags.push(['x', track.sha256]);
    if (track.year) raw.tags.push(['released', `${track.year}-01-01`]);
    if (track.trackNumber) raw.tags.push(['track_number', track.trackNumber]);
    if (track.discNumber && track.discNumber !== '1' && track.discNumber !== '1/1') raw.tags.push(['disc_number', track.discNumber]);
    if (track.genre) { raw.tags.push(['genre', track.genre]); raw.tags.push(['t', track.genre.toLowerCase()]); }
    return raw;
  };

  let signedEvent: any = null;
  if (!core.activeProfile?.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try { signedEvent = await (window as any).nostr.signEvent(buildRawEvent(await (window as any).nostr.getPublicKey())); }
    catch (err) { console.warn('Extension soft-delete failed, trying local...', err); }
  }
  if (!signedEvent && core.activeProfile?.privkey) {
    try { signedEvent = finalizeEvent(buildRawEvent(core.activeProfile.pubkey), hexToBytes(core.activeProfile.privkey)); }
    catch (err) { console.error('Local soft-delete signing failed:', err); }
  }

  if (signedEvent) {
    await core.publishWithConfirmation(signedEvent);
    return { ...trackData, id: signedEvent.id, pubkey: signedEvent.pubkey, createdAt: timestamp, source: 'nostr', zapsCount: 0, likesCount: 0, commentsCount: 0, deleted: true };
  }
  throw new Error('Failed to sign deletion event.');
}

export async function broadcastExistingTrack(core: NostrBlossomManager, track: Track, profile: NostrProfile): Promise<PublishReport | null> {
  const rawEvent: any = {
    kind: track.eventKind || 36787, created_at: track.createdAt,
    content: `${track.artist} - ${track.title}`, pubkey: track.pubkey,
    tags: [
      ['d', track.dTag || track.id], ['url', track.url], ['title', track.title],
      ['artist', track.artist], ['album', track.album], ['duration', String(track.duration)],
      ['size', String(track.size)], ['alt', `Song: ${track.title} - ${track.artist}`],
      ['t', 'music'], ['t', 'gruuv']
    ]
  };
  const formatMatch = track.url.match(/\.([^.]+)$/);
  if (formatMatch) rawEvent.tags.push(['format', formatMatch[1].toLowerCase()]);
  else rawEvent.tags.push(['format', 'mp3']);
  if (track.trackNumber) rawEvent.tags.push(['track_number', track.trackNumber]);
  if (track.discNumber && track.discNumber !== '1' && track.discNumber !== '1/1') rawEvent.tags.push(['disc_number', track.discNumber]);
  if (track.genre) { rawEvent.tags.push(['genre', track.genre]); rawEvent.tags.push(['t', track.genre.toLowerCase()]); }
  if (track.image) rawEvent.tags.push(['image', track.image]);
  if (track.sha256) rawEvent.tags.push(['x', track.sha256]);
  if (track.year) rawEvent.tags.push(['released', `${track.year}-01-01`]);

  let signedEvent: any = null;
  if (!core.activeProfile?.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try { signedEvent = await (window as any).nostr.signEvent(rawEvent); }
    catch (e) { console.warn('Manual broadcast signing failed via extension'); }
  }
  if (!signedEvent && profile.privkey) {
    try { signedEvent = finalizeEvent(rawEvent, hexToBytes(profile.privkey)); }
    catch (e) { console.error('Manual broadcast signing failed locally'); }
  }
  if (signedEvent) return await core.publishWithConfirmation(signedEvent);
  return null;
}

export async function retryBroadcast(core: NostrBlossomManager, trackData: any, authorProfile: NostrProfile): Promise<PublishReport | null> {
  const mockTrack: Track = {
    ...trackData, id: trackData.dTag || trackData.id, source: 'nostr',
    createdAt: Math.floor(Date.now() / 1000), zapsCount: 0, likesCount: 0, commentsCount: 0
  };
  return broadcastExistingTrack(core, mockTrack, authorProfile);
}
