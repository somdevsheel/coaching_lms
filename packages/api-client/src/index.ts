import type {
  ApiErrorBody,
  AuthUser,
  LoginResponse,
  MfaChallengeResponse,
  Paginated,
} from '@cip/shared-types';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
  /** Field errors from Zod validation, keyed by path. */
  get fieldErrors(): Record<string, string> {
    const details = this.body.details;
    if (!Array.isArray(details)) return {};
    return Object.fromEntries(
      (details as { path: string; message: string }[]).map((d) => [d.path, d.message]),
    );
  }
  get code(): string | undefined {
    return (this.body.details as { code?: string } | undefined)?.code;
  }
}

export interface TokenStore {
  /** Native clients persist the refresh token (e.g. Expo SecureStore). Web leaves these undefined: the API uses an HttpOnly cookie. */
  getRefreshToken?: () => Promise<string | null>;
  setRefreshToken?: (token: string | null) => Promise<void>;
}

export interface ApiClientOptions extends TokenStore {
  baseUrl: string;
  platform: 'web' | 'ios' | 'android';
  onSessionExpired?: () => void;
}

type Query = Record<string, string | number | boolean | undefined | null>;

/**
 * Small fetch-based client shared by the web and mobile apps. Access tokens live in memory only;
 * a 401 triggers one refresh attempt (single-flight) and the request is retried.
 */
export class ApiClient {
  private accessToken: string | null = null;
  private refreshing: Promise<boolean> | null = null;

  constructor(private readonly opts: ApiClientOptions) {}

  get isNative(): boolean {
    return this.opts.platform !== 'web';
  }

  hasAccessToken(): boolean {
    return Boolean(this.accessToken);
  }

