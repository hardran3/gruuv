/**
 * Shared helper for signing Nostr events.
 * Tries extension (NIP-07) first, then falls back to local private key.
 */
import { hexToBytes } from './constants';
import { finalizeEvent } from 'nostr-tools/pure';

export interface SigningCore {
  activeProfile?: { privkey?: string; pubkey: string } | null;
  connectionSettings: { useExtensionIfAvailable?: boolean };
}

/**
 * Attempts to sign a raw Nostr event via the browser extension (NIP-07),
 * then falls back to local private key signing.
 * Returns null if neither method is available.
 */
export async function signEvent(core: SigningCore, buildRawEvent: (pubkey: string) => any): Promise<any | null> {
  let signedEvent: any = null;

  if (!core.activeProfile?.privkey && core.connectionSettings.useExtensionIfAvailable && (window as any).nostr) {
    try {
      const ext = (window as any).nostr;
      const pubkey = await ext.getPublicKey();
      const rawEvent = buildRawEvent(pubkey);
      signedEvent = await ext.signEvent(rawEvent);
    } catch (err) {
      console.warn('Extension signing failed or rejected, trying local key...', err);
    }
  }

  if (!signedEvent && core.activeProfile?.privkey) {
    try {
      const skBytes = hexToBytes(core.activeProfile.privkey);
      const pubkey = core.activeProfile.pubkey;
      const rawEvent = buildRawEvent(pubkey);
      signedEvent = finalizeEvent(rawEvent, skBytes);
    } catch (err) {
      console.error('Local private key signing failed:', err);
    }
  }

  return signedEvent;
}
