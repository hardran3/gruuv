import IdentityModal from '../IdentityModal';
import TrackMetadataModal from '../TrackMetadataModal';
import AlbumMetadataModal from '../AlbumMetadataModal';
import PlaylistEditor from '../PlaylistEditor';
import OnboardingModal from '../OnboardingModal';
import WelcomeModal from '../WelcomeModal';
import { Track, Playlist, NostrProfile, AlbumGroup, ConnectionSettings } from '../../types';

interface AppModalsProps {
  showLoginModal: boolean;
  userProfile: NostrProfile | null;
  setUserProfile: (profile: NostrProfile | null) => void;
  setProfiles: (updateFn: (prev: Record<string, NostrProfile>) => Record<string, NostrProfile>) => void;
  connectionSettings: ConnectionSettings;
  handleSaveConnectionSettings: (settings: ConnectionSettings) => void;
  setShowOnboarding: (show: boolean) => void;
  setShowLoginModal: (show: boolean) => void;

  trackMetadataModal: Track | null;
  setTrackMetadataModal: (track: Track | null) => void;
  tracks: Track[];
  profiles: Record<string, NostrProfile>;
  setTracks: (updateFn: (prev: Track[]) => Track[]) => void;
  upsertTrack: (track: Track, prevTracks: Track[], currentPubkey: string | undefined) => Track[];

  albumMetadataModal: AlbumGroup | null;
  setAlbumMetadataModal: (album: AlbumGroup | null) => void;
  allAlbums: AlbumGroup[];
  mergeTrackBatches: (newTracks: Track[], prevTracks: Track[], currentPubkey: string | undefined) => Track[];

  editingPlaylist: Playlist | null;
  setEditingPlaylist: (playlist: Playlist | null) => void;
  communityPubkeys: string[];
  handleEditPlaylistSave: (playlist: Playlist) => void;

  showOnboarding: boolean;
  handleOnboardingComplete: (profile: NostrProfile) => void;

  showWelcomeModal: boolean;
  handleCloseWelcomeModal: () => void;
}

export default function AppModals({
  showLoginModal,
  userProfile,
  setUserProfile,
  setProfiles,
  connectionSettings,
  handleSaveConnectionSettings,
  setShowOnboarding,
  setShowLoginModal,

  trackMetadataModal,
  setTrackMetadataModal,
  tracks,
  profiles,
  setTracks,
  upsertTrack,

  albumMetadataModal,
  setAlbumMetadataModal,
  allAlbums,
  mergeTrackBatches,

  editingPlaylist,
  setEditingPlaylist,
  communityPubkeys,
  handleEditPlaylistSave,

  showOnboarding,
  handleOnboardingComplete,

  showWelcomeModal,
  handleCloseWelcomeModal,
}: AppModalsProps) {
  return (
    <>
      {/* Identity Modal */}
      {showLoginModal && (
        <IdentityModal
          userProfile={userProfile}
          setUserProfile={(profile) => {
            setUserProfile(profile);
            if (profile) {
              setProfiles(prev => ({
                ...prev,
                [profile.pubkey]: profile
              }));
            }
          }}
          connectionSettings={connectionSettings}
          onSaveConnectionSettings={handleSaveConnectionSettings}
          onShowOnboarding={() => setShowOnboarding(true)}
          onClose={() => { setShowLoginModal(false); }}
        />
      )}

      {/* Track Information Hub */}
      {trackMetadataModal && (
        <TrackMetadataModal
          track={trackMetadataModal}
          isEditable={trackMetadataModal.pubkey === userProfile?.pubkey}
          userProfile={userProfile}
          allTracks={tracks}
          profiles={profiles}
          onSave={(updated) => {
            setTracks(prev => upsertTrack(updated, prev, userProfile?.pubkey));
            setTrackMetadataModal(null);
          }}
          onClose={() => setTrackMetadataModal(null)}
        />
      )}

      {/* Album Information Hub */}
      {albumMetadataModal && (
        <AlbumMetadataModal
          album={albumMetadataModal}
          isEditable={albumMetadataModal.tracks.some(t => t.pubkey === userProfile?.pubkey)}
          userProfile={userProfile}
          allAlbums={allAlbums}
          profiles={profiles}
          onSave={(updatedTracks) => {
            setTracks(prev => mergeTrackBatches(updatedTracks, prev, userProfile?.pubkey));
            setAlbumMetadataModal(null);
          }}
          onClose={() => setAlbumMetadataModal(null)}
        />
      )}

      {/* Edit Playlist Modal */}
      {editingPlaylist && userProfile && (
        <PlaylistEditor
          playlist={editingPlaylist}
          allTracks={tracks}
          userProfile={userProfile as any}
          communityPubkeys={communityPubkeys}
          audioSettings={connectionSettings.audioSettings}
          onSave={handleEditPlaylistSave}
          onClose={() => setEditingPlaylist(null)}
        />
      )}

      {/* Onboarding Modal */}
      {showOnboarding && userProfile && (
        <OnboardingModal
          userProfile={userProfile}
          onComplete={handleOnboardingComplete}
          onClose={() => setShowOnboarding(false)}
        />
      )}

      {/* Welcome Slideshow Modal */}
      {showWelcomeModal && (
        <WelcomeModal
          onClose={handleCloseWelcomeModal}
        />
      )}
    </>
  );
}
