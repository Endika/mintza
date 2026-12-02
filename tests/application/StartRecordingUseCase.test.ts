import { describe, expect, it } from 'vitest';
import { StartRecordingUseCase } from '../../src/application/use-cases/StartRecordingUseCase';
import type { AudioCapturePort } from '../../src/domain/audio/ports/AudioCapturePort';
import { Language } from '../../src/domain/language/value-objects/Language';
import { Template } from '../../src/domain/meeting/value-objects/Template';

const audioStarting = (start: () => Promise<void>): AudioCapturePort =>
  ({ start }) as AudioCapturePort;

describe('StartRecordingUseCase', () => {
  const template = Template.interview();
  const language = Language.of('eu');

  it('opens a meeting with the chosen template and language once the audio is running', async () => {
    const result = await new StartRecordingUseCase(audioStarting(() => Promise.resolve())).execute({
      template,
      language,
    });
    expect(result.ok && result.value.meeting.template).toBe(template);
    expect(result.ok && result.value.meeting.language).toBe(language);
  });

  it('reports a denied microphone with its cause', async () => {
    const denied = new Error('NotAllowedError');
    const result = await new StartRecordingUseCase(
      audioStarting(() => Promise.reject(denied)),
    ).execute({
      template,
      language,
    });
    expect(result.ok ? 'ok' : result.error.code).toBe('MIC_PERMISSION_DENIED');
    expect(result.ok ? 'ok' : result.error.cause).toBe(denied);
  });
});
