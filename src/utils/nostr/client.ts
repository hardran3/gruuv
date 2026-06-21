import { NostrRelay, PublishReport } from '../../types';
import { DEFAULT_RELAYS, BLASTR_RELAY } from './constants';
import type { NostrBlossomManager } from './index';

export class ClientManager {
  constructor(private core: NostrBlossomManager) {}

  public connect() {
    const allRelays = this.core.getSettings().relays;
    allRelays.forEach((relay, idx) => {
      this.connectToRelay(relay, idx);
    });
  }

  public connectToRelay(relay: NostrRelay, index: number) {
    if (relay.status === 'connecting' || relay.status === 'connected') return;

    relay.status = 'connecting';
    this.core.updateRelayStatus();

    try {
      const ws = new WebSocket(relay.url);
      this.core.wsClients[index] = ws;

      ws.onopen = () => {
        relay.status = 'connected';
        relay.connected = true;
        this.core.updateRelayStatus();

        if (this.core.pendingStatusUpdate) {
          const { track, expiration } = this.core.pendingStatusUpdate;
          this.core.pendingStatusUpdate = null;
          this.core.publish.publishUserStatus(track, expiration).catch(() => {});
        }

        const tracksSub = ['REQ', 'gruuv_tracks', { kinds: [36787, 1063, 34139], '#t': ['gruuv', 'grooveblossom'], limit: 250 }];
        const likesSub = ['REQ', 'gruuv_likes', { kinds: [7], '#k': ['36787', '1063'], limit: 500 }];
        const statusSub = ['REQ', 'gruuv_statuses', { kinds: [30315], '#d': ['music', 'general'], limit: 100 }];
        const liveDiscoverySub = ['REQ', 'gruuv_live_rooms', { kinds: [32401, 32402, 22402], '#t': ['gruuv-live-room'], limit: 100 }];
        const communitySub = ['REQ', 'gruuv_global_community', { kinds: [30000], '#d': ['gruuv community'], limit: 500 }];

        ws.send(JSON.stringify(tracksSub));
        try { ws.send(JSON.stringify(likesSub)); } catch (_) {}
        try { ws.send(JSON.stringify(statusSub)); } catch (_) {}
        try { ws.send(JSON.stringify(liveDiscoverySub)); } catch (_) {}
        try { ws.send(JSON.stringify(communitySub)); } catch (_) {}

        if (this.core.activePubkey) {
          const profileSub = [
            'REQ',
            `user_data_${this.core.activePubkey.slice(0, 8)}`,
            {
              authors: [this.core.activePubkey],
              kinds: [0, 10002, 10063]
            },
            {
              authors: [this.core.activePubkey],
              kinds: [30000]
            }
          ];
          try {
            ws.send(JSON.stringify(profileSub));
          } catch (_) {}
          
          this.subscribeToUserMusicData(ws);
        }

        // Trigger historical scan or delta sync for this relay connection
        this.syncRelayOnConnect(ws, relay.url);
      };

      ws.onmessage = (event) => {
        this.core.handleRelayMessage(event.data);
      };

      ws.onerror = () => {
        relay.status = 'error';
        relay.connected = false;
        this.core.updateRelayStatus();
      };

      ws.onclose = () => {
        relay.status = 'disconnected';
        relay.connected = false;
        this.core.updateRelayStatus();
      };
    } catch (e) {
      relay.status = 'error';
      relay.connected = false;
      this.core.updateRelayStatus();
    }
  }

