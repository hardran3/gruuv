import { hexToBytes, uploadWithXHR, DEFAULT_BLOSSOM_SERVERS } from './constants';
import { finalizeEvent } from 'nostr-tools/pure';
import { UploadReport } from '../../types';
import type { NostrBlossomManager } from './index';

export class BlossomManager {
  constructor(private core: NostrBlossomManager) {}

  public async fetchAndUploadToBlossom(url: string): Promise<string> {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Failed to fetch image: ${response.statusText}`);
      const blob = await response.blob();
      const filename = url.split('/').pop()?.split('?')[0] || 'avatar.png';
      const file = new File([blob], filename, { type: blob.type });
      
      const arrayBuffer = await file.arrayBuffer();
      const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const sha256Hex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');

      const uploadReport = await this.uploadToBlossom(file, sha256Hex);
      return uploadReport.url;
    } catch (err) {
      console.error('Failed to fetch and upload to Blossom:', err);
      throw err;
    }
  }

  public async getBlossomAuthEventAndHeader(
    operation: 'upload' | 'mirror' | 'delete',
    sha256Hex?: string,
    targetServerUrl?: string,
    file?: { name: string; type: string; size: number },
    tempPrivKey?: string,
    method?: string,
    fullUrl?: string,
    sourceUrl?: string
  ): Promise<{ header: string; event: any }> {
    const timestamp = Math.floor(Date.now() / 1000);
    const expiration = timestamp + 3600;
    const cleanServerUrl = targetServerUrl?.replace(/\/+$/, '');

    // For mirror operation, BUD-04 specifies that the action/verb (t tag) is 'upload'
    const authAction = operation === 'mirror' ? 'upload' : operation;

    const tags: string[][] = [
      ['t', authAction],
      ['expiration', String(expiration)]
    ];

    if (file) {
      tags.push(['size', String(file.size)]);
      if (file.name) {
        const sanitizedName = file.name.replace(/[\\/]/g, '_');
        tags.push(['name', sanitizedName]);
      }
      if (file.type) {
        tags.push(['type', file.type]);
      }
    }

    if (sha256Hex) {
      tags.push(['x', sha256Hex]);
    }

    if (cleanServerUrl) {
      try {
        const urlObj = new URL(cleanServerUrl);
        tags.push(['server', urlObj.hostname]);
      } catch (e) {
        tags.push(['server', cleanServerUrl]);
      }
    }

    if (method) {
      tags.push(['method', method]);
    }
    if (fullUrl) {
      tags.push(['u', fullUrl]);
    }
    if (operation === 'mirror' && sourceUrl) {
      tags.push(['source', sourceUrl]);
      tags.push(['url', sourceUrl]);
    }

    let contentStr = `Uploading ${sha256Hex || 'blob'}`;
    if (operation === 'delete') contentStr = `Delete Blossom blob`;
    if (operation === 'mirror') contentStr = `Mirroring to Blossom`;

    const authEvent = {
      kind: 24242,
      created_at: timestamp - 5,
      content: contentStr,
      tags
    };

    const encodeEvent = (event: any): string => {
      const jsonStr = JSON.stringify(event);
      const uint8 = new TextEncoder().encode(jsonStr);
      let binString = '';
      for (let i = 0; i < uint8.length; i++) {
        binString += String.fromCharCode(uint8[i]);
      }
      return btoa(binString);
    };

    let signedAuthEvent: any = null;

    if (tempPrivKey) {
      const skBytes = hexToBytes(tempPrivKey);
      signedAuthEvent = finalizeEvent(authEvent, skBytes);
    } else if (!this.core.activeProfile?.privkey && this.core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      try {
        const ext = (window as any).nostr;
        const pubkey = await ext.getPublicKey();
        signedAuthEvent = await ext.signEvent({ ...authEvent, pubkey });
      } catch (err) {
        console.warn('Extension signing for Blossom auth failed, trying local key...', err);
      }
    }

    if (!signedAuthEvent && this.core.activeProfile?.privkey) {
      const skBytes = hexToBytes(this.core.activeProfile.privkey);
      signedAuthEvent = finalizeEvent(authEvent, skBytes);
    }

    if (!signedAuthEvent) {
      throw new Error('A cryptographic signer is required for Blossom authentication.');
    }

    return {
      header: `Nostr ${encodeEvent(signedAuthEvent)}`,
      event: signedAuthEvent
    };
  }

  public async getBlossomAuthHeader(
    operation: 'upload' | 'mirror' | 'delete',
    sha256Hex?: string,
    targetServerUrl?: string,
    file?: { name: string; type: string; size: number },
    tempPrivKey?: string,
    method?: string,
    fullUrl?: string
  ): Promise<string> {
    const res = await this.getBlossomAuthEventAndHeader(operation, sha256Hex, targetServerUrl, file, tempPrivKey, method, fullUrl);
    return res.header;
  }

  public getAllBlossomServers(): string[] {
    const defaultServers = DEFAULT_BLOSSOM_SERVERS;
    const userServers = this.core.connectionSettings.blossomServers || [];
    return Array.from(new Set([...defaultServers, ...userServers])).map(s => s.replace(/\/+$/, ''));
  }

  public async uploadToBlossom(
    file: File, 
    sha256Hex: string,
    onProgress?: (percent: number) => void,
    tempPrivKey?: string,
    forcedServerUrl?: string
  ): Promise<UploadReport> {
    const blossomServer = forcedServerUrl || this.core.connectionSettings.blossomServers[0] || DEFAULT_BLOSSOM_SERVERS[0];
    const cleanServerUrl = blossomServer.replace(/\/+$/, '');
    
    let uploadSuccess = false;
    let result: any = null;
    let lastError: any = null;

    const strategies = [
      { endpoint: `${cleanServerUrl}/upload`, method: 'PUT' as const },
      { endpoint: `${cleanServerUrl}/upload`, method: 'POST' as const },
      { endpoint: `${cleanServerUrl}/media`, method: 'PUT' as const },
      { endpoint: `${cleanServerUrl}/media`, method: 'POST' as const }
    ];

    for (const strategy of strategies) {
      if (uploadSuccess) break;

      const authHeader = await this.getBlossomAuthHeader('upload', sha256Hex, cleanServerUrl, file, tempPrivKey, strategy.method, strategy.endpoint);

      let strategyHasAuthFailure = false;

      for (const prefix of ['Nostr ', 'Blossom ']) {
        const currentHeader = authHeader.replace(/^Nostr /, prefix);
        try {
          console.log(`Attempting ${strategy.method} to ${strategy.endpoint} with auth prefix "${prefix}"...`);
          result = await uploadWithXHR(
            strategy.endpoint,
            strategy.method,
            file,
            {
              'Authorization': currentHeader,
              'Content-Type': file.type || 'application/octet-stream',
              'X-SHA-256': sha256Hex
            },
            onProgress
          );
          uploadSuccess = true;
          break;
        } catch (err: any) {
          const status = err?.message?.match(/status (\d+)/)?.[1];
          console.warn(`${strategy.method} to ${strategy.endpoint} with prefix "${prefix}" failed: Status ${status || 'unknown'}`);
          lastError = err;

          if (status === '413' || status === '415') {
            throw new Error(`Server policy rejection: ${status === '413' ? 'File too large' : 'Unsupported file type'}`);
          }

          if (status === '404') {
            console.log(`Endpoint ${strategy.endpoint} not found, skipping other auth variants.`);
            break; 
          }

          if (status === '401' || status === '403') {
            strategyHasAuthFailure = true;
          }

          if (!status) {
            // Throw immediately if there's a connection/CORS/network error, as trying other strategies/variants on this host will also fail.
            throw new Error(`Network/CORS connection failed: ${err?.message || err}`);
          }
        }
      }

      if (strategyHasAuthFailure && !uploadSuccess) {
        // If both Nostr and Blossom auth prefixes were rejected, bypass further strategies on this server.
        throw new Error(`Authentication/authorization rejected by server: Status ${lastError?.message || lastError}`);
      }
    }

    if (!uploadSuccess) {
      throw new Error(`Upload failed on all strategies. Last error: ${lastError?.message || lastError}`);
    }

    let finalUrl = '';
    if (result) {
      if (typeof result === 'object' && result.url) finalUrl = result.url;
      else if (typeof result === 'string' && result.startsWith('http')) finalUrl = result;
    }
    
    return {
      url: finalUrl || `${cleanServerUrl}/${sha256Hex}`,
      server: cleanServerUrl,
      sha256: sha256Hex
    };
  }

  public async mirrorToBlossom(
    targetServerUrl: string,
    sourceUrl: string,
    sha256Hex?: string,
    tempPrivKey?: string,
    size?: number,
    signal?: AbortSignal
  ): Promise<string> {
    const cleanServerUrl = targetServerUrl.replace(/\/+$/, '');
    const mirrorUrl = `${cleanServerUrl}/mirror`;

    const performRequest = async (method: 'PUT' | 'POST', prefix: 'Nostr ' | 'Blossom ') => {
      const { header: authHeader, event: authEvent } = await this.getBlossomAuthEventAndHeader(
        'mirror',
        sha256Hex,
        cleanServerUrl,
        size ? ({ size } as any) : undefined,
        tempPrivKey,
        method,
        mirrorUrl,
        sourceUrl
      );
      const header = authHeader.replace(/^Nostr /, prefix);

      const headers: Record<string, string> = {
        'Authorization': header,
        'Content-Type': 'application/json'
      };

      if (sha256Hex) {
        headers['X-SHA-256'] = sha256Hex;
      }

      const response = await fetch(mirrorUrl, {
        method,
        headers,
        body: JSON.stringify({ url: sourceUrl, event: authEvent }),
        signal
      });
      
      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`HTTP ${response.status}: ${errText}`);
      }
      
      const json = await response.json();
      return json.url || `${cleanServerUrl}/${json.sha256}`;
    };

    try {
      return await performRequest('PUT', 'Nostr ');
    } catch (err: any) {
      try {
        return await performRequest('PUT', 'Blossom ');
      } catch (err2: any) {
        try {
          return await performRequest('POST', 'Nostr ');
        } catch (err3: any) {
          throw new Error(`Mirror failed on all strategies: ${err3?.message || err3}`);
        }
      }
    }
  }

  public async mirrorToAllBlossomServers(
    sourceUrl: string,
    sha256Hex: string,
    tempPrivKey?: string,
    size?: number
  ): Promise<Array<{ server: string; status: 'ok' | 'skipped' | 'failed'; message?: string }>> {
    const defaultServers = DEFAULT_BLOSSOM_SERVERS;
    const userServers = this.core.connectionSettings.blossomServers || [];
    const allServers = Array.from(new Set([...defaultServers, ...userServers]));
    
    if (allServers.length === 0) return [];

    const withTimeout = <T>(promise: Promise<T>, ms: number, defaultValue: T): Promise<T> => {
      let timeoutId: any;
      const timeoutPromise = new Promise<T>((resolve) => {
        timeoutId = setTimeout(() => resolve(defaultValue), ms);
      });
      return Promise.race([promise, timeoutPromise]).then((res) => {
        clearTimeout(timeoutId);
        return res;
      });
    };

    const mirrorPromises = allServers.map(async (server) => {
      const cleanServer = server.replace(/\/+$/, '');
      const ensureProtocol = (u: string) => u.startsWith('http') ? u : `https://${u}`;
      
      try {
        const sourceUrlObj = new URL(ensureProtocol(sourceUrl));
        const targetServerObj = new URL(ensureProtocol(cleanServer));
        const sourceHost = sourceUrlObj.hostname.toLowerCase();
        const targetHost = targetServerObj.hostname.toLowerCase();
        
        if (sourceHost === targetHost || sourceHost.endsWith('.' + targetHost) || targetHost.endsWith('.' + sourceHost)) {
          return { server: cleanServer, status: 'skipped' as const, message: 'Source server' };
        }
      } catch (e) {
        if (sourceUrl.toLowerCase().includes(cleanServer.toLowerCase().replace(/^https?:\/\//, ''))) {
          return { server: cleanServer, status: 'skipped' as const, message: 'Source server' };
        }
      }

      // Step 1: Run HEAD check with a fast 3.5s timeout abort controller.
      const headController = new AbortController();
      let headTimeout = setTimeout(() => headController.abort(), 3500);
      try {
        const headCheck = await fetch(`${cleanServer}/${sha256Hex}`, { 
          method: 'HEAD',
          signal: headController.signal 
        });
        clearTimeout(headTimeout);
        if (headCheck.ok) {
          return { server: cleanServer, status: 'skipped' as const, message: 'Already exists' };
        }
      } catch (e: any) {
        clearTimeout(headTimeout);
        if (e.name === 'AbortError') {
          return { server: cleanServer, status: 'failed' as const, message: 'HEAD check timeout' };
        }
        return { server: cleanServer, status: 'failed' as const, message: `HEAD check connection failed: ${e?.message || e}` };
      }

      // Step 2: Run mirror request with a generous 25s timeout abort controller to allow large files to download.
      const mirrorController = new AbortController();
      let mirrorTimeout = setTimeout(() => mirrorController.abort(), 25000);
      try {
        await this.mirrorToBlossom(cleanServer, sourceUrl, sha256Hex, tempPrivKey, size, mirrorController.signal);
        clearTimeout(mirrorTimeout);
        return { server: cleanServer, status: 'ok' as const };
      } catch (mirrorErr: any) {
        clearTimeout(mirrorTimeout);
        if (mirrorErr.name === 'AbortError') {
          return { server: cleanServer, status: 'failed' as const, message: 'Mirror request timeout' };
        }
        return { server: cleanServer, status: 'failed' as const, message: mirrorErr?.message || String(mirrorErr) };
      }
    });

    return await Promise.all(mirrorPromises);
  }
}
