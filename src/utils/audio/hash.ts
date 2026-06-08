/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { sha256 } from 'js-sha256';

export const calculateSHA256 = async (blob: Blob): Promise<string> => {
  try {
    if (window.crypto && window.crypto.subtle) {
      const arrayBuffer = await blob.arrayBuffer();
      const hashBuffer = await window.crypto.subtle.digest('SHA-256', arrayBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
      return hashHex;
    }
  } catch (e) {
    console.warn("Native Web Crypto SHA-256 failed, falling back to JS library:", e);
  }
  const arrayBuffer = await blob.arrayBuffer();
  return sha256(arrayBuffer);
};
