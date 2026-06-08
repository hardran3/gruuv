import { Track } from '../types';
import { 
  mergeTrackBatches, 
  groupTracksIntoAlbums,
  groupTracksByVersion
} from '../utils/grouping';

self.onmessage = (event: MessageEvent) => {
  const { newTracksBatch, existingTracks, currentPubkey, audioSettings } = event.data;
  const merged = mergeTrackBatches(newTracksBatch, existingTracks, currentPubkey);
  const albums = groupTracksIntoAlbums(merged, audioSettings, currentPubkey);
  
  // Calculate topTracks using aggregated duplicatesCount from grouped songs
  const trackGroups = groupTracksByVersion(merged, audioSettings, currentPubkey);
  const topTracks = trackGroups
    .map(tg => tg.bestVersion)
    .filter(t => !t.deleted)
    .sort((a, b) => (b.duplicatesCount || 1) - (a.duplicatesCount || 1))
    .slice(0, 50);

  self.postMessage({ type: 'merged', mergedTracks: merged, albums, topTracks });
};