  async request<T>(
    method: string,
    path: string,
    opts: { body?: unknown; query?: Query; retry?: boolean; blob?: boolean } = {},
  ): Promise<T> {
    const url = new URL(`/api/v1${path}`, this.opts.baseUrl);
    for (const [k, v] of Object.entries(opts.query ?? {})) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    }
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.accessToken) headers.Authorization = `Bearer ${this.accessToken}`;
    if (this.isNative) headers['X-Client-Platform'] = 'mobile';

    const res = await fetch(url, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: this.isNative ? 'omit' : 'include',
    });

    if (
      res.status === 401 &&
      opts.retry !== false &&
      !path.startsWith('/auth/login') &&
      !path.startsWith('/auth/refresh')
    ) {
      if (await this.refresh()) return this.request<T>(method, path, { ...opts, retry: false });
      this.opts.onSessionExpired?.();
    }
    if (res.status === 204) return undefined as T;
    if (opts.blob && res.ok) return (await res.blob()) as T;
    const text = await res.text();
    const data = text ? JSON.parse(text) : undefined;
    if (!res.ok) {
      throw new ApiError(
        res.status,
        (data as ApiErrorBody) ?? {
          statusCode: res.status,
          error: res.statusText,
          message: res.statusText,
        },
      );
    }
    return data as T;
  }

  /**
   * Multipart upload (`form` must contain a `file` field). Uses XMLHttpRequest, available in
   * browsers and React Native, because fetch cannot report upload progress.
   */
  async upload<T>(
    path: string,
    form: FormData,
    onProgress?: (fraction: number) => void,
    retry = true,
  ): Promise<T> {
    const url = new URL(`/api/v1${path}`, this.opts.baseUrl).toString();
    const { status, text } = await new Promise<{ status: number; text: string }>(
      (resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', url);
        xhr.setRequestHeader('Accept', 'application/json');
        if (this.accessToken) xhr.setRequestHeader('Authorization', `Bearer ${this.accessToken}`);
        if (this.isNative) xhr.setRequestHeader('X-Client-Platform', 'mobile');
        xhr.withCredentials = !this.isNative;
        if (onProgress)
          xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
        xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
        xhr.onerror = () => reject(new TypeError('Upload failed: network error (fetch)'));
        xhr.send(form);
      },
    );
    if (status === 401 && retry) {
      if (await this.refresh()) return this.upload<T>(path, form, onProgress, false);
      this.opts.onSessionExpired?.();
    }
    const data = text ? JSON.parse(text) : undefined;
    if (status < 200 || status >= 300) {
      throw new ApiError(
        status,
        (data as ApiErrorBody) ?? { statusCode: status, error: 'Error', message: 'Upload failed' },
      );
    }
    return data as T;
  }

  get = <T>(path: string, query?: Query) => this.request<T>('GET', path, { query });
  /** Authenticated file download (e.g. CSV reports). */
  download = (path: string, query?: Query) =>
    this.request<Blob>('GET', path, { query, blob: true });
  post = <T>(path: string, body?: unknown) => this.request<T>('POST', path, { body: body ?? {} });
  patch = <T>(path: string, body?: unknown) => this.request<T>('PATCH', path, { body: body ?? {} });
  put = <T>(path: string, body?: unknown) => this.request<T>('PUT', path, { body: body ?? {} });
  delete = <T>(path: string, body?: unknown) => this.request<T>('DELETE', path, { body });

  // ------------------------------------------------------------------ auth

  /**
   * First sign-in step. Returns the user, or an MFA challenge to complete with `loginMfa`
   * when the account has two-factor authentication.
   */
  async login(
    identifier: string,
    password: string,
    deviceName?: string,
  ): Promise<AuthUser | MfaChallengeResponse> {
    const res = await this.request<LoginResponse | MfaChallengeResponse>('POST', '/auth/login', {
      body: { identifier, password, platform: this.opts.platform, deviceName },
    });
    if ('mfaToken' in res) return res;
    return this.acceptSession(res);
  }

  async loginMfa(
    mfaToken: string,
    factor: { code?: string; recoveryCode?: string },
    deviceName?: string,
  ): Promise<AuthUser> {
    const res = await this.request<LoginResponse>('POST', '/auth/login/mfa', {
      body: { mfaToken, ...factor, platform: this.opts.platform, deviceName },
    });
    return this.acceptSession(res);
  }

  private async acceptSession(res: LoginResponse): Promise<AuthUser> {
    this.accessToken = res.tokens.accessToken;
    if (res.tokens.refreshToken) await this.opts.setRefreshToken?.(res.tokens.refreshToken);
    return res.user;
  }

  /**
   * An access token valid for at least another 30 s (refreshing if needed), for transports that
   * cannot retry on 401 themselves, such as the notifications WebSocket. Null when signed out.
   */
  async freshAccessToken(): Promise<string | null> {
    const exp = this.accessToken ? tokenExpiry(this.accessToken) : 0;
    if (!this.accessToken || exp * 1000 < Date.now() + 30_000) {
      if (!(await this.refresh())) return null;
    }
    return this.accessToken;
  }

  /** Restores a session (page reload / app start). Returns false if there is no valid session. */
  async refresh(): Promise<boolean> {
    this.refreshing ??= (async () => {
      try {
        const stored = this.isNative ? await this.opts.getRefreshToken?.() : undefined;
        if (this.isNative && !stored) return false;
        const res = await this.request<{ accessToken: string; refreshToken?: string }>(
          'POST',
          '/auth/refresh',
          {
            body: stored ? { refreshToken: stored } : {},
            retry: false,
          },
        );
        this.accessToken = res.accessToken;
        if (res.refreshToken) await this.opts.setRefreshToken?.(res.refreshToken);
        return true;
      } catch {
        this.accessToken = null;
        return false;
      } finally {
        setTimeout(() => (this.refreshing = null), 0);
      }
    })();
    return this.refreshing;
  }

  async logout(): Promise<void> {
    try {
      if (this.accessToken) await this.request('POST', '/auth/logout', { body: {}, retry: false });
    } finally {
      this.accessToken = null;
      await this.opts.setRefreshToken?.(null);
    }
  }

  me = () => this.get<AuthUser>('/auth/me');
}

export type { AuthUser, MfaChallengeResponse, Paginated };

/** `exp` claim of a JWT (seconds), without verifying it — the server does that. 0 if unreadable. */
export function tokenExpiry(jwt: string): number {
  try {
    const part = jwt.split('.')[1] ?? '';
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const json =
      typeof atob === 'function'
        ? atob(padded)
        : (globalThis as { Buffer?: { from(s: string, e: string): { toString(): string } } })
            .Buffer!.from(padded, 'base64')
            .toString();
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === 'number' ? exp : 0;
  } catch {
    return 0;
  }
}
