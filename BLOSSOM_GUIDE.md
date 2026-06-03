# Blossom Authentication & Mirroring Fix Implementation Guide

## Objective
This guide outlines the exact, proven code changes needed to fix Blossom file uploads and mirroring on strict servers (like `blossom.band`). These changes specifically address 401 "signature mismatch" and "Invalid mirroring URL" errors.

**CRITICAL INSTRUCTION FOR THE IMPLEMENTING AGENT:** 
Apply *only* the changes documented below. Do NOT modify the `Track` interface in `types.ts`, do NOT modify `merge.worker.ts`, and do NOT add any UI features related to tracking relay/mirror availability. The goal is to fix Blossom authentication without introducing any performance regressions during library ingestion.

## Target File
`src/utils/nostr.ts`

## Step 1: Add a Unified `getBlossomAuthHeader` Helper
Replace any existing Blossom auth generation logic with this robust, UTF-8 safe helper method within the `NostrBlossomManager` class.

```typescript
  /**
   * Generates a BUD-01/02 compliant NIP-98 authorization header.
   * Handles non-ASCII characters safely and supports required 'server', 'u', and 'method' tags.
   */
  private async getBlossomAuthHeader(
    operation: 'upload' | 'mirror' | 'delete',
    sha256Hex: string,
    targetServerUrl: string,
    file?: { name: string; type: string; size: number },
    tempPrivKey?: string,
    method?: string,
    fullUrl?: string
  ): Promise<string> {
    const timestamp = Math.floor(Date.now() / 1000);
    const expiration = timestamp + 3600;
    const cleanServerUrl = targetServerUrl.replace(/\/+$/, '');

    // Core tags first: t, expiration, then conditional size, then x
    const tags: string[][] = [
      ['t', operation],
      ['expiration', String(expiration)]
    ];

    if (file) {
      tags.push(['size', String(file.size)]);
    }

    tags.push(['x', sha256Hex]);

    // Optional tags required by strict servers
    try {
      const urlObj = new URL(cleanServerUrl);
      tags.push(['server', urlObj.hostname]); // BUD-02: Must be domain name only
    } catch (e) {
      tags.push(['server', cleanServerUrl]);
    }

    if (method) {
      tags.push(['method', method]);
    }
    if (fullUrl) {
      tags.push(['u', fullUrl]);
    }

    // OMIT 'name' and 'type' tags. 
    // Passing non-ASCII filenames breaks server-side NIP-01 canonicalization on many backends.

    // Use purely ASCII-safe static content strings to avoid JSON serialization discrepancies
    const contentStr = operation === 'delete' ? `Delete Blossom blob` : `Uploading ${sha256Hex}`;

    const authEvent = {
      kind: 24242,
      created_at: timestamp - 5, // Slight backdate to handle clock skew
      content: contentStr,
      tags
    };

    const encodeEvent = (event: any): string => {
      // Use TextEncoder + robust base64 to handle any non-ASCII characters safely
      const jsonStr = JSON.stringify(event);
      const uint8 = new TextEncoder().encode(jsonStr);
      let binString = '';
      for (let i = 0; i < uint8.length; i++) {
        binString += String.fromCharCode(uint8[i]);
      }
      return btoa(binString);
    };

    // 1. Paranoia Mode (Session Key)
    if (tempPrivKey) {
      const skBytes = hexToBytes(tempPrivKey);
      const signedAuthEvent = finalizeEvent(authEvent, skBytes);
      return `Nostr ${encodeEvent(signedAuthEvent)}`;
    }

    // 2. Browser Extension
    if (!this.activeProfile?.privkey && this.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
      try {
        const ext = (window as any).nostr;
        const pubkey = await ext.getPublicKey();
        const signedAuthEvent = await ext.signEvent({ ...authEvent, pubkey });
        return `Nostr ${encodeEvent(signedAuthEvent)}`;
      } catch (err) {
        console.warn('Extension signing for Blossom auth failed, trying local key...', err);
      }
    }

    // 3. Local Private Key
    if (this.activeProfile?.privkey) {
      const skBytes = hexToBytes(this.activeProfile.privkey);
      const signedAuthEvent = finalizeEvent(authEvent, skBytes);
      return `Nostr ${encodeEvent(signedAuthEvent)}`;
    }

    throw new Error('A cryptographic signer is required for Blossom authentication.');
  }
```

## Step 2: Implement Multi-Strategy `uploadToBlossom`
Replace the `uploadToBlossom` method to iterate through endpoints and authorization prefixes.

