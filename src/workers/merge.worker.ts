import { Track } from '../types';
import { 
  mergeTrackBatches, 
  groupTracksIntoAlbums 
} from '../utils/grouping';

self.onmessage = (event: MessageEvent) => {
  const { newTracksBatch, existingTracks, currentPubkey, audioSettings } = event.data;
  const merged = mergeTrackBatches(newTracksBatch, existingTracks, currentPubkey);
  const albums = groupTracksIntoAlbums(merged, audioSettings, currentPubkey);
  
  // Calculate topTracks efficiently using pre-existing duplicatesCount
  const topTracks = [...merged]
    .filter(t => !t.deleted)
    .sort((a, b) => (b.duplicatesCount || 1) - (a.duplicatesCount || 1))
    .slice(0, 50);

  self.postMessage({ type: 'merged', mergedTracks: merged, albums, topTracks });
};
