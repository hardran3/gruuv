import { Track, Playlist, Comment, Zap } from '../../types';

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const cleanHex = hex.startsWith('0x') ? hex.slice(2) : hex;
  const bytes = new Uint8Array(cleanHex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(cleanHex.substr(i * 2, 2), 16);
  }
  return bytes;
}

// Standard public relays and Blossom servers
export const DEFAULT_RELAYS: string[] = [
  'wss://relay.primal.net',
  'wss://nos.lol',
  'wss://relay.damus.io',
  'wss://nostr.mom',
  'wss://drops.basspistol.org'
];

export const BLASTR_RELAY = 'wss://sendit.nosflare.com';

export const DEFAULT_BLOSSOM_SERVERS: string[] = [
  'https://blossom.primal.net',
  'https://blossom.band',
  'https://24242.io',
  'https://cdn.nostrcheck.me',
  'https://blossom.azzamo.media',
  'https://blossom.ditto.pub'
];

export const DEFAULT_ALBUM_ART = `data:image/svg+xml,%3Csvg%20width%3D%22200%22%20height%3D%22200%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Crect%20width%3D%2224%22%20height%3D%2224%22%20fill%3D%22%2312121A%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%2210%22%20fill%3D%22%231A1A24%22%20stroke%3D%22%23333%22%20stroke-width%3D%220.5%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%228%22%20stroke%3D%22%23222%22%20stroke-width%3D%220.5%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%226%22%20stroke%3D%22%23222%22%20stroke-width%3D%220.5%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%224%22%20stroke%3D%22%23222%22%20stroke-width%3D%220.5%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%222.5%22%20fill%3D%22%23F97316%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%220.8%22%20fill%3D%22%2312121A%22%2F%3E%3C%2Fsvg%3E`;

// In-memory mock/local cache database for user edits without real extension keys
export const _localTracks: Track[] = [];
export const _localPlaylists: Playlist[] = [];
export const _localComments: Record<string, Comment[]> = {};
export const _localZaps: Record<string, Zap[]> = {};

export function sanitizeArtworkUrl(url?: string): string {
  if (!url) return '';
  const STALE_ART_ID = '1514525253161-7a46d19cd819';
  if (url.includes(STALE_ART_ID) || url.startsWith('blob:')) {
    return '';
  }
  return url;
}

// XMLHttpRequests helper to allow accurate progress dispatching for large audio block uploads
export async function uploadWithXHR(
  url: string,
  method: 'PUT' | 'POST',
  body: any,
  headers: Record<string, string>,
  onProgress?: (percent: number) => void
): Promise<any> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    
    // Set custom headers
    Object.entries(headers).forEach(([key, value]) => {
      xhr.setRequestHeader(key, value);
    });

    // Wire up progress
    if (onProgress && xhr.upload) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          const percent = Math.round((event.loaded / event.total) * 100);
          onProgress(percent);
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const res = JSON.parse(xhr.responseText);
          resolve(res);
        } catch (_) {
          resolve(xhr.responseText);
        }
      } else {
        reject(new Error(`Server responded with status ${xhr.status}`));
      }
    };

    xhr.onerror = () => reject(new Error('Network connection error.'));
    xhr.send(body);
  });
}
