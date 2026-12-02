import { MindMap } from '../../domain/mindmap/entities/MindMap';
import type { MindMapPort, MindMapRequest } from '../../domain/mindmap/ports/MindMapPort';
import { MindMapJsonParser } from '../../domain/mindmap/services/MindMapJsonParser';
import { MindMapPromptBuilder } from '../../domain/mindmap/services/MindMapPromptBuilder';
import { TokenCount } from '../../domain/tokens/value-objects/TokenCount';
import { SUMMARY_MODEL } from '../../shared/constants/models';
import type { AppError } from '../../shared/errors/AppError';
import { err, ok, type Result } from '../../shared/result/Result';
import type { OpenAIClient } from './OpenAIClient';
import { providerError } from '../providerError';

const DEFAULT_MODEL = SUMMARY_MODEL.openai;

export class LLMMindMapAdapter implements MindMapPort {
  private readonly prompts = new MindMapPromptBuilder();
  private readonly parser = new MindMapJsonParser();

  constructor(
    private readonly client: OpenAIClient,
    private readonly model: string = DEFAULT_MODEL,
  ) {}

  async generate(request: MindMapRequest): Promise<Result<MindMap, AppError>> {
    const prompt = this.prompts.build(request);
    const response = await this.client.chat({
      model: this.model,
      system: prompt.system,
      user: prompt.user,
      maxTokens: 1500,
    });
    if (!response.ok) return response;
    try {
      const { root } = this.parser.parse(response.value.content);
      return ok(
        new MindMap(root, {
          model: this.model,
          tokensIn: TokenCount.of(response.value.promptTokens),
          tokensOut: TokenCount.of(response.value.completionTokens),
        }),
      );
    } catch (cause) {
      return err(
        providerError('SUMMARIZATION_FAILED', 'bad_response', 'Invalid mind map JSON', cause),
      );
    }
  }
}
