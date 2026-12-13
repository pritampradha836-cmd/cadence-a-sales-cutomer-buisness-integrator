import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Pencil, Search, X } from 'lucide-react';
import type { CallAnalysis, SpeakerProfile, TranscriptUtterance } from '../types/call';
import { formatTime } from '../utils/format';

interface TranscriptPaneProps {
  call: CallAnalysis;
  currentTime: number;
  isPlaying: boolean;
  onSeek: (timeSec: number) => void;
  onRenameSpeakers: (updates: Record<string, string>) => void;
}

type FilterMode = 'all' | 'Rep' | 'Prospect' | 'moments';

function highlightMatch(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark key={idx} className="bg-amber-100 text-slate-900 rounded-xs px-0.5">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

export const TranscriptPane: React.FC<TranscriptPaneProps> = ({
  call,
  currentTime,
  isPlaying,
  onSeek,
  onRenameSpeakers,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [editingSpeakers, setEditingSpeakers] = useState(false);
  const [draftNames, setDraftNames] = useState<Record<string, string>>({});
  const activeRowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setEditingSpeakers(false);
    setSearchQuery('');
    setFilterMode('all');
  }, [call.id]);

  const activeUtteranceId = useMemo(() => {
    const match = call.transcript.find(
      (u) => currentTime >= u.startSec && currentTime <= u.endSec,
    );
    if (match) return match.id;
    // Otherwise nearest preceding utterance
    let latest: TranscriptUtterance | null = null;
    for (const u of call.transcript) {
      if (u.startSec <= currentTime) latest = u;
    }
    return latest?.id ?? null;
  }, [call.transcript, currentTime]);

  useEffect(() => {
    if (isPlaying && activeRowRef.current) {
      activeRowRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeUtteranceId, isPlaying]);

  const filteredTranscript = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return call.transcript.filter((u) => {
      if (filterMode === 'Rep' && u.role !== 'Rep') return false;
      if (filterMode === 'Prospect' && u.role !== 'Prospect') return false;
      if (filterMode === 'moments' && !u.momentTag) return false;
      if (q) {
        const hay = `${u.speakerName} ${u.text} ${u.momentTag || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [call.transcript, filterMode, searchQuery]);

  const openSpeakerEditor = () => {
    const initial: Record<string, string> = {};
    call.speakers.forEach((s: SpeakerProfile) => {
      initial[s.id] = s.name;
    });
    setDraftNames(initial);
    setEditingSpeakers(true);
  };

  const saveSpeakerNames = (e: React.FormEvent) => {
    e.preventDefault();
    onRenameSpeakers(draftNames);
    setEditingSpeakers(false);
  };

  return (
    <section
      aria-label="Speaker-labeled transcript"
      className="bg-white border border-slate-200 rounded-xl flex flex-col min-h-[540px] lg:h-[680px]"
    >
      {/* Header & Controls */}
      <div className="p-5 pb-4 border-b border-slate-200 space-y-3.5 shrink-0">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Speaker-Labeled Transcript</h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {filteredTranscript.length} of {call.transcript.length} turns shown
            </p>
          </div>
          <button
            type="button"
            onClick={editingSpeakers ? () => setEditingSpeakers(false) : openSpeakerEditor}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {editingSpeakers ? (
              <>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cancel</span>
              </>
            ) : (
              <>
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Edit Speakers</span>
              </>
            )}
          </button>
        </div>

        {/* Inline speaker editor */}
        {editingSpeakers && (
          <form
            onSubmit={saveSpeakerNames}
            className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {call.speakers.map((speaker) => (
                <label key={speaker.id} className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600">
                    {speaker.role} name ({speaker.talkSharePct}% talk time)
                  </span>
                  <input
                    type="text"
                    value={draftNames[speaker.id] ?? speaker.name}
                    onChange={(e) =>
                      setDraftNames((prev) => ({ ...prev, [speaker.id]: e.target.value }))
                    }
                    className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    required
                  />
                </label>
              ))}
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Save Names</span>
              </button>
            </div>
          </form>
        )}

        {/* Search + Segmented Filter Row */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search quotes, objections, or topics..."
              aria-label="Search transcript"
              className="w-full pl-8.5 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            />
          </div>

          <div
            role="tablist"
            aria-label="Filter transcript turns"
            className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg shrink-0"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'Rep', label: 'Rep' },
                { id: 'Prospect', label: 'Prospect' },
                { id: 'moments', label: 'Key Moments' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filterMode === tab.id}
                onClick={() => setFilterMode(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  filterMode === tab.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Scrollable Transcript Stream */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
        {filteredTranscript.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700">No transcript turns match your filter.</p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setFilterMode('all');
              }}
              className="mt-3 px-3.5 py-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 cursor-pointer"
            >
              Reset transcript filters
            </button>
          </div>
        ) : (
          filteredTranscript.map((u) => {
            const isActive = u.id === activeUtteranceId;
            return (
              <div
                key={u.id}
                ref={isActive ? activeRowRef : null}
                onClick={() => onSeek(u.startSec)}
                className={`px-5 py-4 transition-colors cursor-pointer ${
                  isActive ? 'bg-blue-50/55' : 'hover:bg-slate-50/80'
                }`}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1.5">
                  <div className="flex flex-wrap items-baseline gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        u.role === 'Rep' ? 'text-blue-800' : 'text-teal-800'
                      }`}
                    >
                      {u.speakerName}
                    </span>
                    <span className="text-slate-400" aria-hidden="true">·</span>
                    <span className="text-slate-500">{u.role}</span>
                    {u.momentTag && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="font-medium text-slate-700">{u.momentTag}</span>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSeek(u.startSec);
                    }}
                    className="font-mono text-[11px] text-slate-500 hover:text-blue-700 tabular-nums shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
                    title="Jump to timestamp"
                  >
                    {formatTime(u.startSec)}
                  </button>
                </div>

                <p className="text-[14.5px] leading-relaxed text-slate-800">
                  {highlightMatch(u.text, searchQuery)}
                </p>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};
