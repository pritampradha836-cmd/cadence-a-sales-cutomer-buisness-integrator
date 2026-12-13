import React, { useMemo, useRef, useState } from 'react';
import type { CallAnalysis, TimelinePoint } from '../types/call';
import { formatTime } from '../utils/format';

interface EngagementTimelineProps {
  call: CallAnalysis;
  currentTime: number;
  onSeek: (timeSec: number) => void;
}

const CHART_WIDTH = 960;
const CURVE_TOP = 20;
const CURVE_HEIGHT = 112;
const CURVE_BOTTOM = CURVE_TOP + CURVE_HEIGHT;
const TRACK_TOP = CURVE_BOTTOM + 24;
const TRACK_HEIGHT = 14;
const TRACK_GAP = 10;
const SVG_HEIGHT = TRACK_TOP + TRACK_HEIGHT * 2 + TRACK_GAP + 28;
const PAD_LEFT = 42;
const PAD_RIGHT = 18;

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  return d;
}

export const EngagementTimeline: React.FC<EngagementTimelineProps> = ({
  call,
  currentTime,
  onSeek,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoverSec, setHoverSec] = useState<number | null>(null);

  const duration = Math.max(1, call.durationSec);
  const plotWidth = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;

  const toX = (sec: number) => PAD_LEFT + (Math.min(duration, Math.max(0, sec)) / duration) * plotWidth;
  const toY = (score: number) => CURVE_BOTTOM - (Math.min(100, Math.max(0, score)) / 100) * CURVE_HEIGHT;

  const { linePath, areaPath, keyMoments, mappedPoints } = useMemo(() => {
    const pts = call.timeline.map((p) => ({
      ...p,
      x: toX(p.timeSec),
      y: toY(p.engagementScore),
    }));

    const line = buildSmoothPath(pts);
    const area =
      pts.length >= 2
        ? `${line} L ${pts[pts.length - 1].x} ${CURVE_BOTTOM} L ${pts[0].x} ${CURVE_BOTTOM} Z`
        : '';

    const moments = pts.filter((p) => Boolean(p.keyMoment));
    return {
      linePath: line,
      areaPath: area,
      keyMoments: moments,
      mappedPoints: pts,
    };
  }, [call.timeline, duration]);

  const nearestHoverPoint: (TimelinePoint & { x: number; y: number }) | null = useMemo(() => {
    if (hoverSec === null || mappedPoints.length === 0) return null;
    let best = mappedPoints[0];
    let bestDist = Math.abs(best.timeSec - hoverSec);
    for (const pt of mappedPoints) {
      const dist = Math.abs(pt.timeSec - hoverSec);
      if (dist < bestDist) {
        best = pt;
        bestDist = dist;
      }
    }
    return best;
  }, [hoverSec, mappedPoints]);

  const timeTicks = useMemo(() => {
    const count = 5;
    return Array.from({ length: count + 1 }, (_, i) => Math.round((duration * i) / count));
  }, [duration]);

  const getSecFromPointer = (clientX: number): number => {
    const svg = svgRef.current;
    if (!svg) return 0;
    const rect = svg.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * CHART_WIDTH;
    const clampedPlotX = Math.min(PAD_LEFT + plotWidth, Math.max(PAD_LEFT, relX));
    return ((clampedPlotX - PAD_LEFT) / plotWidth) * duration;
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    setHoverSec(getSecFromPointer(e.clientX));
  };

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    onSeek(getSecFromPointer(e.clientX));
  };

  const playheadX = toX(currentTime);
  const repLabel = call.speakers.find((s) => s.role === 'Rep')?.name || 'Rep';
  const prospectLabel = call.speakers.find((s) => s.role === 'Prospect')?.name || 'Prospect';

  const sentimentColor = (sentiment: TimelinePoint['sentiment']) => {
    if (sentiment === 'positive') return '#0f766e';
    if (sentiment === 'cautious') return '#b45309';
    return '#475569';
  };

  return (
    <section
      aria-label="Engagement timeline"
      className="bg-white border border-slate-200 rounded-xl p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-4 mb-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Engagement Timeline</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Click anywhere on the curve or speaker tracks to jump to that moment in the call.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 tabular-nums">
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-2.5 h-0.5 bg-blue-700" aria-hidden="true" />
            <span>{repLabel} ({call.metrics.repTalkPct}%)</span>
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-2.5 h-0.5 bg-teal-700" aria-hidden="true" />
            <span>{prospectLabel} ({call.metrics.prospectTalkPct}%)</span>
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span>
            Avg engagement <strong className="font-mono font-semibold text-slate-900">{call.metrics.avgEngagementScore}</strong>/100 ({call.metrics.engagementTrend})
          </span>
        </div>
      </div>

      <div className="relative select-none">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${CHART_WIDTH} ${SVG_HEIGHT}`}
          className="w-full h-auto cursor-pointer overflow-visible"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverSec(null)}
          onClick={handleClick}
          role="img"
          aria-label="Prospect engagement score over call duration with speaker talk tracks"
        >
          <defs>
            <linearGradient id="engagementFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0f766e" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#0f766e" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal reference gridlines */}
          {[25, 50, 75, 100].map((val) => {
            const y = toY(val);
            return (
              <g key={val}>
                <line
                  x1={PAD_LEFT}
                  x2={CHART_WIDTH - PAD_RIGHT}
                  y1={y}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeWidth="1"
                  strokeDasharray={val === 50 ? '3 3' : undefined}
                />
                <text
                  x={PAD_LEFT - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-slate-400 text-[10px] font-mono tabular-nums"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {/* Baseline */}
          <line
            x1={PAD_LEFT}
            x2={CHART_WIDTH - PAD_RIGHT}
            y1={CURVE_BOTTOM}
            y2={CURVE_BOTTOM}
            stroke="#cbd5e1"
            strokeWidth="1"
          />

          {/* Engagement area and curve */}
          {areaPath && <path d={areaPath} fill="url(#engagementFill)" />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="#0f766e"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Pivotal key moment markers */}
          {keyMoments.map((pt, idx) => (
            <g
              key={`${pt.timeSec}-${idx}`}
              onClick={(e) => {
                e.stopPropagation();
                onSeek(pt.timeSec);
              }}
              className="cursor-pointer"
            >
              <line
                x1={pt.x}
                x2={pt.x}
                y1={pt.y}
                y2={CURVE_BOTTOM}
                stroke={sentimentColor(pt.sentiment)}
                strokeOpacity="0.3"
                strokeWidth="1"
                strokeDasharray="2 2"
              />
              <circle
                cx={pt.x}
                cy={pt.y}
                r="4.5"
                fill="#ffffff"
                stroke={sentimentColor(pt.sentiment)}
                strokeWidth="2"
              />
            </g>
          ))}

          {/* Speaker activity tracks */}
          <text
            x={PAD_LEFT - 8}
            y={TRACK_TOP + 10}
            textAnchor="end"
            className="fill-slate-500 text-[10px] font-medium"
          >
            Rep
          </text>
          <rect
            x={PAD_LEFT}
            y={TRACK_TOP}
            width={plotWidth}
            height={TRACK_HEIGHT}
            rx="3"
            fill="#f1f5f9"
          />

          <text
            x={PAD_LEFT - 8}
            y={TRACK_TOP + TRACK_HEIGHT + TRACK_GAP + 10}
            textAnchor="end"
            className="fill-slate-500 text-[10px] font-medium"
          >
            Buyer
          </text>
          <rect
            x={PAD_LEFT}
            y={TRACK_TOP + TRACK_HEIGHT + TRACK_GAP}
            width={plotWidth}
            height={TRACK_HEIGHT}
            rx="3"
            fill="#f1f5f9"
          />

          {/* Utterance bars on speaker lanes */}
          {call.transcript.map((u) => {
            const x1 = toX(u.startSec);
            const x2 = toX(u.endSec);
            const width = Math.max(3, x2 - x1);
            const y = u.role === 'Rep' ? TRACK_TOP + 2 : TRACK_TOP + TRACK_HEIGHT + TRACK_GAP + 2;
            const isCurrent = currentTime >= u.startSec && currentTime <= u.endSec;
            return (
              <rect
                key={u.id}
                x={x1}
                y={y}
                width={width}
                height={TRACK_HEIGHT - 4}
                rx="2"
                fill={u.role === 'Rep' ? '#1d4ed8' : '#0f766e'}
                fillOpacity={isCurrent ? 1 : 0.72}
              />
            );
          })}

          {/* Time axis labels */}
          {timeTicks.map((sec) => (
            <text
              key={sec}
              x={toX(sec)}
              y={SVG_HEIGHT - 4}
              textAnchor={sec === 0 ? 'start' : sec === duration ? 'end' : 'middle'}
              className="fill-slate-400 text-[10px] font-mono tabular-nums"
            >
              {formatTime(sec)}
            </text>
          ))}

          {/* Hover cursor */}
          {hoverSec !== null && (
            <line
              x1={toX(hoverSec)}
              x2={toX(hoverSec)}
              y1={CURVE_TOP}
              y2={TRACK_TOP + TRACK_HEIGHT * 2 + TRACK_GAP}
              stroke="#94a3b8"
              strokeWidth="1"
              strokeDasharray="3 3"
              pointerEvents="none"
            />
          )}

          {/* Active playhead */}
          <g pointerEvents="none">
            <line
              x1={playheadX}
              x2={playheadX}
              y1={CURVE_TOP - 4}
              y2={TRACK_TOP + TRACK_HEIGHT * 2 + TRACK_GAP + 4}
              stroke="#0f172a"
              strokeWidth="1.5"
            />
            <polygon
              points={`${playheadX - 4},${CURVE_TOP - 6} ${playheadX + 4},${CURVE_TOP - 6} ${playheadX},${CURVE_TOP}`}
              fill="#0f172a"
            />
          </g>
        </svg>

        {/* Hover inspection strip */}
        {nearestHoverPoint && hoverSec !== null && (
          <div
            className="pointer-events-none absolute top-1 z-10 max-w-xs rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-sm backdrop-blur-xs"
            style={{
              left: `${Math.min(72, Math.max(4, (hoverSec / duration) * 100))}%`,
            }}
          >
            <div className="flex items-center gap-2 font-mono text-[11px] text-slate-500 tabular-nums">
              <span className="font-semibold text-slate-900">{formatTime(hoverSec)}</span>
              <span aria-hidden="true">·</span>
              <span>Engagement {nearestHoverPoint.engagementScore}/100</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{nearestHoverPoint.sentiment}</span>
            </div>
            {nearestHoverPoint.keyMoment && (
              <p className="mt-1 font-medium text-slate-800">{nearestHoverPoint.keyMoment}</p>
            )}
          </div>
        )}
      </div>

      {/* Clickable key moments index strip */}
      {keyMoments.length > 0 && (
        <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
          <span className="text-slate-500 font-medium shrink-0">Key moments</span>
          {keyMoments.map((m, idx) => (
            <button
              key={`${m.timeSec}-${idx}`}
              type="button"
              onClick={() => onSeek(m.timeSec)}
              className="inline-flex items-baseline gap-1.5 text-left text-slate-700 hover:text-blue-700 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
            >
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                {formatTime(m.timeSec)}
              </span>
              <span className="font-medium">{m.keyMoment}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
};