```typescript
  public async uploadToBlossom(
    file: File, 
    sha256Hex: string,
    onProgress?: (percent: number) => void,
    tempPrivKey?: string
  ): Promise<UploadReport> {
    const blossomServer = this.connectionSettings.activeBlossomServer;
    const cleanServerUrl = blossomServer.replace(/\/+$/, '');
    
    let uploadSuccess = false;
    let result: any = null;
    let lastError: any = null;

    // Strategies in prioritized order
    const strategies = [
      { endpoint: `${cleanServerUrl}/upload`, method: 'PUT' as const },
      { endpoint: `${cleanServerUrl}/upload`, method: 'POST' as const },
      { endpoint: `${cleanServerUrl}/media`, method: 'PUT' as const },
      { endpoint: `${cleanServerUrl}/media`, method: 'POST' as const }
    ];

    for (const strategy of strategies) {
      if (uploadSuccess) break;

      // Generate a fresh auth header for each endpoint/method strategy to satisfy strict NIP-98 servers
      const authHeader = await this.getBlossomAuthHeader('upload', sha256Hex, cleanServerUrl, file, tempPrivKey, strategy.method, strategy.endpoint);

      for (const prefix of ['Nostr ', 'Blossom ']) {
        const currentHeader = authHeader.replace(/^Nostr /, prefix);
        try {
          result = await uploadWithXHR(
            strategy.endpoint,
            strategy.method,
            file,
            {
              'Authorization': currentHeader,
              'Content-Type': file.type || 'application/octet-stream'
            },
            onProgress
          );
          uploadSuccess = true;
          break;
        } catch (err: any) {
          lastError = err;
        }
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
```

## Step 3: Implement Robust Mirroring Logic
Add or replace the `mirrorToBlossom` and `mirrorToAllBlossomServers` methods.

```typescript
  // Mirror a single blob to a target Blossom server (BUD-04)
  public async mirrorToBlossom(
    targetServerUrl: string,
    sourceUrl: string,
    sha256Hex: string,
    tempPrivKey?: string,
    size?: number
  ): Promise<void> {
    const cleanServerUrl = targetServerUrl.replace(/\/+$/, '');
    const mirrorUrl = `${cleanServerUrl}/mirror`;

    const performRequest = async (method: 'PUT' | 'POST', prefix: 'Nostr ' | 'Blossom ') => {
      // BUD-01/04: authorization header for mirroring MUST be a Kind 24242 event with 't' tag set to 'upload'
      const authHeader = await this.getBlossomAuthHeader(
        'upload', 
        sha256Hex, 
        cleanServerUrl, 
        size ? ({ size } as any) : undefined, 
        tempPrivKey, 
        method, 
        mirrorUrl
      );
      const header = authHeader.replace(/^Nostr /, prefix);

      const response = await fetch(mirrorUrl, {
        method,
        headers: {
          'Authorization': header,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ url: sourceUrl })
      });
      
      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`HTTP ${response.status}: ${errText}`);
      }
      return response.json();
    };

    try {
      await performRequest('PUT', 'Nostr ');
    } catch (err: any) {
      try {
        await performRequest('PUT', 'Blossom ');
      } catch (err2: any) {
        try {
          await performRequest('POST', 'Nostr ');
        } catch (err3: any) {
          throw new Error(`Mirror failed on all strategies: ${err3?.message || err3}`);
        }
      }
    }
  }

  // Background mirror a blob to all other configured Blossom servers
  public async mirrorToAllBlossomServers(
    sourceUrl: string,
    sha256Hex: string,
    tempPrivKey?: string,
    size?: number
  ): Promise<Array<{ server: string; status: 'ok' | 'skipped' | 'failed'; message?: string }>> {
    const servers = this.connectionSettings.blossomServers || [];
    if (servers.length <= 1) return [];

    const mirrorPromises = servers.map(async (server) => {
      const cleanServer = server.replace(/\/+$/, '');
      const ensureProtocol = (u: string) => u.startsWith('http') ? u : `https://${u}`;
      
      // Subdomain-aware skipping logic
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

      // Check if blob already exists on the target server (HEAD optimization)
      try {
        const headCheck = await fetch(`${cleanServer}/${sha256Hex}`, { method: 'HEAD' });
        if (headCheck.ok) {
          return { server: cleanServer, status: 'skipped' as const, message: 'Already exists' };
        }
      } catch (_) {}

      // Try mirroring
      try {
        await this.mirrorToBlossom(cleanServer, sourceUrl, sha256Hex, tempPrivKey, size);
        return { server: cleanServer, status: 'ok' as const };
      } catch (mirrorErr: any) {
        return { server: cleanServer, status: 'failed' as const, message: mirrorErr?.message || String(mirrorErr) };
      }
    });

    return await Promise.all(mirrorPromises);
  }
```

## Step 4: Add Fallback Tags During Publishing (NIP-94)
In the `publishTrack` method, collect successful mirror URLs and append them as `fallback` tags.

1.  Find the section in `publishTrack` where you intend to sign the event (`buildRawEvent`).
2.  *Before* calling `buildRawEvent`, execute the mirroring.
3.  Collect the URLs:
    ```typescript
    const fallbackAudioUrls: string[] = [];
    const audioResults = await this.mirrorToAllBlossomServers(track.url, track.sha256, tempPrivKey, track.size);
    audioResults.forEach(r => {
      if (r.status === 'ok' || r.status === 'skipped') {
        fallbackAudioUrls.push(`${r.server}/${track.sha256}`);
      }
    });
    ```
4.  Inside `buildRawEvent`, push these tags:
    ```typescript
    fallbackAudioUrls.forEach(url => {
      raw.tags.push(['fallback', url]);
    });
    ```

**DO NOT parse or track these `fallbackUrls` in `handleRelayMessageImmediate`. Just publish them so the network has the data.**