import { describe, expect, it } from 'vitest';
import { MeetingId } from '../../../src/domain/meeting/value-objects/MeetingId';

const UUID = '11111111-1111-4111-8111-111111111111';

describe('MeetingId', () => {
  it('restores a stored UUID', () => {
    expect(MeetingId.restore(UUID).value).toBe(UUID);
  });

  it.each([`x${UUID}`, `${UUID}x`, 'not-a-uuid'])('rejects %s', (value) => {
    expect(() => MeetingId.restore(value)).toThrow('Invalid MeetingId');
  });
});
