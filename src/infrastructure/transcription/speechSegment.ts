import type { AudioChunk } from '../../domain/audio/value-objects/AudioChunk';
import { TranscriptSegment } from '../../domain/transcription/entities/TranscriptSegment';
import { TranscriptText } from '../../domain/transcription/value-objects/TranscriptText';
import type { TranscriptionProviderName } from '../../domain/transcription/value-objects/TranscriptionProvider';
import { definedProp } from '../../shared/definedProp';

export interface SpeechRecognition {
  readonly text: string;
  readonly confidence?: number;
}

export const toSpeechSegment = (
  chunk: AudioChunk,
  provider: TranscriptionProviderName,
  { text, confidence }: SpeechRecognition,
): TranscriptSegment =>
  new TranscriptSegment({
    id: crypto.randomUUID(),
    startMs: chunk.startMs,
    endMs: chunk.endMs,
    text: TranscriptText.of(text),
    provider,
    ...definedProp('confidence', confidence),
  });
