import React from 'react';
import { UploadCloud } from 'lucide-react';

interface UploadDropzoneProps {
  dragActive: boolean;
  handleDrag: (e: React.DragEvent) => void;
  handleDrop: (e: React.DragEvent) => void;
  onClick: () => void;
}

export const UploadDropzone = React.memo(function UploadDropzone({
  dragActive,
  handleDrag,
  handleDrop,
  onClick
}: UploadDropzoneProps) {
  return (
    <div
      onDragEnter={handleDrag}
      onDragOver={handleDrag}
      onDragLeave={handleDrag}
      onDrop={handleDrop}
      onClick={onClick}
      className={`h-[400px] border-2 border-dashed rounded-3xl flex flex-col items-center justify-center space-y-6 transition-all cursor-pointer ${
        dragActive
          ? 'border-orange-500 bg-orange-500/5'
          : 'border-white/5 bg-[#16161E] hover:border-orange-500/20 hover:bg-[#1C1C26]'
      }`}
    >
      <div className="h-20 w-20 rounded-full bg-[#12121A] border border-white/5 flex items-center justify-center text-orange-400 group-hover:scale-110 transition-transform shadow-2xl">
        <UploadCloud className="w-10 h-10" />
      </div>
      <div className="text-center space-y-2">
        <h4 className="font-display font-black text-xl text-white">Select multiple audio tracks</h4>
        <p className="text-xs text-zinc-500 font-mono">Drag and drop or click to browse files</p>
      </div>
      <div className="flex gap-4">
        {['MP3', 'WAV', 'FLAC', 'M4A'].map(ext => (
          <span key={ext} className="px-3 py-1 bg-white/5 rounded-lg text-[10px] font-bold text-zinc-600 border border-white/5">{ext}</span>
        ))}
      </div>
    </div>
  );
});
