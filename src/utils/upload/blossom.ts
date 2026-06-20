import { calculateSHA256 } from '../audio/hash';
import { nostrClient } from '../nostr';
import { Track, NostrProfile, UploadReport } from '../../types';

export interface UploadFileResult {
  report: UploadReport;
  url: string;
  server: string;
}

/**
 * Uploads a file to Blossom, trying the given servers sequentially until one succeeds.
 */
export async function uploadFileWithRetry(
  file: File,
  sha256: string,
  servers: string[],
  onProgress: (p: number) => void,
  tempKey?: string,
  preferredServer?: string | null
): Promise<UploadFileResult> {
  const tryUpload = async (server: string): Promise<UploadFileResult> => {
    const report = await nostrClient.uploadToBlossom(file, sha256, onProgress, tempKey, server);
    return {
      report: { ...report, reused: false },
      url: report.url,
      server
    };
  };

  if (preferredServer) {
    try {
      return await tryUpload(preferredServer);
    } catch (err) {
      console.warn(`Preferred Blossom server ${preferredServer} failed, trying candidates...`, err);
    }
  }

  for (const server of servers) {
    if (server === preferredServer) continue;
    try {
      console.log(`Trying Blossom candidate: ${server}`);
      const result = await tryUpload(server);
      console.log(`Successfully uploaded to Blossom node: ${server}`);
      return result;
    } catch (err) {
      console.warn(`Blossom candidate ${server} failed:`, err);
    }
  }

  throw new Error('All configured Blossom servers failed. Please check your storage node settings.');
}

/**
 * Handles cover artwork download, hashing, uploading, or mirror fallback.
 */
export async function processCoverArt(
  coverUrl: string,
  fileSha256: string,
  mainServer: string,
  processedCovers: Map<string, string>,
  tempKey?: string
): Promise<string> {
  const isLikelyBlossom = coverUrl.match(/[0-9a-f]{64}(\.[a-zA-Z0-9]+)?$/i) && coverUrl.startsWith('http');
  if (isLikelyBlossom) {
    processedCovers.set(coverUrl, coverUrl);
    return coverUrl;
  }

  try {
    const artRes = await fetch(coverUrl);
    const artBlob = await artRes.blob();
    if (artBlob && artBlob.size > 0) {
      const ext = artBlob.type === 'image/png' ? 'png' : 'jpg';
      const artFile = new File([artBlob], `cover_${fileSha256.slice(0, 10)}.${ext}`, { type: artBlob.type });
      const artSha256 = await calculateSHA256(artFile);

      if (processedCovers.has(artSha256)) {
        return processedCovers.get(artSha256)!;
      }

      const coverReport = await nostrClient.uploadToBlossom(artFile, artSha256, undefined, tempKey, mainServer);
      if (coverReport.url) {
        processedCovers.set(artSha256, coverReport.url);
        return coverReport.url;
      }
    }
  } catch (e) {
    console.warn('Direct cover fetch/upload failed, trying server-side mirror (BUD-06):', e);
    try {
      const mirroredUrl = await nostrClient.mirrorToBlossom(mainServer, coverUrl, undefined, tempKey);
      if (mirroredUrl) {
        processedCovers.set(coverUrl, mirroredUrl);
        return mirroredUrl;
      }
    } catch (mirrorErr) {
      console.warn('Server-side cover mirroring also failed, using original URL:', mirrorErr);
    }
  }

  return '';
}
