import type { Meeting } from '../../domain/meeting/entities/Meeting';
import type { MeetingRepository } from '../../domain/meeting/ports/MeetingRepository';
import type { MindMap } from '../../domain/mindmap/entities/MindMap';
import type { MindMapPort } from '../../domain/mindmap/ports/MindMapPort';
import type { SummarizationPort } from '../../domain/summary/ports/SummarizationPort';
import type { SummaryKind } from '../../domain/summary/value-objects/SummaryKind';
import { applySentimentScore } from '../../domain/temperature/services/applySentimentScore';
import type { SentimentScoreParser } from '../../domain/temperature/services/SentimentScoreParser';
import type { AppError } from '../../shared/errors/AppError';
import { GenerateSummariesUseCase, type SummaryAttempt } from './GenerateSummariesUseCase';

export interface FinalizeMeetingInput {
  readonly meeting: Meeting;
  readonly kinds: readonly SummaryKind[];
  readonly onSummary?: (attempt: SummaryAttempt) => void;
}

export interface FinalizeMeetingOutput {
  readonly summaryAttempts: readonly SummaryAttempt[];
  readonly summarySuccessCount: number;
  readonly summaryFailureCount: number;
  readonly mindMap?: MindMap;
  readonly mindMapError?: AppError;
  /** Whether the meeting with its summaries reached the repository; a later mind-map save may still fail. */
  readonly summariesSaved: boolean;
  readonly saveError?: AppError;
}

export class FinalizeMeetingUseCase {
  private readonly summaries: GenerateSummariesUseCase;

  constructor(
    summarization: SummarizationPort,
    private readonly mindMap: MindMapPort,
    private readonly repository: MeetingRepository,
    private readonly sentimentParser: SentimentScoreParser,
  ) {
    this.summaries = new GenerateSummariesUseCase(summarization);
  }

  async execute(input: FinalizeMeetingInput): Promise<FinalizeMeetingOutput> {
    const { attempts, successCount, failureCount } = await this.summaries.execute(input);
    const summaries = {
      summaryAttempts: attempts,
      summarySuccessCount: successCount,
      summaryFailureCount: failureCount,
    };

    applySentimentScore(input.meeting, this.sentimentParser);

    const savedAfterSummaries = await this.repository.save(input.meeting);
    if (!savedAfterSummaries.ok) {
      return { ...summaries, summariesSaved: false, saveError: savedAfterSummaries.error };
    }

    const mindMapResult = await this.mindMap.generate({
      transcript: input.meeting.fullText(),
      template: input.meeting.template,
      language: input.meeting.language,
    });
    if (!mindMapResult.ok) {
      return { ...summaries, summariesSaved: true, mindMapError: mindMapResult.error };
    }
    input.meeting.setMindMap(mindMapResult.value);

    const savedAfterMindMap = await this.repository.save(input.meeting);
    if (!savedAfterMindMap.ok) {
      return {
        ...summaries,
        summariesSaved: true,
        mindMap: mindMapResult.value,
        saveError: savedAfterMindMap.error,
      };
    }

    return { ...summaries, summariesSaved: true, mindMap: mindMapResult.value };
  }
}
