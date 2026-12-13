import type { CallAnalysis } from '../types/call';

export function formatTime(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function detectAudioDuration(file: File | Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const cleanup = () => {
      URL.revokeObjectURL(url);
    };
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.duration) : 0;
      cleanup();
      resolve(dur);
    };
    audio.onerror = () => {
      cleanup();
      resolve(0);
    };
    audio.src = url;
  });
}

export function buildCoachingMarkdown(call: CallAnalysis): string {
  const lines: string[] = [
    `# ${call.title}`,
    `${call.callType} Call · Duration ${formatTime(call.durationSec)} · Rep ${call.metrics.repTalkPct}% / Prospect ${call.metrics.prospectTalkPct}% · Avg Engagement ${call.metrics.avgEngagementScore}/100 (${call.metrics.engagementTrend})`,
    '',
    '## Executive Summary',
    call.summary,
    '',
    '## 3 Wins',
    ...call.coaching.wins.flatMap((w, i) => [
      `### 0${i + 1}. ${w.title} (${formatTime(w.timestampSec)})`,
      `> "${w.quote}"`,
      `${w.whyItWorked}`,
      '',
    ]),
    '## 3 Opportunities',
    ...call.coaching.opportunities.flatMap((o, i) => [
      `### 0${i + 1}. ${o.title} (${formatTime(o.timestampSec)})`,
      `> "${o.quote}"`,
      `**Suggested reframe:** "${o.suggestedReframe}"`,
      `**Expected impact:** ${o.impact}`,
      '',
    ]),
    '## Speaker-Labeled Transcript',
    ...call.transcript.map(
      (u) => `[${formatTime(u.startSec)}] **${u.speakerName} (${u.role})**: ${u.text}`,
    ),
  ];

  return lines.join('\n');
}
