// Web Worker for ID3 Parsing and Magic Fixes calculations
declare const importScripts: (...urls: string[]) => void;
declare const jsmediatags: any;
declare const lamejs: any;

// Helper to decode ID3 Text frames based on encoding byte
function parseTextFrame(frameData: Uint8Array): string {
  if (frameData.length <= 1) return "";
  const encoding = frameData[0];
  const stringData = frameData.subarray(1);
  
  try {
    let decoder: TextDecoder;
    if (encoding === 0) {
      decoder = new TextDecoder("windows-1252");
    } else if (encoding === 1) {
      decoder = new TextDecoder("utf-16");
    } else if (encoding === 2) {
      decoder = new TextDecoder("utf-16be");
    } else if (encoding === 3) {
      decoder = new TextDecoder("utf-8");
    } else {
      decoder = new TextDecoder("utf-8");
    }
    const decoded = decoder.decode(stringData);
    return decoded.replace(/\0+$/, "").trim();
  } catch (e) {
    return "";
  }
}

// Helper to extract embedded cover art image from ID3 APIC frame
function parseAPICFrame(frameData: Uint8Array): string | undefined {
  if (frameData.length < 10) return undefined;
  
  try {
    let mimeEnd = 1;
    while (mimeEnd < frameData.length && frameData[mimeEnd] !== 0) {
      mimeEnd++;
    }
    const mimeTypeBytes = frameData.subarray(1, mimeEnd);
    const mimeType = new TextDecoder("ascii").decode(mimeTypeBytes) || "image/jpeg";
    
    let imgStart = -1;
    const startSearch = mimeEnd + 2;
    
    for (let i = startSearch; i < frameData.length - 3; i++) {
      if (frameData[i] === 0xFF && frameData[i+1] === 0xD8 && frameData[i+2] === 0xFF) {
        imgStart = i;
        break;
      }
      if (frameData[i] === 0x89 && frameData[i+1] === 0x50 && frameData[i+2] === 0x4E && frameData[i+3] === 0x47) {
        imgStart = i;
        break;
      }
      if (frameData[i] === 0x47 && frameData[i+1] === 0x49 && frameData[i+2] === 0x46) {
        imgStart = i;
        break;
      }
    }
    
    if (imgStart !== -1) {
      const imgData = frameData.subarray(imgStart);
      const blob = new Blob([imgData], { type: mimeType });
      return URL.createObjectURL(blob);
    }
  } catch (e) {
    // Fail silently in worker
  }
  return undefined;
}

