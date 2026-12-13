import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { CallAnalysis, CallType, SpeakerRole, TimelinePoint, TranscriptUtterance } from './src/types/call.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Shared server-side Gemini clients
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please add your key in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Dedicated v1beta client for Gemini 3.8 multi-speaker TTS demo generation
let cachedTtsClient: GoogleGenAI | null = null;
function getTtsClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please add your key in Settings > Secrets.');
  }
  if (!cachedTtsClient) {
    cachedTtsClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsClient;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB limit
  },
});

const ALLOWED_AUDIO_MIME_PREFIXES = ['audio/', 'video/webm', 'video/mp4', 'application/ogg'];

function normalizeMimeType(rawMime: string, originalName: string): string {
  const lower = (rawMime || '').toLowerCase().split(';')[0].trim();
  if (lower && lower !== 'application/octet-stream') {
    if (lower === 'audio/x-wav') return 'audio/wav';
    if (lower === 'audio/x-m4a' || lower === 'audio/m4a') return 'audio/mp4';
    if (lower === 'video/webm') return 'audio/webm';
    return lower;
  }
  const ext = path.extname(originalName).toLowerCase();
  const map: Record<string, string> = {
    '.mp3': 'audio/mp3',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.mp4': 'audio/mp4',
    '.webm': 'audio/webm',
    '.ogg': 'audio/ogg',
    '.flac': 'audio/flac',
    '.aac': 'audio/aac',
  };
  return map[ext] || 'audio/mp3';
}

function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return 'Gemini API authentication failed. Check your API key in the Settings > Secrets panel.';
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return 'Gemini API rate limit reached. Wait a moment and try again, or select a billing-enabled API key in Settings > Secrets.';
  }
  if (raw.includes('GEMINI_API_KEY')) {
    return raw;
  }
  return `Analysis failed: ${raw}`;
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes('503') || msg.includes('500') || msg.includes('ECONNRESET') || msg.includes('fetch failed');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 800 * attempt));
    }
  }
  throw lastError;
}