  public subscribeToUserProfileData() {
    if (!this.core.activePubkey) return;
    
    const profileSub = [
      'REQ',
      `user_data_${this.core.activePubkey.slice(0, 8)}`,
      {
        authors: [this.core.activePubkey],
        kinds: [0, 10002, 10063]
      },
      {
        authors: [this.core.activePubkey],
        kinds: [30000, 30004]
      }
    ];

    console.log('Sending subscription filter to fetch Kind 10002/10063 user profile configs:', profileSub);
    this.core.wsClients.forEach((ws: WebSocket | null) => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify(profileSub));
        } catch (_) {}
      }
    });
  }

  public subscribeToUserMusicData(ws: WebSocket) {
    if (!this.core.activePubkey || ws.readyState !== WebSocket.OPEN) return;
    
    const musicSub = [
      'REQ',
      `user_music_${this.core.activePubkey.slice(0, 8)}`,
      {
        authors: [this.core.activePubkey],
        kinds: [30004, 36787, 1063, 34139, 7],
        limit: 200
      }
    ];
    try {
      ws.send(JSON.stringify(musicSub));
    } catch (_) {}
  }

  public fetchUserMetadata(pubkeys: string[]) {
    if (pubkeys.length === 0) return;
    const subId = `profiles_${Math.random().toString(36).substr(2, 4)}`;
    const sub = [
      'REQ',
      subId,
      {
        authors: pubkeys,
        kinds: [0, 10002, 10063]
      },
      {
        authors: pubkeys,
        kinds: [30000, 30004],
        limit: pubkeys.length * 5
      }
    ];

    this.core.wsClients.forEach((ws: WebSocket | null) => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try { ws.send(JSON.stringify(sub)); } catch (_) {}
      }
    });

    const discoveryRelays = [
      'wss://purplepag.es',
      'wss://user.kindpag.es',
      'wss://indexer.coracle.social',
      'wss://profiles.nostr1.com',
      'wss://relay.nos.social',
      ...DEFAULT_RELAYS
    ];

    const tempClients: WebSocket[] = [];
    discoveryRelays.forEach(url => {
      const normalizedUrl = url.toLowerCase().replace(/\/$/, '');
      const isAlreadyConnected = this.core.connectionSettings.relays.some(
        r => r.url.toLowerCase().replace(/\/$/, '') === normalizedUrl && r.connected
      );
      if (isAlreadyConnected) return;

      try {
        const ws = new WebSocket(url);
        ws.onopen = () => {
          try { ws.send(JSON.stringify(sub)); } catch (_) {}
        };
        ws.onmessage = (e) => {
          this.core.handleRelayMessage(e.data);
          try {
            const data = JSON.parse(e.data);
            if (data[0] === 'EOSE' && data[1] === subId) {
              try { ws.send(JSON.stringify(['CLOSE', subId])); } catch (_) {}
              ws.close();
            }
          } catch (_) {}
        };
        tempClients.push(ws);
      } catch (_) {}
    });

    // Failsafe timeout: 30 seconds instead of 5
    setTimeout(() => {
      this.core.wsClients.forEach((ws: WebSocket | null) => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify(['CLOSE', subId])); } catch (_) {}
        }
      });
      tempClients.forEach(ws => {
        try {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(['CLOSE', subId]));
          }
          ws.close();
        } catch (_) {}
      });
    }, 30000);
  }

  public fetchUserFollowLists(pubkeys: string[]) {
    if (pubkeys.length === 0) return;
    const subId = `follows_${Math.random().toString(36).substr(2, 4)}`;
    const sub = [
      'REQ',
      subId,
      {
        authors: pubkeys,
        kinds: [30000],
        limit: pubkeys.length
      }
    ];
    this.core.wsClients.forEach((ws: WebSocket | null) => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try { ws.send(JSON.stringify(sub)); } catch (_) {}
      }
    });

    setTimeout(() => {
      this.core.wsClients.forEach((ws: WebSocket | null) => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify(['CLOSE', subId])); } catch (_) {}
        }
      });
    }, 4000);
  }

  public fetchUserStatuses(pubkeys: string[]) {
    if (pubkeys.length === 0) return;
    const subId = `statuses_${Math.random().toString(36).substr(2, 4)}`;
    const sub = [
      'REQ',
      subId,
      {
        authors: pubkeys,
        kinds: [30315],
        limit: pubkeys.length
      }
    ];
    this.core.wsClients.forEach((ws: WebSocket | null) => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try { ws.send(JSON.stringify(sub)); } catch (_) {}
      }
    });

    setTimeout(() => {
      this.core.wsClients.forEach((ws: WebSocket | null) => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify(['CLOSE', subId])); } catch (_) {}
        }
      });
    }, 4000);
  }

  public async fetchUserMusic(pubkey: string, relays: string[] = []) {
    relays.forEach(url => {
      const normalized = url.toLowerCase().replace(/\/$/, '');
      const exists = this.core.getSettings().relays.some(r => r.url.toLowerCase().replace(/\/$/, '') === normalized);
      if (!exists) {
        const newRelay: NostrRelay = {
          url,
          connected: false,
          status: 'disconnected',
          isTransient: true
        };
        this.core.transientRelays.push(newRelay);
        const idx = this.core.getSettings().relays.length - 1;
        this.core.connectToRelay(newRelay, idx);
      }
    });

    const sub = [
      'REQ',
      `user_music_${pubkey.slice(0, 8)}_${Math.random().toString(36).substr(2, 4)}`,
      {
        authors: [pubkey],
        kinds: [30004, 36787, 1063, 34139, 7],
        limit: 100
      }
    ];

    await this.core.sleep(1000);

    this.core.wsClients.forEach((ws: WebSocket | null) => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try { ws.send(JSON.stringify(sub)); } catch (_) {}
      }
    });
  }

  public fetchOlderUserTracks(pubkey: string, until: number, limit: number = 100) {
    const paginationSub = [
      'REQ',
      `user_history_${until}`,
      {
        authors: [pubkey],
        kinds: [36787, 1063],
        until: until - 1,
        limit
      }
    ];

    this.core.wsClients.forEach((ws: WebSocket | null) => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try { ws.send(JSON.stringify(paginationSub)); } catch (_) {}
      }
    });
  }

  public searchTracks(query: string, limit: number = 50) {
    if (!query) return;
    
    const searchSub = [
      'REQ',
      `search_${Math.random().toString(36).substr(2, 4)}`,
      {
        kinds: [36787, 1063],
        search: query,
        limit
      }
    ];

    this.core.wsClients.forEach((ws: WebSocket | null) => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try { ws.send(JSON.stringify(searchSub)); } catch (_) {}
      }
    });
  }

  public broadcastEvent(
    signedEvent: any, 
    report?: PublishReport, 
    listeners?: Array<{ ws: WebSocket; handler: (e: MessageEvent) => void }>
  ): void {
    console.log('Broadcasting event kind', signedEvent.kind, 'ID:', signedEvent.id);

    const allRelays = this.core.getSettings().relays;
    const eventId = signedEvent.id;

    this.core.wsClients.forEach((ws: WebSocket | null, idx: number) => {
      const relayUrl = allRelays[idx]?.url || 'unknown';
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify(['EVENT', signedEvent]));
          console.log(`Sent event ${signedEvent.id} to connected relay: ${relayUrl}`);
        } catch (e) {
          console.warn(`Failed to send event to ${relayUrl}:`, e);
        }
      }
    });

    try {
      const blastrWs = new WebSocket(BLASTR_RELAY);
      blastrWs.onopen = () => {
        blastrWs.send(JSON.stringify(['EVENT', signedEvent]));
        console.log(`Pushed to Blastr relay: ${BLASTR_RELAY}`);
        setTimeout(() => {
          try { blastrWs.close(); } catch (_) {}
        }, 2000);
      };
      blastrWs.onerror = () => {
        try { blastrWs.close(); } catch (_) {}
      };
    } catch (_) {}

    if (this.core.outboxRelays && this.core.outboxRelays.length > 0) {
      console.log('Outbox model triggered. Publishing to user custom outbox relays:', this.core.outboxRelays);
      this.core.outboxRelays.forEach(relayUrl => {
        const normalizedRelay = relayUrl.toLowerCase().replace(/\/$/, '');
        const existsInStandard = allRelays.some(
          r => r.url.toLowerCase().replace(/\/$/, '') === normalizedRelay
        );
        if (existsInStandard) return;

        let reportIdx = -1;
        if (report) {
          report.results.push({ relay: relayUrl, status: 'pending' });
          reportIdx = report.results.length - 1;
        }

        try {
          const tempWs = new WebSocket(relayUrl);
          
          if (report && listeners) {
            const handler = (e: MessageEvent) => {
              try {
                const msg = JSON.parse(e.data);
                if (Array.isArray(msg) && msg[0] === 'OK' && msg[1] === eventId) {
                  const success = msg[2] === true;
                  const message = msg[3];
                  if (report.results[reportIdx]) {
                    report.results[reportIdx].status = success ? 'ok' : 'error';
                    report.results[reportIdx].message = message;
                  }
                }
              } catch (_) {}
            };
            tempWs.addEventListener('message', handler);
            listeners.push({ ws: tempWs, handler });
          }

          tempWs.onopen = () => {
            try {
              tempWs.send(JSON.stringify(['EVENT', signedEvent]));
              const closeDelay = report ? 4000 : 2000;
              setTimeout(() => {
                try { tempWs.close(); } catch (_) {}
              }, closeDelay);
            } catch (_) {
              try { tempWs.close(); } catch (_) {}
            }
          };
          tempWs.onerror = () => {
            if (report && report.results[reportIdx]) report.results[reportIdx].status = 'error';
            try { tempWs.close(); } catch (_) {}
          };
        } catch (_) {}
      });
    }
  }

  public publishWithConfirmation(signedEvent: any): Promise<PublishReport> {
    const allRelays = this.core.getSettings().relays;
    const report: PublishReport = {
      eventId: signedEvent.id,
      results: allRelays.map(r => ({ relay: r.url, status: 'pending' }))
    };

    return new Promise<PublishReport>((resolve) => {
      let isDone = false;
      const eventId = signedEvent.id;

      const listeners: Array<{ ws: WebSocket; handler: (e: MessageEvent) => void }> = [];

      const finish = () => {
        if (isDone) return;
        isDone = true;
        report.results.forEach(r => {
          if (r.status === 'pending') r.status = 'timeout';
        });
        listeners.forEach(({ ws, handler }) => {
          try { ws.removeEventListener('message', handler); } catch (_) {}
        });
        resolve(report);
      };

      this.core.wsClients.forEach((ws: WebSocket | null, idx: number) => {
        if (!ws || ws.readyState !== WebSocket.OPEN) {
          if (report.results[idx]) report.results[idx].status = 'error';
          return;
        }

        const handler = (e: MessageEvent) => {
          try {
            const msg = JSON.parse(e.data);
            if (Array.isArray(msg) && msg[0] === 'OK' && msg[1] === eventId) {
              const success = msg[2] === true;
              const message = msg[3];
              
              if (report.results[idx]) {
                report.results[idx].status = success ? 'ok' : 'error';
                report.results[idx].message = message;
              }
              
              if (success && !isDone) {
                 setTimeout(finish, 300);
              }
            }
          } catch (_) {}
        };
        ws.addEventListener('message', handler);
        listeners.push({ ws, handler });
      });

      this.broadcastEvent(signedEvent, report, listeners);

      setTimeout(finish, 5000);
    });
  }

  public async deltaSync(since?: number): Promise<void> {
    const now = Math.floor(Date.now() / 1000);
    const syncSince = since || this.core.lastEventTimestamp || (now - 86400 * 7);
    this.core.scanAborted = false;
    
    const anyConnected = this.core.connectionSettings.relays.some(r => r.connected) || this.core.transientRelays.some(r => r.connected);
    if (!anyConnected) {
      console.log('No relays connected yet. Waiting 1.5s before automated sync...');
      await this.core.sleep(1500);
    }

    console.log(`Performing automated delta sync since: ${new Date(syncSince * 1000).toLocaleString()}`);

    const syncSub = [
      'REQ',
      `delta_${Math.random().toString(36).substr(2, 4)}`,
      {
        kinds: [36787, 1063, 34139],
        '#t': ['gruuv', 'grooveblossom'],
        since: syncSince
      },
      {
        kinds: [7],
        '#k': ['36787', '1063'],
        since: syncSince
      }
    ];

    const subId = syncSub[1];
    const relayPromises: Promise<void>[] = [];

    this.core.wsClients.forEach((ws: WebSocket | null) => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        relayPromises.push(new Promise((resolve) => {
          let onMessage: (event: MessageEvent) => void;
          const timeout = setTimeout(() => {
            if (ws) {
              try { ws.removeEventListener('message', onMessage); } catch (_) {}
              try { ws.send(JSON.stringify(['CLOSE', subId])); } catch (_) {}
            }
            resolve();
          }, 8000);
          
          onMessage = (event: MessageEvent) => {
            try {
              const data = JSON.parse(event.data);
              if (data[0] === 'EOSE' && data[1] === subId) {
                try { ws.removeEventListener('message', onMessage); } catch (_) {}
                clearTimeout(timeout);
                try { ws.send(JSON.stringify(['CLOSE', subId])); } catch (_) {}
                resolve();
              }
            } catch (_) {}
          };
          
          ws.addEventListener('message', onMessage);
          ws.send(JSON.stringify(syncSub));
        }));
      }
    });

    if (relayPromises.length > 0) {
      await Promise.all(relayPromises);
    }
    
    localStorage.setItem('gruuv_last_sync_timestamp', String(this.core.lastEventTimestamp));
    console.log('Delta sync complete.');
  }

  public async lightScan(): Promise<void> {
    console.log('Performing manual light scan (exhaustive backward refresh)...');
    this.core.scanAborted = false;

    const scanRelay = (ws: WebSocket): Promise<void> => {
      return new Promise((resolve) => {
        let currentUntil = Math.floor(Date.now() / 1000);
        let relayEvents = 0;
        let activeSubId: string | null = null;
        let onMessage: ((event: MessageEvent) => void) | null = null;

        const cleanup = () => {
          if (activeSubId && ws && ws.readyState === WebSocket.OPEN) {
            try { ws.send(JSON.stringify(['CLOSE', activeSubId])); } catch (_) {}
          }
          if (onMessage && ws) {
            try { ws.removeEventListener('message', onMessage); } catch (_) {}
          }
        };

        const fetchNextBatch = () => {
          if (!ws || ws.readyState !== WebSocket.OPEN || this.core.scanAborted) {
            cleanup();
            return resolve();
          }
          
          const subId = `light_${Math.random().toString(36).substr(2, 4)}`;
          activeSubId = subId;
          let batchCount = 0;
          let oldestInBatch = currentUntil;

          onMessage = (event: MessageEvent) => {
            try {
              this.core.handleRelayMessage(event.data);

              const data = JSON.parse(event.data);
              if (data[0] === 'EVENT' && data[1] === subId) {
                batchCount++;
                relayEvents++;
                const createdAt = data[2].created_at;
                if (createdAt < oldestInBatch) oldestInBatch = createdAt;
              } else if (data[0] === 'EOSE' && data[1] === subId) {
                cleanup();
                
                if (batchCount > 0 && oldestInBatch < currentUntil && !this.core.scanAborted) {
                  currentUntil = oldestInBatch;
                  setTimeout(fetchNextBatch, 50); // 50ms yield requirement
                } else {
                  resolve();
                }
              }
            } catch (_) {
              cleanup();
              resolve();
            }
          };

          ws.addEventListener('message', onMessage);
          ws.send(JSON.stringify(['REQ', subId, {
            kinds: [36787, 1063, 34139],
            '#t': ['gruuv', 'grooveblossom'],
            until: currentUntil - 1,
            limit: 250
          }, {
            kinds: [7],
            '#k': ['36787', '1063'],
            until: currentUntil - 1,
            limit: 250
          }]));
        };

        fetchNextBatch();

        setTimeout(() => {
          cleanup();
          resolve();
        }, 300000);
      });
    };

    const promises = this.core.wsClients
      .filter((ws: WebSocket | null) => ws && ws.readyState === WebSocket.OPEN)
      .map((ws: WebSocket | null) => scanRelay(ws!));

    if (promises.length > 0) {
      await Promise.all(promises);
    }
    
    if (this.core.activePubkey) {
      this.core.wsClients.forEach((ws: WebSocket | null) => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          this.subscribeToUserMusicData(ws);
        }
      });
    }

    localStorage.setItem('gruuv_last_sync_timestamp', String(this.core.lastEventTimestamp));
    console.log('Manual light scan complete.');
  }

  public async performDeepScan(
    allOutboxRelays: string[], 
    onProgress: (stats: { relays: number, totalRelays: number, events: number, status: string }) => void
  ) {
    this.core.scanAborted = false;
    const defaultRelays = DEFAULT_RELAYS;
    const uniqueRelays = Array.from(new Set([...defaultRelays, ...allOutboxRelays]));
    const totalRelays = uniqueRelays.length;
    let eventsFound = 0;
    let relaysCompleted = 0;

    onProgress({ relays: 0, totalRelays, events: 0, status: 'Starting connections...' });

    const scanRelay = (url: string): Promise<void> => {
      return new Promise((resolve) => {
        let currentUntil = Math.floor(Date.now() / 1000);
        let relayEvents = 0;
        let ws: WebSocket | null = null;
        let timeout: any = null;

        const cleanup = () => {
          if (timeout) clearTimeout(timeout);
          if (ws) {
            try { ws.close(); } catch (_) {}
          }
        };

        const fetchNextBatch = () => {
          if (!ws || ws.readyState !== WebSocket.OPEN || this.core.scanAborted) return resolve();
          
          const subId = `scan_${Math.random().toString(36).substr(2, 4)}`;
          let batchCount = 0;
          let oldestInBatch = currentUntil;

          const onMessage = (event: MessageEvent) => {
            try {
              this.core.handleRelayMessage(event.data);

              const data = JSON.parse(event.data);
              if (data[0] === 'EVENT' && data[1] === subId) {
                batchCount++;
                relayEvents++;
                eventsFound++;
                const createdAt = data[2].created_at;
                if (createdAt < oldestInBatch) oldestInBatch = createdAt;
                
                if (eventsFound % 10 === 0) {
                  onProgress({ relays: relaysCompleted, totalRelays, events: eventsFound, status: `Scanning ${url}...` });
                }
              } else if (data[0] === 'EOSE' && data[1] === subId) {
                ws?.removeEventListener('message', onMessage);
                if (batchCount > 0 && oldestInBatch < currentUntil && !this.core.scanAborted) {
                  currentUntil = oldestInBatch;
                  setTimeout(fetchNextBatch, 50); // 50ms yield requirement
                } else {
                  relaysCompleted++;
                  cleanup();
                  resolve();
                }
              }
            } catch (_) {}
          };

          ws.addEventListener('message', onMessage);
          ws.send(JSON.stringify(['REQ', subId, {
            kinds: [36787, 1063, 34139],
            '#t': ['gruuv', 'grooveblossom'],
            until: currentUntil - 1,
            limit: 250
          }, {
            kinds: [7],
            '#k': ['36787', '1063'],
            until: currentUntil - 1,
            limit: 250
          }]));

          if (timeout) clearTimeout(timeout);
          timeout = setTimeout(() => {
            ws?.removeEventListener('message', onMessage);
            relaysCompleted++;
            cleanup();
            resolve();
          }, 15000);
        };

        try {
          ws = new WebSocket(url);
          ws.onopen = () => fetchNextBatch();
          ws.onerror = () => { relaysCompleted++; resolve(); };
          ws.onclose = () => { if (relayEvents === 0) { relaysCompleted++; resolve(); } };
        } catch (e) {
          relaysCompleted++;
          resolve();
        }
      });
    };

    const concurrency = 4;
    for (let i = 0; i < uniqueRelays.length; i += concurrency) {
      if (this.core.scanAborted) break;
      const batch = uniqueRelays.slice(i, i + concurrency);
      await Promise.all(batch.map(url => scanRelay(url)));
      await new Promise(r => setTimeout(r, 50));
    }

    onProgress({ relays: totalRelays, totalRelays, events: eventsFound, status: this.core.scanAborted ? 'Scan stopped' : 'Deep scan complete!' });
    localStorage.setItem('gruuv_last_sync_timestamp', String(this.core.lastEventTimestamp));
  }

  private async syncRelayOnConnect(ws: WebSocket, url: string) {
    const relayKey = url.toLowerCase().replace(/\/$/, '').replace(/[^a-zA-Z0-9]/g, '_');
    const hasRunBefore = localStorage.getItem(`gruuv_has_run_before_${relayKey}`) === 'true';
    
    // Increment active syncs count
    this.core.activeSyncs++;

    try {
      if (!hasRunBefore) {
        console.log(`[Sync] Starting automated historical light scan on relay: ${url}`);
        await this.scanSingleRelay(ws);
        // Mark that at least one scan has run successfully for this relay
        localStorage.setItem(`gruuv_has_run_before_${relayKey}`, 'true');
      } else {
        const lastTs = parseInt(localStorage.getItem('gruuv_last_sync_timestamp') || '0');
        if (lastTs > 0) {
          console.log(`[Sync] Starting automated delta sync on relay: ${url} since ${lastTs}`);
          await this.syncSingleRelay(ws, lastTs);
        } else {
          // Fallback to light scan if timestamp is missing
          await this.scanSingleRelay(ws);
        }
      }
    } catch (e) {
      console.warn(`[Sync] Sync failed on relay: ${url}`, e);
    } finally {
      // Decrement active syncs count
      this.core.activeSyncs--;
      
      // If all syncs are complete, notify the store
      if (this.core.activeSyncs <= 0) {
        this.core.activeSyncs = 0; // Guard against negative
        console.log("[Sync] All initial relay floods have reached EOSE.");
        if (this.core.onSyncCompleteCallback) {
          this.core.onSyncCompleteCallback();
        }
      }
    }
  }

  private scanSingleRelay(ws: WebSocket): Promise<void> {
    return new Promise((resolve) => {
      let currentUntil = Math.floor(Date.now() / 1000);
      let relayEvents = 0;
      let activeSubId: string | null = null;
      let onMessage: ((event: MessageEvent) => void) | null = null;

      const cleanup = () => {
        if (activeSubId && ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify(['CLOSE', activeSubId])); } catch (_) {}
        }
        if (onMessage && ws) {
          try { ws.removeEventListener('message', onMessage); } catch (_) {}
        }
      };

      const fetchNextBatch = () => {
        if (!ws || ws.readyState !== WebSocket.OPEN || this.core.scanAborted) {
          cleanup();
          return resolve();
        }
        
        const subId = `light_${Math.random().toString(36).substr(2, 4)}`;
        activeSubId = subId;
        let batchCount = 0;
        let oldestInBatch = currentUntil;

        onMessage = (event: MessageEvent) => {
          try {
            this.core.handleRelayMessage(event.data);

            const data = JSON.parse(event.data);
            if (data[0] === 'EVENT' && data[1] === subId) {
              batchCount++;
              relayEvents++;
              const createdAt = data[2].created_at;
              if (createdAt < oldestInBatch) oldestInBatch = createdAt;
            } else if (data[0] === 'EOSE' && data[1] === subId) {
              cleanup();
              
              if (batchCount > 0 && oldestInBatch < currentUntil && !this.core.scanAborted) {
                currentUntil = oldestInBatch;
                setTimeout(fetchNextBatch, 50); // 50ms yield
              } else {
                localStorage.setItem('gruuv_last_sync_timestamp', String(this.core.lastEventTimestamp));
                resolve();
              }
            }
          } catch (_) {
            cleanup();
            resolve();
          }
        };

        ws.addEventListener('message', onMessage);
        ws.send(JSON.stringify(['REQ', subId, {
          kinds: [36787, 1063, 34139],
          '#t': ['gruuv', 'grooveblossom'],
          until: currentUntil - 1,
          limit: 250
        }, {
          kinds: [7],
          '#k': ['36787', '1063'],
          until: currentUntil - 1,
          limit: 250
        }]));
      };

      fetchNextBatch();
    });
  }

  private syncSingleRelay(ws: WebSocket, since: number): Promise<void> {
    return new Promise((resolve) => {
      const subId = `delta_${Math.random().toString(36).substr(2, 4)}`;
      
      const onMessage = (event: MessageEvent) => {
        try {
          const data = JSON.parse(event.data);
          if (data[0] === 'EOSE' && data[1] === subId) {
            try { ws.removeEventListener('message', onMessage); } catch (_) {}
            try { ws.send(JSON.stringify(['CLOSE', subId])); } catch (_) {}
            localStorage.setItem('gruuv_last_sync_timestamp', String(this.core.lastEventTimestamp));
            resolve();
          }
        } catch (_) {
          resolve();
        }
      };

      ws.addEventListener('message', onMessage);
      ws.send(JSON.stringify(['REQ', subId, {
        kinds: [36787, 1063, 34139],
        '#t': ['gruuv', 'grooveblossom'],
        since
      }, {
        kinds: [7],
        '#k': ['36787', '1063'],
        since
      }]));
    });
  }
}
