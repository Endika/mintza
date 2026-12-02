import type { AppError } from '../../src/shared/errors/AppError';
import { err, ok, type Result } from '../../src/shared/result/Result';

export interface FakeChatReply {
  readonly content: string;
  readonly promptTokens: number;
  readonly completionTokens: number;
}

/** Stands in for any of the OpenAI, Claude or Gemini chat clients. */
export class FakeChatClient {
  readonly requests: Record<string, unknown>[] = [];

  constructor(private readonly outcome: FakeChatReply | AppError) {}

  chat(request: Record<string, unknown>): Promise<Result<FakeChatReply, AppError>> {
    this.requests.push(request);
    return Promise.resolve('content' in this.outcome ? ok(this.outcome) : err(this.outcome));
  }
}
