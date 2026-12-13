import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  FileAudio,
  Loader2,
  Mic,
  Square,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type { AnalyzeProgressEvent, AnalyzeStage, CallAnalysis, CallType } from '../types/call';
import { detectAudioDuration, formatTime } from '../utils/format';

interface UploadModalProps {
  open: boolean;
  onClose: () => void;
  onAnalysisComplete: (analysis: CallAnalysis, audioUrl: string) => void;
}

type IntakeTab = 'upload' | 'record';

export const UploadModal: React.FC<UploadModalProps> = ({
  open,
  onClose,
  onAnalysisComplete,
}) => {
  const [tab, setTab] = useState<IntakeTab>('upload');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState<number>(0);
  const [callType, setCallType] = useState<CallType>('Discovery');
  const [title, setTitle] = useState('');
  const [context, setContext] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  // Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Demo audio synthesis state
  const [isGeneratingDemo, setIsGeneratingDemo] = useState(false);

  // Analysis pipeline state
  const [stage, setStage] = useState<AnalyzeStage | null>(null);
  const [stageMessage, setStageMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      stopRecordingCleanup();
    }
  }, [open]);

  const stopRecordingCleanup = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setIsRecording(false);
  };

  const attachAudioFile = async (file: File) => {
    setErrorMessage(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    const url = URL.createObjectURL(file);
    setSelectedFile(file);
    setPreviewUrl(url);
    const dur = await detectAudioDuration(file);
    setDurationSec(dur);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void attachAudioFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void attachAudioFile(file);
    }
  };

  const startRecording = async () => {
    setErrorMessage(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const file = new File([blob], `recorded-call-${Date.now()}.webm`, {
          type: blob.type || 'audio/webm',
        });
        void attachAudioFile(file);
        stopRecordingCleanup();
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setErrorMessage('Microphone access was denied or unavailable. You can still upload an audio file or generate a sample call.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      stopRecordingCleanup();
    }
  };

  const handleGenerateDemoAudio = async () => {
    setErrorMessage(null);
    setIsGeneratingDemo(true);
    try {
      const resp = await fetch('/api/generate-demo-audio', { method: 'POST' });
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || 'Could not synthesize sample call audio.');
      }
      const wavBlob = await resp.blob();
      const demoFile = new File([wavBlob], 'deployment-automation-discovery.wav', {
        type: 'audio/wav',
      });
      await attachAudioFile(demoFile);
      if (!title.trim()) {
        setTitle('Discovery — Deployment Automation Rollback');
      }
      setCallType('Discovery');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to generate demo audio.');
    } finally {
      setIsGeneratingDemo(false);
    }
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setErrorMessage('Select or record an audio file before running analysis.');
      return;
    }

    setErrorMessage(null);
    setStage('uploading');
    setStageMessage('Uploading audio recording...');

    try {
      const formData = new FormData();
      formData.append('audio', selectedFile);
      formData.append('callType', callType);
      formData.append('durationSec', String(durationSec || recordSeconds || 0));
      if (title.trim()) formData.append('title', title.trim());
      if (context.trim()) formData.append('context', context.trim());

      const response = await fetch('/api/analyze-call', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok || !response.body) {
        throw new Error('Server failed to start call analysis.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let completedAnalysis: CallAnalysis | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          const event = JSON.parse(line) as AnalyzeProgressEvent;
          if (event.type === 'stage' && event.stage) {
            setStage(event.stage);
            setStageMessage(event.message || 'Processing...');
          } else if (event.type === 'error') {
            throw new Error(event.message || 'Call analysis failed.');
          } else if (event.type === 'complete' && event.analysis) {
            completedAnalysis = event.analysis;
          }
        }
      }

      if (!completedAnalysis) {
        throw new Error('Analysis stream ended without returning results.');
      }

      // Create a fresh object URL that persists for playback in the main workspace
      const persistentAudioUrl = URL.createObjectURL(selectedFile);
      onAnalysisComplete(completedAnalysis, persistentAudioUrl);

      // Reset modal state
      setSelectedFile(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      setDurationSec(0);
      setTitle('');
      setContext('');
      setStage(null);
      setStageMessage('');
      onClose();
    } catch (err) {
      setStage(null);
      setStageMessage('');
      setErrorMessage(err instanceof Error ? err.message : 'Unexpected analysis error.');
    }
  };

  if (!open) return null;

  const isBusy = stage !== null || isGeneratingDemo;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 id="upload-modal-title" className="text-base font-semibold text-slate-900">
              Analyze Call Recording
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload an audio file or record directly to generate transcript, timeline, and coaching.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Close modal"
            className="p-2 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleAnalyze} className="p-6 space-y-5">
          {/* Intake Mode Switch */}
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setTab('upload')}
                disabled={isBusy || isRecording}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  tab === 'upload'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Upload Audio</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('record')}
                disabled={isBusy}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  tab === 'record'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Record Mic</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleGenerateDemoAudio}
              disabled={isBusy || isRecording}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {isGeneratingDemo ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Synthesizing demo call...</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Generate demo audio</span>
                </>
              )}
            </button>
          </div>

          {/* Upload Dropzone or Recorder */}
          {tab === 'upload' ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => !isBusy && fileInputRef.current?.click()}
              className={`border border-dashed rounded-xl p-6 text-center transition-colors cursor-pointer ${
                isDragging
                  ? 'border-blue-600 bg-blue-50/60'
                  : 'border-slate-300 bg-slate-50/70 hover:border-slate-400 hover:bg-slate-50'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.webm,.ogg,.flac,.aac"
                onChange={handleFileChange}
                className="hidden"
                disabled={isBusy}
              />
              <FileAudio className="w-7 h-7 text-slate-400 mx-auto mb-2.5" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-800">
                Drop an audio recording here, or click to browse
              </p>
              <p className="text-xs text-slate-500 mt-1">
                MP3, WAV, M4A, WebM, OGG, or FLAC up to 25 MB
              </p>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-xl p-6 bg-slate-50/70 text-center space-y-3">
              <div className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {formatTime(recordSeconds)}
              </div>
              <p className="text-xs text-slate-500">
                {isRecording
                  ? 'Recording from microphone — speak naturally, then stop when ready.'
                  : 'Record a quick live sales or discovery excerpt directly in your browser.'}
              </p>
              <div>
                {isRecording ? (
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    <span>Stop Recording</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startRecording}
                    disabled={isBusy}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Start Recording</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Selected Audio Preview */}
          {selectedFile && previewUrl && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900 truncate">{selectedFile.name}</p>
                  <p className="text-slate-500 font-mono text-[11px] tabular-nums">
                    {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB
                    {durationSec > 0 ? ` · ${formatTime(durationSec)}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFile(null);
                    URL.revokeObjectURL(previewUrl);
                    setPreviewUrl(null);
                    setDurationSec(0);
                  }}
                  disabled={isBusy}
                  className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
                >
                  Remove
                </button>
              </div>
              <audio src={previewUrl} controls className="w-full h-9" />
            </div>
          )}

          {/* Call Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">Call Type</span>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                {(['Discovery', 'Sales'] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    disabled={isBusy}
                    onClick={() => setCallType(type)}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      callType === type
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {type}
                  </button>
                ))}
              </div>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">
                Call Title <span className="text-slate-400 font-normal">(optional)</span>
              </span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={isBusy}
                placeholder="e.g., Q1 Discovery — Acme Corp"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">
              Deal or Interview Context <span className="text-slate-400 font-normal">(optional)</span>
            </span>
            <input
              type="text"
              value={context}
              onChange={(e) => setContext(e.target.value)}
              disabled={isBusy}
              placeholder="e.g., First call with VP of Engineering evaluating compliance workflows"
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            />
          </label>

          {/* Progress Status */}
          {stage && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-3 p-3.5 bg-blue-50/70 border border-blue-200 rounded-lg text-xs text-blue-950"
            >
              <Loader2 className="w-4 h-4 text-blue-700 animate-spin shrink-0" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-semibold capitalize">
                  {stage === 'uploading' && 'Uploading recording'}
                  {stage === 'transcribing' && 'Step 1 of 2 — Transcribing audio'}
                  {stage === 'analyzing' && 'Step 2 of 2 — Generating timeline & coaching card'}
                </p>
                <p className="text-blue-800">{stageMessage}</p>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900"
            >
              <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 transition-colors cursor-pointer disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!selectedFile || isBusy || isRecording}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {stage ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Analyzing...</span>
                </>
              ) : (
                <span>Analyze Recording</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