const analysisResponseSchema = {
  type: Type.OBJECT,
  required: ['title', 'summary', 'metrics', 'speakers', 'transcript', 'timeline', 'coaching'],
  properties: {
    title: {
      type: Type.STRING,
      description: 'Concise, natural title for the call (e.g., "Discovery — Enterprise Workflow Audit").',
    },
    summary: {
      type: Type.STRING,
      description: '2-sentence objective executive summary of what happened on the call and the current deal or discovery status.',
    },
    metrics: {
      type: Type.OBJECT,
      required: [
        'repTalkPct',
        'prospectTalkPct',
        'openQuestionsCount',
        'longestMonologueSec',
        'engagementTrend',
        'avgEngagementScore',
      ],
      properties: {
        repTalkPct: { type: Type.INTEGER, description: 'Percentage of talk time by Rep (0-100).' },
        prospectTalkPct: { type: Type.INTEGER, description: 'Percentage of talk time by Prospect (0-100).' },
        openQuestionsCount: { type: Type.INTEGER, description: 'Count of open-ended discovery questions asked by the Rep.' },
        longestMonologueSec: { type: Type.INTEGER, description: 'Longest uninterrupted speaking turn in seconds.' },
        engagementTrend: {
          type: Type.STRING,
          description: 'Must be one of: Rising, Steady, Mixed, Cooling.',
        },
        avgEngagementScore: { type: Type.INTEGER, description: 'Average prospect engagement score 0-100.' },
      },
    },
    speakers: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ['id', 'name', 'role', 'talkSharePct', 'turnCount'],
        properties: {
          id: { type: Type.STRING },
          name: { type: Type.STRING, description: 'Speaker name if mentioned, otherwise "Speaker 1 (Rep)" or "Speaker 2 (Prospect)".' },
          role: { type: Type.STRING, description: 'Either "Rep" or "Prospect".' },
          talkSharePct: { type: Type.INTEGER },
          turnCount: { type: Type.INTEGER },
        },
      },
    },
    transcript: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ['id', 'speakerId', 'speakerName', 'role', 'startSec', 'endSec', 'text', 'engagement'],
        properties: {
          id: { type: Type.STRING },
          speakerId: { type: Type.STRING },
          speakerName: { type: Type.STRING },
          role: { type: Type.STRING, description: 'Either "Rep" or "Prospect".' },
          startSec: { type: Type.NUMBER, description: 'Start time in seconds from 0.' },
          endSec: { type: Type.NUMBER, description: 'End time in seconds.' },
          text: { type: Type.STRING, description: 'Clean verbatim utterance text.' },
          engagement: { type: Type.STRING, description: 'One of: high, neutral, low.' },
          momentTag: {
            type: Type.STRING,
            description: 'Optional short tag ONLY for notable turns (e.g. "Pain point", "Discovery question", "Objection", "Value proof", "Next step", "Buying signal"). Leave empty string for routine turns.',
          },
        },
      },
    },
    timeline: {
      type: Type.ARRAY,
      description: '10 to 24 chronologically ordered engagement points spanning the entire call from start to end.',
      items: {
        type: Type.OBJECT,
        required: ['timeSec', 'engagementScore', 'sentiment', 'activeRole'],
        properties: {
          timeSec: { type: Type.NUMBER },
          engagementScore: { type: Type.INTEGER, description: '0 to 100 engagement score at this moment.' },
          sentiment: { type: Type.STRING, description: 'One of: positive, neutral, cautious.' },
          activeRole: { type: Type.STRING, description: 'One of: Rep, Prospect, Both, Pause.' },
          keyMoment: {
            type: Type.STRING,
            description: 'Optional concise 3-7 word turning-point label for 3 to 5 pivotal moments across the call.',
          },
        },
      },
    },
    coaching: {
      type: Type.OBJECT,
      required: ['wins', 'opportunities'],
      properties: {
        wins: {
          type: Type.ARRAY,
          description: 'Exactly 3 concrete wins grounded in real moments from this call.',
          items: {
            type: Type.OBJECT,
            required: ['id', 'title', 'timestampSec', 'quote', 'whyItWorked'],
            properties: {
              id: { type: Type.STRING },
              title: { type: Type.STRING },
              timestampSec: { type: Type.NUMBER },
              quote: { type: Type.STRING, description: 'Exact short verbatim quote from the transcript.' },
              whyItWorked: { type: Type.STRING, description: 'Specific coaching explanation tied to buyer behavior.' },
            },
          },
        },
        opportunities: {
          type: Type.ARRAY,
          description: 'Exactly 3 concrete coaching opportunities grounded in real moments from this call.',
          items: {
            type: Type.OBJECT,
            required: ['id', 'title', 'timestampSec', 'quote', 'suggestedReframe', 'impact'],
            properties: {
              id: { type: Type.STRING },
              title: { type: Type.STRING },
              timestampSec: { type: Type.NUMBER },
              quote: { type: Type.STRING, description: 'Exact short verbatim quote from the missed moment.' },
              suggestedReframe: { type: Type.STRING, description: 'Concrete verbatim alternative phrasing the rep could say next time.' },
              impact: { type: Type.STRING, description: 'Why this change improves discovery depth or deal momentum.' },
            },
          },
        },
      },
    },
  },
};

