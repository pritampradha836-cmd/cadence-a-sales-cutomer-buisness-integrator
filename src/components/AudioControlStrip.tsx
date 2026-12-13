import React from 'react';
import { Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import { formatTime } from '../utils/format';

interface AudioControlStripProps {
  hasAudioSource: boolean;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onCycleRate: () => void;
}

export const AudioControlStrip: React.FC<AudioControlStripProps> = ({
  hasAudioSource,
  isPlaying,
  currentTime,
  duration,
  playbackRate,
  onTogglePlay,
  onSeek,
  onCycleRate,
}) => {
  const safeDuration = Math.max(1, duration);
  const progressPct = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));

  return (
    <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-slate-100">
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => onSeek(Math.max(0, currentTime - 10))}
          aria-label="Rewind 10 seconds"
          className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          title="Back 10s"
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause playback' : 'Play recording'}
          className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-slate-900 text-white hover:bg-slate-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          {isPlaying ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current translate-x-0.5" />
          )}
        </button>

        <button
          type="button"
          onClick={() => onSeek(Math.min(safeDuration, currentTime + 10))}
          aria-label="Forward 10 seconds"
          className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          title="Forward 10s"
        >
          <RotateCw className="w-4 h-4" />
        </button>
      </div>

      {/* Monospace timestamp */}
      <div className="font-mono text-xs text-slate-600 tabular-nums shrink-0 min-w-[92px]">
        <span className="font-semibold text-slate-900">{formatTime(currentTime)}</span>
        <span className="text-slate-400"> / {formatTime(safeDuration)}</span>
      </div>

      {/* Interactive Scrub Bar */}
      <div className="flex-1 min-w-[160px] flex items-center">
        <input
          type="range"
          min={0}
          max={safeDuration}
          step={0.5}
          value={Math.min(safeDuration, currentTime)}
          onChange={(e) => onSeek(Number(e.target.value))}
          aria-label="Seek call timeline"
          className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-blue-700"
          style={{
            background: `linear-gradient(to right, #1d4ed8 0%, #1d4ed8 ${progressPct}%, #e2e8f0 ${progressPct}%, #e2e8f0 100%)`,
          }}
        />
      </div>

      {/* Speed control & audio indicator */}
      <div className="flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={onCycleRate}
          className="px-2.5 py-1 font-mono text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded-md transition-colors tabular-nums cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          title="Change playback speed"
        >
          {playbackRate}x
        </button>
        {!hasAudioSource && (
          <span className="hidden sm:inline text-[11px] text-slate-400">
            Timeline preview · Upload audio for sound
          </span>
        )}
      </div>
    </div>
  );
};
