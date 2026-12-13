export type CallType = 'Sales' | 'Discovery';

export type SpeakerRole = 'Rep' | 'Prospect';

export type EngagementLevel = 'high' | 'neutral' | 'low';

export type SentimentTone = 'positive' | 'neutral' | 'cautious';

export interface SpeakerProfile {
  id: string;
  name: string;
  role: SpeakerRole;
  talkSharePct: number;
  turnCount: number;
}

export interface TranscriptUtterance {
  id: string;
  speakerId: string;
  speakerName: string;
  role: SpeakerRole;
  startSec: number;
  endSec: number;
  text: string;
  engagement: EngagementLevel;
  momentTag?: string;
}

export interface TimelinePoint {
  timeSec: number;
  engagementScore: number; // 0 to 100
  sentiment: SentimentTone;
  activeRole: SpeakerRole | 'Both' | 'Pause';
  keyMoment?: string;
}

export interface CoachingWin {
  id: string;
  title: string;
  timestampSec: number;
  quote: string;
  whyItWorked: string;
}

export interface CoachingOpportunity {
  id: string;
  title: string;
  timestampSec: number;
  quote: string;
  suggestedReframe: string;
  impact: string;
}

export interface CoachingCard {
  wins: CoachingWin[];
  opportunities: CoachingOpportunity[];
}

export interface CallMetrics {
  repTalkPct: number;
  prospectTalkPct: number;
  openQuestionsCount: number;
  longestMonologueSec: number;
  engagementTrend: 'Rising' | 'Steady' | 'Mixed' | 'Cooling';
  avgEngagementScore: number;
}

export interface CallAnalysis {
  id: string;
  title: string;
  callType: CallType;
  createdAt: string;
  durationSec: number;
  fileName?: string;
  isSample?: boolean;
  summary: string;
  metrics: CallMetrics;
  speakers: SpeakerProfile[];
  transcript: TranscriptUtterance[];
  timeline: TimelinePoint[];
  coaching: CoachingCard;
  rawTranscript?: string;
}

export type AnalyzeStage = 'uploading' | 'transcribing' | 'analyzing' | 'complete' | 'error';

export interface AnalyzeProgressEvent {
  type: 'stage' | 'complete' | 'error';
  stage?: AnalyzeStage;
  message?: string;
  analysis?: CallAnalysis;
}
