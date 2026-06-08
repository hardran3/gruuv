/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Helper to decode ID3 Text frames based on encoding byte
export function parseTextFrame(frameData: Uint8Array): string {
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
    console.error("Failed to decode ID3 text frame:", e);
    return "";
  }
}

// Helper to extract embedded cover art image from ID3 APIC frame
export function parseAPICFrame(frameData: Uint8Array): string | undefined {
  if (frameData.length < 10) return undefined;
  
  try {
    // 1. Find null terminator for MIME type (starts at offset 1)
    let mimeEnd = 1;
    while (mimeEnd < frameData.length && frameData[mimeEnd] !== 0) {
      mimeEnd++;
    }
    const mimeTypeBytes = frameData.subarray(1, mimeEnd);
    const mimeType = new TextDecoder("ascii").decode(mimeTypeBytes) || "image/jpeg";
    
    // 2. Discover image start offset using JPEG/PNG/GIF signature search.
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
    console.error("Failed parsing APIC cover-art frame:", e);
  }
  return undefined;
}

// Global Parser function to grab tag structures from sliced binary arrays
export async function parseID3Tags(file: File): Promise<{
  title?: string;
  artist?: string;
  albumArtist?: string;
  album?: string;
  genre?: string;
  coverUrl?: string;
  trackNumber?: string;
  discNumber?: string;
  year?: string;
  tagSize?: number;
}> {
  const tags: {
    title?: string;
    artist?: string;
    albumArtist?: string;
    album?: string;
    genre?: string;
    coverUrl?: string;
    trackNumber?: string;
    discNumber?: string;
    year?: string;
    tagSize?: number;
  } = {};
  
  try {
    const sliceSize = Math.min(file.size, 5 * 1024 * 1024); // slice first 5MB
    const buffer = await file.slice(0, sliceSize).arrayBuffer();
    const bytes = new Uint8Array(buffer);
    
    if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) {
      return tags;
    }
    
    const majorVersion = bytes[3];
    const tagSize = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
    tags.tagSize = tagSize + 10; // Header is 10 bytes
    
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
    console.warn("Studio Tag Parser error:", err);
  }
  
  return tags;
}

export async function parseAudioMetadata(file: File): Promise<{
  title?: string;
  artist?: string;
  albumArtist?: string;
  album?: string;
  genre?: string;
  coverUrl?: string;
  trackNumber?: string;
  discNumber?: string;
  year?: string;
  tagSize?: number;
}> {
  const result: {
    title?: string;
    artist?: string;
    albumArtist?: string;
    album?: string;
    genre?: string;
    coverUrl?: string;
    trackNumber?: string;
    discNumber?: string;
    year?: string;
    tagSize?: number;
  } = {};
  
  const jsmediatags = (window as any).jsmediatags;
  if (jsmediatags) {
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
        if (tags.band) result.albumArtist = tags.band; // jsmediatags maps TPE2 to 'band'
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
            console.warn('Error parsing embedded picture bytes:', picErr);
          }
        }
        return result;
      }
    } catch (err) {
      console.warn('jsmediatags parse failed, using offline fallback:', err);
    }
  }

  try {
    const fallbackTags = await parseID3Tags(file);
    return fallbackTags;
  } catch (fallbackErr) {
    console.warn('Fallback tag parser failed:', fallbackErr);
  }
  return result;
}

export const getAudioDuration = (audioFile: File): Promise<number> => {
  return new Promise((resolve) => {
    const audioUrl = URL.createObjectURL(audioFile);
    const audio = new Audio();
    audio.src = audioUrl;
    
    let resolved = false;
    const timeout = setTimeout(() => {
      if (!resolved) {
        resolved = true;
        cleanup();
        resolve(240);
      }
    }, 2000);

    const cleanup = () => {
      clearTimeout(timeout);
      try {
        audio.pause();
      } catch (_) {}
      audio.src = "";
      try {
        audio.load();
      } catch (_) {}
      try {
        URL.revokeObjectURL(audioUrl);
      } catch (_) {}
    };

    audio.addEventListener('loadedmetadata', () => {
      if (!resolved) {
        resolved = true;
        const duration = audio.duration;
        cleanup();
        resolve(duration);
      }
    });

    audio.addEventListener('error', () => {
      if (!resolved) {
        resolved = true;
        cleanup();
        resolve(240);
      }
    });
  });
};