// Global Parser function to grab tag structures from sliced binary arrays
async function parseID3Tags(file: Blob): Promise<any> {
  const tags: any = {};
  
  try {
    const sliceSize = Math.min(file.size, 5 * 1024 * 1024); // slice first 5MB
    const buffer = await file.slice(0, sliceSize).arrayBuffer();
    const bytes = new Uint8Array(buffer);
    
    if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) {
      return tags;
    }
    
    const majorVersion = bytes[3];
    const tagSize = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
    tags.tagSize = tagSize + 10;
    
    let offset = 10;
    const end = Math.min(tagSize + 10, bytes.length);
    
    while (offset < end - 10) {
      if (bytes[offset] === 0) break;
      
      let frameId = "";
      for (let i = 0; i < 4; i++) {
        const charCode = bytes[offset + i];
        if ((charCode >= 65 && charCode <= 90) || (charCode >= 48 && charCode <= 57)) {
          frameId += String.fromCharCode(charCode);
        } else {
          break;
        }
      }
      
      if (frameId.length < 4) break;
      
      const b0 = bytes[offset + 4];
      const b1 = bytes[offset + 5];
      const b2 = bytes[offset + 6];
      const b3 = bytes[offset + 7];
      
      let frameSize = 0;
      if (majorVersion === 4) {
        frameSize = ((b0 & 0x7f) << 21) | ((b1 & 0x7f) << 14) | ((b2 & 0x7f) << 7) | (b3 & 0x7f);
      } else {
        frameSize = (b0 << 24) | (b1 << 16) | (b2 << 8) | b3;
      }
      
      if (frameSize <= 0 || offset + 10 + frameSize > bytes.length) {
        break;
      }
      
      const frameData = bytes.subarray(offset + 10, offset + 10 + frameSize);
      
      if (frameId === "TIT2") {
        tags.title = parseTextFrame(frameData);
      } else if (frameId === "TPE1") {
        tags.artist = parseTextFrame(frameData);
      } else if (frameId === "TPE2") {
        tags.albumArtist = parseTextFrame(frameData);
      } else if (frameId === "TALB") {
        tags.album = parseTextFrame(frameData);
      } else if (frameId === "TRCK") {
        tags.trackNumber = parseTextFrame(frameData);
      } else if (frameId === "TPOS") {
        const rawDisk = parseTextFrame(frameData);
        const d = rawDisk.split('/')[0];
        if (rawDisk !== '1' && rawDisk !== '1/1') tags.discNumber = d;
      } else if (frameId === "TCON") {
        const parsedGenre = parseTextFrame(frameData);
        tags.genre = parsedGenre.replace(/^\(\d+\)/, "").trim();
      } else if (frameId === "TYER" || frameId === "TDRC") {
        const parsedYear = parseTextFrame(frameData);
        if (parsedYear) {
          const match = parsedYear.match(/\d{4}/);
          if (match) tags.year = match[0];
        }
      } else if (frameId === "APIC") {
        tags.coverUrl = parseAPICFrame(frameData);
      }
      
      offset += 10 + frameSize;
    }
  } catch (err) {
    // Fail silently in worker
  }
  
  return tags;
}

// Load jsmediatags in worker
let jsmediatagsLoaded = false;
try {
  importScripts('https://cdnjs.cloudflare.com/ajax/libs/jsmediatags/3.9.5/jsmediatags.min.js');
  jsmediatagsLoaded = true;
} catch (e) {
  console.warn('Worker: Failed to load jsmediatags', e);
}

// Load lamejs in worker
let lamejsLoaded = false;
try {
  importScripts('https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js');
  lamejsLoaded = true;
  console.log('Worker: lamejs loaded from primary CDN');
} catch (e) {
  try {
    importScripts('https://cdnjs.cloudflare.com/ajax/libs/lamejs/1.2.1/lame.min.js');
    lamejsLoaded = true;
    console.log('Worker: lamejs loaded from fallback CDN');
  } catch (e2) {
    console.error('Worker: Failed to load lamejs from all CDNs', e2);
  }
}

function encodeMp3(leftChannel: Float32Array, rightChannel: Float32Array, sampleRate: number, bitrate: number): ArrayBuffer {
  if (!lamejsLoaded || typeof lamejs === 'undefined') {
    throw new Error('lamejs not loaded');
  }

  const mp3encoder = new lamejs.Mp3Encoder(2, sampleRate, bitrate);
  const mp3Data: Uint8Array[] = [];

  // Convert Float32 to Int16
  const leftInt16 = new Int16Array(leftChannel.length);
  const rightInt16 = new Int16Array(rightChannel.length);

  for (let i = 0; i < leftChannel.length; i++) {
    // Clamp and scale
    const l = Math.max(-1, Math.min(1, leftChannel[i]));
    const r = Math.max(-1, Math.min(1, rightChannel[i]));
    leftInt16[i] = l < 0 ? l * 0x8000 : l * 0x7FFF;
    rightInt16[i] = r < 0 ? r * 0x8000 : r * 0x7FFF;
  }

  const sampleBlockSize = 1152;
  for (let i = 0; i < leftInt16.length; i += sampleBlockSize) {
    const leftChunk = leftInt16.subarray(i, i + sampleBlockSize);
    const rightChunk = rightInt16.subarray(i, i + sampleBlockSize);
    const mp3buf = mp3encoder.encodeBuffer(leftChunk, rightChunk);
    if (mp3buf.length > 0) {
      mp3Data.push(new Uint8Array(mp3buf));
    }
  }

  const mp3buf = mp3encoder.flush();
  if (mp3buf.length > 0) {
    mp3Data.push(new Uint8Array(mp3buf));
  }

  // Concatenate chunks
  const totalLength = mp3Data.reduce((acc, curr) => acc + curr.length, 0);
  const finalMp3 = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of mp3Data) {
    finalMp3.set(chunk, offset);
    offset += chunk.length;
  }

  return finalMp3.buffer;
}

