import type {
  TranscriptionPort,
  TranscriptionRequest,
} from '../../domain/transcription/ports/TranscriptionPort';
import type { TranscriptSegment } from '../../domain/transcription/entities/TranscriptSegment';
import type { AppError } from '../../shared/errors/AppError';
import { ok, type Result } from '../../shared/result/Result';
import type { OpenAITranscriptionClient } from './OpenAITranscriptionClient';
import { toSpeechSegment } from './speechSegment';

export class OpenAITranscriptionAdapter implements TranscriptionPort {
  constructor(private readonly client: OpenAITranscriptionClient) {}

  async transcribe(request: TranscriptionRequest): Promise<Result<TranscriptSegment, AppError>> {
    const result = await this.client.transcribe(request.chunk.blob, request.language);
    if (!result.ok) return result;
    return ok(toSpeechSegment(request.chunk, 'gpt-transcribe', result.value));
  }
}