function sanitizeAnalysis(
  raw: Record<string, unknown>,
  options: {
    callType: CallType;
    durationSec: number;
    fileName?: string;
    customTitle?: string;
    rawTranscript: string;
  },
): CallAnalysis {
  const transcriptRaw = Array.isArray(raw.transcript) ? raw.transcript : [];
  const transcript: TranscriptUtterance[] = transcriptRaw.map((item: any, idx: number) => {
    const role: SpeakerRole = item?.role === 'Rep' ? 'Rep' : 'Prospect';
    const startSec = Math.max(0, Number(item?.startSec) || 0);
    const endSec = Math.max(startSec + 1, Number(item?.endSec) || startSec + 6);
    const engagement = item?.engagement === 'high' || item?.engagement === 'low' ? item.engagement : 'neutral';
    const momentTag = typeof item?.momentTag === 'string' && item.momentTag.trim().length > 0 ? item.momentTag.trim() : undefined;
    return {
      id: String(item?.id || `u-${idx + 1}`),
      speakerId: String(item?.speakerId || (role === 'Rep' ? 'spk-rep' : 'spk-prospect')),
      speakerName: String(item?.speakerName || (role === 'Rep' ? 'Account Rep' : 'Prospect')),
      role,
      startSec,
      endSec,
      text: String(item?.text || '').trim(),
      engagement,
      momentTag,
    };
  }).filter((u) => u.text.length > 0);

  const inferredDuration =
    options.durationSec > 0
      ? Math.round(options.durationSec)
      : Math.max(30, Math.ceil(transcript.reduce((max, u) => Math.max(max, u.endSec), 60)));

  // Clamp utterance timestamps cleanly within inferredDuration
  for (const u of transcript) {
    u.startSec = Math.min(u.startSec, Math.max(0, inferredDuration - 1));
    u.endSec = Math.min(Math.max(u.endSec, u.startSec + 1), inferredDuration);
  }

  const timelineRaw = Array.isArray(raw.timeline) ? raw.timeline : [];
  const timeline: TimelinePoint[] = timelineRaw
    .map((pt: any) => ({
      timeSec: Math.min(inferredDuration, Math.max(0, Number(pt?.timeSec) || 0)),
      engagementScore: Math.min(100, Math.max(5, Math.round(Number(pt?.engagementScore) || 60))),
      sentiment: (pt?.sentiment === 'positive' || pt?.sentiment === 'cautious' ? pt.sentiment : 'neutral') as TimelinePoint['sentiment'],
      activeRole: (['Rep', 'Prospect', 'Both', 'Pause'].includes(pt?.activeRole) ? pt.activeRole : 'Prospect') as TimelinePoint['activeRole'],
      keyMoment: typeof pt?.keyMoment === 'string' && pt.keyMoment.trim().length > 0 ? pt.keyMoment.trim() : undefined,
    }))
    .sort((a, b) => a.timeSec - b.timeSec);

  const rawMetrics = (raw.metrics || {}) as Record<string, any>;
  let repTalkPct = Math.min(100, Math.max(0, Math.round(Number(rawMetrics.repTalkPct) || 45)));
  let prospectTalkPct = Math.min(100, Math.max(0, Math.round(Number(rawMetrics.prospectTalkPct) || 100 - repTalkPct)));
  if (repTalkPct + prospectTalkPct !== 100) {
    prospectTalkPct = Math.max(0, 100 - repTalkPct);
  }

  const trendCandidates = ['Rising', 'Steady', 'Mixed', 'Cooling'] as const;
  const engagementTrend = trendCandidates.includes(rawMetrics.engagementTrend)
    ? rawMetrics.engagementTrend
    : 'Steady';

  const avgEngagementScore =
    timeline.length > 0
      ? Math.round(timeline.reduce((sum, p) => sum + p.engagementScore, 0) / timeline.length)
      : Math.min(100, Math.max(0, Math.round(Number(rawMetrics.avgEngagementScore) || 68)));

  const rawSpeakers = Array.isArray(raw.speakers) ? raw.speakers : [];
  const speakers =
    rawSpeakers.length > 0
      ? rawSpeakers.map((s: any, idx: number) => ({
          id: String(s?.id || `spk-${idx + 1}`),
          name: String(s?.name || `Speaker ${idx + 1}`),
          role: (s?.role === 'Rep' ? 'Rep' : 'Prospect') as SpeakerRole,
          talkSharePct: Math.min(100, Math.max(0, Math.round(Number(s?.talkSharePct) || 50))),
          turnCount: Math.max(1, Math.round(Number(s?.turnCount) || 1)),
        }))
      : [
          { id: 'spk-rep', name: 'Account Rep', role: 'Rep' as SpeakerRole, talkSharePct: repTalkPct, turnCount: transcript.filter((u) => u.role === 'Rep').length },
          { id: 'spk-prospect', name: 'Prospect', role: 'Prospect' as SpeakerRole, talkSharePct: prospectTalkPct, turnCount: transcript.filter((u) => u.role === 'Prospect').length },
        ];

  const rawCoaching = (raw.coaching || {}) as Record<string, any>;
  const wins = (Array.isArray(rawCoaching.wins) ? rawCoaching.wins : []).slice(0, 3).map((w: any, i: number) => ({
    id: String(w?.id || `win-${i + 1}`),
    title: String(w?.title || `Strength ${i + 1}`),
    timestampSec: Math.min(inferredDuration, Math.max(0, Number(w?.timestampSec) || 0)),
    quote: String(w?.quote || '').trim(),
    whyItWorked: String(w?.whyItWorked || '').trim(),
  }));

  const opportunities = (Array.isArray(rawCoaching.opportunities) ? rawCoaching.opportunities : [])
    .slice(0, 3)
    .map((o: any, i: number) => ({
      id: String(o?.id || `opp-${i + 1}`),
      title: String(o?.title || `Opportunity ${i + 1}`),
      timestampSec: Math.min(inferredDuration, Math.max(0, Number(o?.timestampSec) || 0)),
      quote: String(o?.quote || '').trim(),
      suggestedReframe: String(o?.suggestedReframe || '').trim(),
      impact: String(o?.impact || '').trim(),
    }));

  return {
    id: `call-${Date.now()}`,
    title: (options.customTitle?.trim() || String(raw.title || 'Recorded Call Analysis')).trim(),
    callType: options.callType,
    createdAt: new Date().toISOString(),
    durationSec: inferredDuration,
    fileName: options.fileName,
    summary: String(raw.summary || 'Call transcribed and analyzed for speaker balance, engagement dynamics, and coaching opportunities.').trim(),
    metrics: {
      repTalkPct,
      prospectTalkPct,
      openQuestionsCount: Math.max(0, Math.round(Number(rawMetrics.openQuestionsCount) || 0)),
      longestMonologueSec: Math.max(0, Math.round(Number(rawMetrics.longestMonologueSec) || 0)),
      engagementTrend,
      avgEngagementScore,
    },
    speakers,
    transcript,
    timeline,
    coaching: {
      wins,
      opportunities,
    },
    rawTranscript: options.rawTranscript,
  };
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Generate a realistic 2-speaker sales discovery audio clip using Gemini 3.8 multi-speaker TTS
  app.post('/api/generate-demo-audio', async (_req: Request, res: Response) => {
    try {
      const ttsAi = getTtsClient();
      const response = await withRetry(() =>
        ttsAi.models.generateContent({
          model: 'gemini-3.8-flash-tts',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: 'Elena: Thanks for making time today, Marcus. Before I show anything on screen, what prompted you to take a look at deployment automation this quarter?',
                  speechMetadata: {
                    speaker: 'Elena',
                    style: 'Warm, consultative enterprise account executive, clear pacing',
                  },
                },
                {
                  text: 'Marcus: Honestly, our release engineers spend almost every Thursday night babysitting rollback scripts. Last month a bad config took checkout offline for forty minutes and the board asked why we still do manual approvals.',
                  speechMetadata: {
                    speaker: 'Marcus',
                    style: 'Candid engineering VP, slightly pressed for time, thoughtful',
                  },
                },
                {
                  text: 'Elena: Forty minutes of checkout downtime is huge. |yeah| We actually have automated canary rollbacks, SOC 2 audit trails, Slack approvals, and Jira webhooks out of the box—so we could drop your release time by seventy percent.',
                  speechMetadata: {
                    speaker: 'Elena',
                    style: 'Enthusiastic rep pitching a bit too fast',
                  },
                },
                {
                  text: 'Marcus: That sounds nice, though we already got burned by a tool last year that promised zero-config rollbacks and broke our Kubernetes staging cluster. Plus finance froze new software spend unless it replaces an existing contract.',
                  speechMetadata: {
                    speaker: 'Marcus',
                    style: 'Skeptical, cautious engineering leader raising real objections',
                  },
                },
                {
                  text: 'Elena: Fair point. What broke in staging last time, and which contracts are coming up for renewal in the next ninety days?',
                  speechMetadata: {
                    speaker: 'Elena',
                    style: 'Calm, curious, back in discovery mode',
                  },
                },
                {
                  text: 'Marcus: Their agent could not handle multi-region secrets. And our legacy CI runner contract renews in six weeks for about ninety thousand a year. If you can prove multi-region parity in a sandbox with my lead SRE next Tuesday, I will bring our CFO into the follow-up.',
                  speechMetadata: {
                    speaker: 'Marcus',
                    style: 'Engaged, concrete, leaning in with clear buying criteria',
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              multiSpeakerVoiceConfig: {
                speakerVoiceConfigs: [
                  {
                    speaker: 'Elena',
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName: 'Kore' },
                    },
                  },
                  {
                    speaker: 'Marcus',
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName: 'Charon' },
                    },
                  },
                ],
              },
            },
          },
        }),
      );

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: 'Audio synthesis did not return audio data.' });
        return;
      }

      const wavBuffer = Buffer.from(base64Audio, 'base64');
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Content-Disposition', 'inline; filename="sample-discovery-call.wav"');
      res.send(wavBuffer);
    } catch (err) {
      res.status(500).json({ error: formatGeminiError(err) });
    }
  });

  // Main audio upload + Gemini transcription + structured engagement & coaching analysis (NDJSON stream)
  app.post('/api/analyze-call', upload.single('audio'), async (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const sendEvent = (payload: Record<string, unknown>) => {
      res.write(`${JSON.stringify(payload)}\n`);
    };

    try {
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        sendEvent({ type: 'error', message: 'No audio file was received. Please choose an audio recording and try again.' });
        res.end();
        return;
      }

      const mimeType = normalizeMimeType(file.mimetype, file.originalname);
      const isSupportedMime = ALLOWED_AUDIO_MIME_PREFIXES.some((prefix) => mimeType.startsWith(prefix));
      if (!isSupportedMime) {
        sendEvent({
          type: 'error',
          message: `Unsupported file format (${mimeType}). Please upload MP3, WAV, M4A, WebM, OGG, or FLAC audio.`,
        });
        res.end();
        return;
      }

      const callType: CallType = req.body?.callType === 'Sales' ? 'Sales' : 'Discovery';
      const durationSec = Math.max(0, Number(req.body?.durationSec) || 0);
      const customTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const contextNotes = typeof req.body?.context === 'string' ? req.body.context.trim() : '';

      const ai = getGeminiClient();

      // Stage 1: Accurate audio transcription via gemini-3.5-transcribe
      sendEvent({
        type: 'stage',
        stage: 'transcribing',
        message: 'Transcribing audio and separating speakers...',
      });

      const base64Audio = file.buffer.toString('base64');
      const transcribePrompt = [
        'Transcribe this sales or customer-discovery call verbatim.',
        'Clearly separate every speaker turn on a new line with approximate timestamps in [MM:SS] format and consistent speaker labels (e.g., [00:04] Speaker 1: ... or use speaker names if spoken in the audio).',
        durationSec > 0 ? `The audio recording duration is approximately ${Math.round(durationSec)} seconds.` : '',
        'Preserve exact phrasing, questions, hesitations, and objections accurately. Do not summarize.',
      ]
        .filter(Boolean)
        .join(' ');

      const transcribeResp = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: base64Audio,
                },
              },
              { text: transcribePrompt },
            ],
          },
        }),
      );

      const rawTranscript = (transcribeResp.text || '').trim();
      if (!rawTranscript || rawTranscript.length < 10) {
        sendEvent({
          type: 'error',
          message: 'No clear speech was detected in this recording. Try an audio clip with audible dialogue.',
        });
        res.end();
        return;
      }

      // Stage 2: Deep speaker diarization, engagement timeline & 3-wins / 3-opportunities coaching card via gemini-4-hydrogen
      sendEvent({
        type: 'stage',
        stage: 'analyzing',
        message: 'Scoring engagement timeline and building 3-wins / 3-opportunities coaching card...',
      });

      const analysisPrompt = `Analyze this ${callType} call transcript and produce a structured JSON analysis.

Call Metadata:
- Call Type: ${callType}
- Audio Duration: ${durationSec > 0 ? `${Math.round(durationSec)} seconds` : 'Infer accurately from timestamps and speech length'}
- File Name: ${file.originalname}
${customTitle ? `- Suggested Title: ${customTitle}` : ''}
${contextNotes ? `- Additional Context: ${contextNotes}` : ''}

Instructions:
1. Identify the speakers and assign each role strictly as "Rep" (the seller, founder, or interviewer leading the call) or "Prospect" (the buyer, customer, or interviewee). Use real names if spoken; otherwise use clear labels like "Account Rep" and "Prospect".
2. Break the transcript into accurate chronological utterances with startSec and endSec within [0, totalDurationSec]. Keep every word faithful to the verbatim transcript.
3. Mark notable utterances with a short momentTag (e.g. "Pain point", "Discovery question", "Objection", "Value proof", "Buying signal", "Next step", "Budget & timeline"). Leave momentTag as empty string "" for routine utterances.
4. Build an engagement timeline with 10 to 20 points evenly spanning from 0s to totalDurationSec reflecting genuine prospect engagement (questions asked by prospect, specificity of pain shared, enthusiasm vs. skepticism/defensiveness). Mark 3 to 5 pivotal turning points with a concise keyMoment label.
5. Produce a sharp, evidence-backed coaching card with EXACTLY 3 wins and EXACTLY 3 opportunities. Every win and opportunity MUST cite an accurate timestampSec and a real verbatim quote from the transcript. Every opportunity MUST include a concrete, ready-to-say suggestedReframe.

Verbatim Transcript:
${rawTranscript}`;

      const analysisResp = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: analysisPrompt,
          config: {
            systemInstruction:
              'You are a senior revenue coach and customer-discovery researcher. Produce honest, specific, evidence-grounded call analyses without fluff or generic praise. Every timestamp and quote must come directly from the provided transcript.',
            responseMimeType: 'application/json',
            responseSchema: analysisResponseSchema,
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.MEDIUM,
            },
          },
        }),
      );

      const jsonText = (analysisResp.text || '').trim();
      if (!jsonText) {
        throw new Error('Model returned an empty analysis payload.');
      }

      const parsed = JSON.parse(jsonText) as Record<string, unknown>;
      const analysis = sanitizeAnalysis(parsed, {
        callType,
        durationSec,
        fileName: file.originalname,
        customTitle,
        rawTranscript,
      });

      sendEvent({
        type: 'complete',
        stage: 'complete',
        analysis,
      });
      res.end();
    } catch (err) {
      sendEvent({
        type: 'error',
        stage: 'error',
        message: formatGeminiError(err),
      });
      res.end();
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cadence server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