async function parseAudioMetadata(file: File): Promise<any> {
  const result: any = {};
  
  if (jsmediatagsLoaded && typeof jsmediatags !== 'undefined') {
    try {
      const tags: any = await new Promise((resolve, reject) => {
        jsmediatags.read(file, {
          onSuccess: (tag: any) => resolve(tag.tags),
          onError: (error: any) => reject(error)
        });
      });
      
      if (tags) {
        if (tags.title) result.title = tags.title;
        if (tags.artist) result.artist = tags.artist;
        if (tags.band) result.albumArtist = tags.band;
        if (tags.album) result.album = tags.album;
        if (tags.genre) result.genre = tags.genre;
        if (tags.track) result.trackNumber = tags.track.toString();
        if (tags.disk) {
          const d = tags.disk.toString();
          if (d !== '1' && d !== '1/1') result.discNumber = d;
        }
        if (tags.year) result.year = tags.year.toString();
        
        // Supplement missing info from our more robust local parser
        const id3v2 = await parseID3Tags(file);
        if (id3v2.tagSize) result.tagSize = id3v2.tagSize;
        if (!result.albumArtist && id3v2.albumArtist) result.albumArtist = id3v2.albumArtist;
        if (!result.year && id3v2.year) result.year = id3v2.year;
        if (!result.discNumber && id3v2.discNumber && id3v2.discNumber !== '1' && id3v2.discNumber !== '1/1') result.discNumber = id3v2.discNumber;
        if (!result.trackNumber && id3v2.trackNumber) result.trackNumber = id3v2.trackNumber;

        if (tags.picture) {
          try {
            const { data, format } = tags.picture;
            const byteArray = new Uint8Array(data);
            const blob = new Blob([byteArray], { type: format });
            result.coverUrl = URL.createObjectURL(blob);
          } catch (picErr) {
            // Handled
          }
        }
        return result;
      }
    } catch (err) {
      // jsmediatags failed, fall back
    }
  }

  try {
    const fallbackTags = await parseID3Tags(file);
    return fallbackTags;
  } catch (fallbackErr) {
    // Handled
  }
  return result;
}

