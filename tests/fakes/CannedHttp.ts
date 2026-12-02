import {
  HttpClient,
  type HttpRequest,
  type HttpResponse,
} from '../../src/infrastructure/http/HttpClient';
import type { AppError } from '../../src/shared/errors/AppError';
import { err, ok, type Result } from '../../src/shared/result/Result';

/** Answers every request with a canned JSON body and records what was sent. */
export class CannedHttp extends HttpClient {
  readonly sent: HttpRequest[] = [];

  constructor(
    private readonly json: () => Promise<unknown>,
    private readonly failure?: AppError,
  ) {
    super();
  }

  static of(body: unknown = {}): CannedHttp {
    return new CannedHttp(() => Promise.resolve(body));
  }

  static failing(error: AppError): CannedHttp {
    return new CannedHttp(() => Promise.resolve({}), error);
  }

  static unreadable(): CannedHttp {
    return new CannedHttp(() => Promise.reject(new SyntaxError('not json')));
  }

  override send(request: HttpRequest): Promise<Result<HttpResponse, AppError>> {
    this.sent.push(request);
    if (this.failure) return Promise.resolve(err(this.failure));
    return Promise.resolve(
      ok({
        status: 200,
        headers: new Headers(),
        text: () => this.json().then((body) => JSON.stringify(body)),
        json: <T>() => this.json() as Promise<T>,
        blob: () => Promise.resolve(new Blob()),
      }),
    );
  }

  get first(): HttpRequest {
    const request = this.sent[0];
    if (!request) throw new Error('nothing was sent');
    return request;
  }

  get firstBody(): Record<string, unknown> {
    return JSON.parse(this.first.body as string) as Record<string, unknown>;
  }
}
