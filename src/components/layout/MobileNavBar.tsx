import { Compass, Search as SearchIcon, Radio, Library, UploadCloud, Sliders } from 'lucide-react';

interface MobileNavBarProps {
  activeTab: string;
  handleSetActiveTab: (tab: any) => void;
  setSelectedPlaylist: (playlist: any) => void;
  setNavAlbum: (album: any) => void;
  setNavArtist: (artist: any) => void;
  setNavYear: (year: any) => void;
  setViewingPubkey: (pubkey: any) => void;
}

export default function MobileNavBar({
  activeTab,
  handleSetActiveTab,
  setSelectedPlaylist,
  setNavAlbum,
  setNavArtist,
  setNavYear,
  setViewingPubkey,
}: MobileNavBarProps) {
  const items = [
    { tab: 'explore', icon: Compass, label: 'Explore', id: 'mobile-nav-explore' },
    { tab: 'search', icon: SearchIcon, label: 'Search', id: 'mobile-nav-search' },
    { tab: 'discover', icon: Radio, label: 'Feed', id: 'mobile-nav-feed' },
    { tab: 'library', icon: Library, label: 'Library', id: 'mobile-nav-library' },
    { tab: 'upload', icon: UploadCloud, label: 'Upload', id: 'mobile-nav-upload' },
    { tab: 'settings', icon: Sliders, label: 'Config', id: 'mobile-nav-settings' },
  ];

  return (
    <div className="lg:hidden min-h-16 pb-[env(safe-area-inset-bottom)] border-t border-white/5 bg-[#16161E] flex items-center justify-around px-2 relative z-50 shrink-0">
      {items.map(({ tab, icon: Icon, label, id }) => (
        <button
          key={tab}
          onClick={() => {
            handleSetActiveTab(tab as any);
            setSelectedPlaylist(null);
            setNavAlbum(null);
            setNavArtist(null);
            setNavYear(null);
            if (tab !== 'library') setViewingPubkey(null);
          }}
          className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
            activeTab === tab || (tab === 'library' && activeTab === 'playlist-detail')
              ? 'text-orange-400 font-extrabold scale-105'
              : 'text-zinc-400 hover:text-white'
          }`}
          id={id}
        >
          <Icon className="w-5 h-5 mb-0.5" />
          <span className="text-[9px] font-bold tracking-wide uppercase font-mono">{label}</span>
        </button>
      ))}
    </div>
  );
}