// Calculate Magic Fixes
function calculateMagicFixes(queue: any[]): { finalFixes: any[], fixCount: number } {
  const fixes: { id: string, updates: any }[] = [];
  let fixCount = 0;
  
  // Group by album
  const albumGroups = new Map<string, any[]>();
  queue.forEach(item => {
    const albumName = item.album || 'Single';
    if (!albumGroups.has(albumName)) albumGroups.set(albumName, []);
    albumGroups.get(albumName)!.push(item);
  });

  albumGroups.forEach((items, albumName) => {
    if (albumName === 'Single' || items.length < 2) return;

    // Detect compilation
    const artistTags = new Set(items.map(i => i.artist).filter(Boolean));
    const realArtists = new Set(Array.from(artistTags).filter(a => a !== 'Various Artists'));
    const hasAlbumArtist = items.some(i => i.albumArtist);
    if (realArtists.size > 1 && !hasAlbumArtist) {
      items.forEach(item => {
        if (item.albumArtist !== 'Various Artists') {
          fixes.push({ id: item.id, updates: { albumArtist: 'Various Artists' } });
          fixCount++;
        }
      });
    }

    // Propagate Genre
    const genreCounts = new Map<string, number>();
    items.forEach(i => {
      if (i.genre) genreCounts.set(i.genre, (genreCounts.get(i.genre) || 0) + 1);
    });
    let dominantGenre = '';
    let maxGenreCount = 0;
    genreCounts.forEach((count, genre) => {
      if (count > maxGenreCount) { maxGenreCount = count; dominantGenre = genre; }
    });
    if (maxGenreCount >= items.length / 2 && dominantGenre) {
      items.forEach(item => {
        if (!item.genre) {
          fixes.push({ id: item.id, updates: { genre: dominantGenre } });
          fixCount++;
        }
      });
    }

    // Propagate Year
    const yearCounts = new Map<string, number>();
    items.forEach(i => {
      if (i.year) yearCounts.set(i.year, (yearCounts.get(i.year) || 0) + 1);
    });
    let dominantYear = '';
    let maxYearCount = 0;
    yearCounts.forEach((count, year) => {
      if (count > maxYearCount) { maxYearCount = count; dominantYear = year; }
    });
    if (maxYearCount >= items.length / 2 && dominantYear) {
      items.forEach(item => {
        if (!item.year) {
          fixes.push({ id: item.id, updates: { year: dominantYear } });
          fixCount++;
        }
      });
    }

    // Propagate Cover Art
    const coverArt = items.find(i => i.coverUrl)?.coverUrl;
    if (coverArt) {
      items.forEach(item => {
        if (!item.coverUrl) {
          fixes.push({ id: item.id, updates: { coverUrl: coverArt } });
          fixCount++;
        }
      });
    }
    
    // Infer Artist (if not compilation)
    if (realArtists.size === 1) {
      const dominantArtist = Array.from(realArtists)[0];
      items.forEach(item => {
        if (item.artist === 'Various Artists' || !item.artist) {
          fixes.push({ id: item.id, updates: { artist: dominantArtist } });
          fixCount++;
        }
      });
    }
  });

  const consolidatedFixes = new Map<string, any>();
  fixes.forEach(fix => {
    const existing = consolidatedFixes.get(fix.id) || {};
    consolidatedFixes.set(fix.id, { ...existing, ...fix.updates });
  });

  const finalFixes = Array.from(consolidatedFixes.entries()).map(([id, updates]) => ({ id, updates }));
  return { finalFixes, fixCount };
}

self.onmessage = async (e: MessageEvent) => {
  const { type, data } = e.data;
  
  if (type === 'parseMetadata') {
    const { file, id } = data;
    try {
      const tags = await parseAudioMetadata(file);
      self.postMessage({ type: 'metadataResult', data: { id, tags } });
    } catch (err: any) {
      self.postMessage({ type: 'metadataError', data: { id, error: err?.message || 'Parse error' } });
    }
  } else if (type === 'calculateMagicFixes') {
    const { queue } = data;
    try {
      const result = calculateMagicFixes(queue);
      self.postMessage({ type: 'magicFixesResult', data: result });
    } catch (err: any) {
      self.postMessage({ type: 'magicFixesError', data: { error: err?.message || 'Calculate error' } });
    }
  } else if (type === 'encodeMp3') {
    const { leftChannel, rightChannel, sampleRate, bitrate, id } = data;
    try {
      const buffer = encodeMp3(leftChannel, rightChannel, sampleRate, bitrate);
      (self as any).postMessage({ type: 'encodeMp3Result', data: { id, buffer } }, [buffer]);
    } catch (err: any) {
      (self as any).postMessage({ type: 'encodeMp3Error', data: { id, error: err?.message || 'Encoding error' } });
    }
  } else if (type === 'check-ready') {
    const { id } = data;
    if (lamejsLoaded) {
      (self as any).postMessage({ type: 'ready-confirmed', data: { id } });
    } else {
      (self as any).postMessage({ type: 'encodeMp3Error', data: { id, error: 'lamejs not loaded' } });
    }
  }
};
