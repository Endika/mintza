import type { ErrorReason } from '../../shared/errors/AppError';
import type { HttpFailure } from './HttpClient';

const RESTRICTION_REASONS = [
  'API_KEY_HTTP_REFERRER_BLOCKED',
  'API_KEY_IP_ADDRESS_BLOCKED',
  'API_KEY_ANDROID_APP_BLOCKED',
  'API_KEY_IOS_APP_BLOCKED',
];

/** Google explains a rejected key in the body; other providers only by status. */
export const httpFailureReason = ({ status, body }: HttpFailure): ErrorReason => {
  const markers = googleErrorMarkers(body);
  if (markers.has('API_KEY_SERVICE_BLOCKED')) return 'api_blocked';
  if (RESTRICTION_REASONS.some((r) => markers.has(r))) return 'key_restricted';
  if (markers.has('BILLING_DISABLED')) return 'billing_disabled';
  if (markers.has('SERVICE_DISABLED') || markers.has('accessNotConfigured')) return 'api_disabled';
  if (markers.has('API_KEY_INVALID') || markers.has('UNAUTHENTICATED') || status === 401) {
    return 'invalid_key';
  }
  return 'unknown';
};

interface GoogleErrorBody {
  readonly error?: {
    readonly status?: unknown;
    readonly details?: unknown;
    readonly errors?: unknown;
  };
}

/** The reasons and status Google puts in an error body, e.g. API_KEY_SERVICE_BLOCKED. */
const googleErrorMarkers = (body: string): ReadonlySet<unknown> => markersOf(parseBody(body));

const parseBody = (body: string): GoogleErrorBody | null => {
  try {
    return JSON.parse(body) as GoogleErrorBody | null;
    // Stryker disable BlockStatement: an empty catch returns undefined, which reads like null
  } catch {
    return null;
  }
  // Stryker restore BlockStatement
};

const markersOf = (parsed: GoogleErrorBody | null): ReadonlySet<unknown> => {
  const error = parsed?.error;
  return new Set([error?.status, ...reasonsOf(error?.details), ...reasonsOf(error?.errors)]);
};

const reasonsOf = (list: unknown): unknown[] =>
  Array.isArray(list)
    ? list.map((item: unknown) => (item as { readonly reason?: unknown } | null)?.reason)
    : // Stryker disable next-line ArrayDeclaration: a stray entry would match no marker, like no entry at all
      [];
