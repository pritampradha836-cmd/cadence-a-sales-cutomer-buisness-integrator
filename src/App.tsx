import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Menu, Trash2, Upload, X } from 'lucide-react';
import { AudioControlStrip } from './components/AudioControlStrip';
import { CoachingCardPane } from './components/CoachingCardPane';
import { EngagementTimeline } from './components/EngagementTimeline';
import { TranscriptPane } from './components/TranscriptPane';
import { UploadModal } from './components/UploadModal';
import { SAMPLE_CALLS } from './data/sampleCalls';
import type { CallAnalysis } from './types/call';
import { buildCoachingMarkdown, formatRelativeDate, formatTime } from './utils/format';

const STORAGE_KEY = 'cadence_analyzed_calls_v1';
const PLAYBACK_RATES = [1, 1.25, 1.5, 2];

function loadSavedCalls(): CallAnalysis[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [userCalls, setUserCalls] = useState<CallAnalysis[]>(() => loadSavedCalls());
  const [selectedCallId, setSelectedCallId] = useState<string>(() => {
    const saved = loadSavedCalls();
    return saved[0]?.id ?? SAMPLE_CALLS[0].id;
  });
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const [uploadOpen, setUploadOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const allCalls = useMemo(() => [...userCalls, ...SAMPLE_CALLS], [userCalls]);

  const activeCall: CallAnalysis = useMemo(() => {
    return allCalls.find((c) => c.id === selectedCallId) ?? allCalls[0];
  }, [allCalls, selectedCallId]);

  const activeAudioUrl = audioUrls[activeCall.id] ?? null;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(userCalls));
    } catch {
      // Ignore storage quota issues
    }
  }, [userCalls]);

  // Reset playback when switching calls
  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, [activeCall.id]);

  // Sync HTMLAudioElement playback rate
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, activeAudioUrl]);

  // Simulated timeline playhead advance when viewing a sample call without an audio blob
  useEffect(() => {
    if (!isPlaying || activeAudioUrl) return;
    const interval = window.setInterval(() => {
      setCurrentTime((prev) => {
        const next = prev + 0.25 * playbackRate;
        if (next >= activeCall.durationSec) {
          setIsPlaying(false);
          return activeCall.durationSec;
        }
        return next;
      });
    }, 250);
    return () => window.clearInterval(interval);
  }, [isPlaying, activeAudioUrl, playbackRate, activeCall.durationSec]);

  const handleTogglePlay = () => {
    if (activeAudioUrl && audioRef.current) {
      if (isPlaying) {
        audioRef.current.pause();
        setIsPlaying(false);
      } else {
        if (currentTime >= activeCall.durationSec - 0.5) {
          audioRef.current.currentTime = 0;
          setCurrentTime(0);
        }
        void audioRef.current.play();
        setIsPlaying(true);
      }
      return;
    }

    // Sample preview timer playback
    if (isPlaying) {
      setIsPlaying(false);
    } else {
      if (currentTime >= activeCall.durationSec - 0.5) {
        setCurrentTime(0);
      }
      setIsPlaying(true);
    }
  };

  const handleSeek = (timeSec: number) => {
    const clamped = Math.min(activeCall.durationSec, Math.max(0, timeSec));
    setCurrentTime(clamped);
    if (activeAudioUrl && audioRef.current) {
      audioRef.current.currentTime = clamped;
    }
  };

  const handleCycleRate = () => {
    const idx = PLAYBACK_RATES.indexOf(playbackRate);
    const next = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    setPlaybackRate(next);
  };

  const handleAnalysisComplete = (analysis: CallAnalysis, audioUrl: string) => {
    setUserCalls((prev) => [analysis, ...prev]);
    setAudioUrls((prev) => ({ ...prev, [analysis.id]: audioUrl }));
    setSelectedCallId(analysis.id);
    setMobileMenuOpen(false);
  };

  const handleDeleteUserCall = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const url = audioUrls[id];
    if (url) {
      URL.revokeObjectURL(url);
      setAudioUrls((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
    const remaining = userCalls.filter((c) => c.id !== id);
    setUserCalls(remaining);
    if (selectedCallId === id) {
      setSelectedCallId(remaining[0]?.id ?? SAMPLE_CALLS[0].id);
    }
  };

  const handleRenameSpeakers = (updates: Record<string, string>) => {
    const applyRename = (call: CallAnalysis): CallAnalysis => ({
      ...call,
      speakers: call.speakers.map((s) => ({
        ...s,
        name: (updates[s.id] ?? s.name).trim() || s.name,
      })),
      transcript: call.transcript.map((u) => ({
        ...u,
        speakerName: (updates[u.speakerId] ?? u.speakerName).trim() || u.speakerName,
      })),
    });

    if (activeCall.isSample) {
      // Save a customized copy into userCalls so edits persist cleanly
      const cloned: CallAnalysis = {
        ...applyRename(activeCall),
        id: `call-${Date.now()}`,
        isSample: false,
      };
      setUserCalls((prev) => [cloned, ...prev]);
      setSelectedCallId(cloned.id);
    } else {
      setUserCalls((prev) => prev.map((c) => (c.id === activeCall.id ? applyRename(c) : c)));
    }
  };

  const handleDownloadMarkdown = () => {
    const md = buildCoachingMarkdown(activeCall);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeSlug = activeCall.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    a.download = `${safeSlug || 'call-brief'}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Brand Header */}
      <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 shrink-0">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
          Cadence
        </span>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-800 rounded-md"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Action */}
      <div className="p-4 border-b border-slate-100 shrink-0">
        <button
          type="button"
          onClick={() => {
            setUploadOpen(true);
            setMobileMenuOpen(false);
          }}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Upload Audio</span>
        </button>
      </div>

      {/* Calls List */}
      <nav aria-label="Analyzed calls" className="flex-1 overflow-y-auto p-3 space-y-5">
        {userCalls.length > 0 && (
          <div>
            <p className="px-2.5 mb-2 text-[11px] font-semibold text-slate-500">
              Your Recordings
            </p>
            <ul className="space-y-1">
              {userCalls.map((call) => {
                const selected = call.id === activeCall.id;
                return (
                  <li key={call.id}>
                    <div
                      onClick={() => {
                        setSelectedCallId(call.id);
                        setMobileMenuOpen(false);
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedCallId(call.id);
                          setMobileMenuOpen(false);
                        }
                      }}
                      className={`group flex items-start justify-between gap-2 px-2.5 py-2.5 rounded-lg transition-colors cursor-pointer ${
                        selected
                          ? 'bg-slate-100 text-slate-900'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{call.title}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums truncate">
                          {call.callType} · {formatTime(call.durationSec)} · {call.metrics.avgEngagementScore}/100
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteUserCall(call.id, e)}
                        aria-label={`Delete ${call.title}`}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-slate-400 hover:text-red-600 rounded transition-opacity cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div>
          <p className="px-2.5 mb-2 text-[11px] font-semibold text-slate-500">
            Sample Calls
          </p>
          <ul className="space-y-1">
            {SAMPLE_CALLS.map((call) => {
              const selected = call.id === activeCall.id;
              return (
                <li key={call.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCallId(call.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full text-left px-2.5 py-2.5 rounded-lg transition-colors cursor-pointer ${
                      selected
                        ? 'bg-slate-100 text-slate-900'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-xs font-semibold truncate">{call.title}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums truncate">
                      {call.callType} · {formatTime(call.durationSec)} · {call.metrics.avgEngagementScore}/100
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Hidden native audio element for uploaded / recorded / synthesized files */}
      {activeAudioUrl && (
        <audio
          ref={audioRef}
          src={activeAudioUrl}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onEnded={() => setIsPlaying(false)}
          onPause={() => setIsPlaying(false)}
          onPlay={() => setIsPlaying(true)}
          preload="metadata"
        />
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[82vw] bg-white border-r border-slate-200 h-full">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, 2 compact single-line actions on right */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open call list"
              className="lg:hidden p-1.5 -ml-1.5 text-slate-600 hover:text-slate-900 rounded-md"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs min-w-0">
              <span className="text-slate-500 whitespace-nowrap shrink-0">Calls</span>
              <span className="text-slate-300" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 truncate">{activeCall.title}</span>
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Export Brief</span>
            </button>
            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New Analysis</span>
            </button>
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-6 py-6 space-y-5">
          {/* Call Header, Summary, Key Metrics & Audio Controls */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-5">
              <div className="space-y-2 max-w-3xl">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                  <span className="font-medium text-slate-700">{activeCall.callType} Call</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatRelativeDate(activeCall.createdAt)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{formatTime(activeCall.durationSec)}</span>
                  {activeCall.isSample && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Sample workspace call</span>
                    </>
                  )}
                </div>

                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                  {activeCall.title}
                </h1>

                <p className="text-sm leading-relaxed text-slate-600">
                  {activeCall.summary}
                </p>
              </div>

              {/* Clean 4-column tabular metric strip separated by vertical rules */}
              <dl className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-x-6 gap-y-4 xl:border-l xl:border-slate-200 xl:pl-6 shrink-0">
                <div>
                  <dt className="text-[11px] font-medium text-slate-500">Talk / Listen</dt>
                  <dd className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
                    {activeCall.metrics.repTalkPct}% / {activeCall.metrics.prospectTalkPct}%
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-slate-500">Avg Engagement</dt>
                  <dd className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
                    {activeCall.metrics.avgEngagementScore}/100{' '}
                    <span className="font-sans text-xs font-medium text-slate-500">
                      {activeCall.metrics.engagementTrend}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-slate-500">Open Questions</dt>
                  <dd className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
                    {activeCall.metrics.openQuestionsCount}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-slate-500">Longest Monologue</dt>
                  <dd className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
                    {formatTime(activeCall.metrics.longestMonologueSec)}
                  </dd>
                </div>
              </dl>
            </div>

            <AudioControlStrip
              hasAudioSource={Boolean(activeAudioUrl)}
              isPlaying={isPlaying}
              currentTime={currentTime}
              duration={activeCall.durationSec}
              playbackRate={playbackRate}
              onTogglePlay={handleTogglePlay}
              onSeek={handleSeek}
              onCycleRate={handleCycleRate}
            />
          </section>

          {/* Focal Anchor: Full-Width Engagement Timeline */}
          <EngagementTimeline
            call={activeCall}
            currentTime={currentTime}
            onSeek={handleSeek}
          />

          {/* Balanced 2-Column Analytical Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-7">
              <TranscriptPane
                call={activeCall}
                currentTime={currentTime}
                isPlaying={isPlaying}
                onSeek={handleSeek}
                onRenameSpeakers={handleRenameSpeakers}
              />
            </div>
            <div className="lg:col-span-5">
              <CoachingCardPane call={activeCall} onSeek={handleSeek} />
            </div>
          </div>
        </main>
      </div>

      {/* Upload & Recording Modal */}
      <UploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onAnalysisComplete={handleAnalysisComplete}
      />
    </div>
  );
}
