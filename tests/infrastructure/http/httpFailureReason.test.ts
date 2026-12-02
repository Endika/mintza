import { describe, expect, it } from 'vitest';
import { httpFailureReason } from '../../../src/infrastructure/http/httpFailureReason';

const google = (status: string, ...reasons: string[]): string =>
  JSON.stringify({ error: { status, details: reasons.map((reason) => ({ reason })) } });

describe('httpFailureReason', () => {
  it.each([
    ['API_KEY_SERVICE_BLOCKED', 'api_blocked'],
    ['API_KEY_HTTP_REFERRER_BLOCKED', 'key_restricted'],
    ['API_KEY_IP_ADDRESS_BLOCKED', 'key_restricted'],
    ['API_KEY_ANDROID_APP_BLOCKED', 'key_restricted'],
    ['API_KEY_IOS_APP_BLOCKED', 'key_restricted'],
    ['BILLING_DISABLED', 'billing_disabled'],
    ['SERVICE_DISABLED', 'api_disabled'],
    ['API_KEY_INVALID', 'invalid_key'],
  ])('reads the detail %s as %s', (detail, reason) => {
    expect(httpFailureReason({ status: 403, body: google('PERMISSION_DENIED', detail) })).toBe(
      reason,
    );
  });

  it('reads the error status as well as its details', () => {
    expect(httpFailureReason({ status: 403, body: google('UNAUTHENTICATED') })).toBe('invalid_key');
  });

  it('reads the reasons of the older errors list', () => {
    const body = JSON.stringify({ error: { errors: [{ reason: 'accessNotConfigured' }] } });
    expect(httpFailureReason({ status: 403, body })).toBe('api_disabled');
  });

  it('prefers the more specific reason when several are present', () => {
    const body = google('PERMISSION_DENIED', 'API_KEY_INVALID', 'API_KEY_SERVICE_BLOCKED');
    expect(httpFailureReason({ status: 400, body })).toBe('api_blocked');
  });

  it('reads a bare 401 as an invalid key', () => {
    expect(httpFailureReason({ status: 401, body: '' })).toBe('invalid_key');
  });

  it.each([
    ['text that is not JSON', 'Forbidden'],
    ['JSON null', 'null'],
    ['a body without an error', '{}'],
    ['an error without details', '{"error":{}}'],
    ['details that are not a list', '{"error":{"details":"API_KEY_INVALID","errors":7}}'],
    ['details with null or non-text reasons', '{"error":{"details":[null,{"reason":5},{}]}}'],
    ['an unrelated reason', google('INTERNAL', 'SOMETHING_ELSE')],
  ])('gives up on %s', (_label, body) => {
    expect(httpFailureReason({ status: 403, body })).toBe('unknown');
    expect(httpFailureReason({ status: 500, body })).toBe('unknown');
  });
});
