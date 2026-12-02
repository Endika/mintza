import type {
  TranscriptionPort,
  TranscriptionRequest,
} from '../../domain/transcription/ports/TranscriptionPort';
import type { TranscriptSegment } from '../../domain/transcription/entities/TranscriptSegment';
import type { AppError } from '../../shared/errors/AppError';
import { ok, type Result } from '../../shared/result/Result';
import type { AzureSpeechClient } from './AzureSpeechClient';
import { toSpeechSegment } from './speechSegment';

export class AzureSpeechTranscriptionAdapter implements TranscriptionPort {
  constructor(private readonly client: AzureSpeechClient) {}

  async transcribe(request: TranscriptionRequest): Promise<Result<TranscriptSegment, AppError>> {
    const result = await this.client.recognize(request.chunk.blob, request.language);
    if (!result.ok) return result;
    return ok(toSpeechSegment(request.chunk, 'azure', result.value));
  }
}
