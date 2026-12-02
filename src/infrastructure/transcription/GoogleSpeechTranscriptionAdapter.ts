import type {
  TranscriptionPort,
  TranscriptionRequest,
} from '../../domain/transcription/ports/TranscriptionPort';
import type { TranscriptSegment } from '../../domain/transcription/entities/TranscriptSegment';
import type { AppError } from '../../shared/errors/AppError';
import { ok, type Result } from '../../shared/result/Result';
import type { GoogleSpeechClient } from './GoogleSpeechClient';
import { toSpeechSegment } from './speechSegment';

export class GoogleSpeechTranscriptionAdapter implements TranscriptionPort {
  constructor(private readonly client: GoogleSpeechClient) {}

  async transcribe(request: TranscriptionRequest): Promise<Result<TranscriptSegment, AppError>> {
    const result = await this.client.recognize(request.chunk.blob, request.language);
    if (!result.ok) return result;
    return ok(toSpeechSegment(request.chunk, 'google', result.value));
  }
}
