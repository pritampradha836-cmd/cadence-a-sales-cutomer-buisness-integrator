import React, { useState } from 'react';
import { ArrowUpRight, Check, CheckCircle2, Copy, Play } from 'lucide-react';
import type { CallAnalysis } from '../types/call';
import { buildCoachingMarkdown, formatTime } from '../utils/format';

interface CoachingCardPaneProps {
  call: CallAnalysis;
  onSeek: (timeSec: number) => void;
}

type CoachingTab = 'all' | 'wins' | 'opportunities';

export const CoachingCardPane: React.FC<CoachingCardPaneProps> = ({ call, onSeek }) => {
  const [activeTab, setActiveTab] = useState<CoachingTab>('all');
  const [copiedCard, setCopiedCard] = useState(false);
  const [copiedReframeId, setCopiedReframeId] = useState<string | null>(null);

  const handleCopyBrief = async () => {
    try {
      await navigator.clipboard.writeText(buildCoachingMarkdown(call));
      setCopiedCard(true);
      setTimeout(() => setCopiedCard(false), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const handleCopyReframe = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReframeId(id);
      setTimeout(() => setCopiedReframeId(null), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const showWins = activeTab === 'all' || activeTab === 'wins';
  const showOpps = activeTab === 'all' || activeTab === 'opportunities';

  return (
    <section
      aria-label="3-Wins and 3-Opportunities coaching card"
      className="bg-white border border-slate-200 rounded-xl flex flex-col min-h-[540px] lg:h-[680px]"
    >
      {/* Header */}
      <div className="p-5 pb-4 border-b border-slate-200 space-y-3.5 shrink-0">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Coaching Card</h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {call.coaching.wins.length} wins · {call.coaching.opportunities.length} opportunities
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyBrief}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {copiedCard ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                <span>Copied Brief</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copy Brief</span>
              </>
            )}
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Coaching card sections"
          className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg"
        >
          {(
            [
              { id: 'all', label: 'All (6)' },
              { id: 'wins', label: '3 Wins' },
              { id: 'opportunities', label: '3 Opportunities' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                activeTab === tab.id
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Coaching Content */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
        {showWins && (
          <div className="p-5 space-y-5">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>3 Wins — What Drove Momentum</span>
            </div>

            <ol className="space-y-5 divide-y divide-slate-100">
              {call.coaching.wins.map((win, index) => (
                <li key={win.id} className={index > 0 ? 'pt-5' : ''}>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                      <span className="font-mono text-xs font-medium text-emerald-700 mr-1.5 tabular-nums">
                        0{index + 1}.
                      </span>
                      {win.title}
                    </h3>
                    <button
                      type="button"
                      onClick={() => onSeek(win.timestampSec)}
                      className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-slate-500 hover:text-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
                      title="Jump to this moment"
                    >
                      <Play className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
                      <span>{formatTime(win.timestampSec)}</span>
                    </button>
                  </div>

                  {win.quote && (
                    <blockquote className="mt-2.5 text-xs leading-relaxed text-slate-600 italic bg-slate-50 px-3 py-2 rounded-md">
                      “{win.quote}”
                    </blockquote>
                  )}

                  <p className="mt-2 text-xs leading-relaxed text-slate-700">
                    {win.whyItWorked}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        )}

        {showOpps && (
          <div className="p-5 space-y-5">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
              <ArrowUpRight className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
              <span>3 Opportunities — High-Leverage Adjustments</span>
            </div>

            <ol className="space-y-5 divide-y divide-slate-100">
              {call.coaching.opportunities.map((opp, index) => (
                <li key={opp.id} className={index > 0 ? 'pt-5' : ''}>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                      <span className="font-mono text-xs font-medium text-amber-700 mr-1.5 tabular-nums">
                        0{index + 1}.
                      </span>
                      {opp.title}
                    </h3>
                    <button
                      type="button"
                      onClick={() => onSeek(opp.timestampSec)}
                      className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-slate-500 hover:text-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
                      title="Jump to this moment"
                    >
                      <Play className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
                      <span>{formatTime(opp.timestampSec)}</span>
                    </button>
                  </div>

                  {opp.quote && (
                    <blockquote className="mt-2.5 text-xs leading-relaxed text-slate-600 italic bg-slate-50 px-3 py-2 rounded-md">
                      “{opp.quote}”
                    </blockquote>
                  )}

                  <div className="mt-2.5 p-3 rounded-md bg-amber-50/70 border border-amber-200/70">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-[11px] font-semibold text-amber-900">
                        Suggested reframe
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyReframe(opp.id, opp.suggestedReframe)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 hover:text-amber-950 cursor-pointer"
                      >
                        {copiedReframeId === opp.id ? (
                          <>
                            <Check className="w-3 h-3" aria-hidden="true" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" aria-hidden="true" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-800">
                      “{opp.suggestedReframe}”
                    </p>
                  </div>

                  <p className="mt-2 text-xs leading-relaxed text-slate-600">
                    {opp.impact}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  );
};
