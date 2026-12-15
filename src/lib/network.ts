import { EnvHttpProxyAgent, setGlobalDispatcher } from 'undici';

let configured = false;

/**
 * Node's built-in fetch only honors HTTP_PROXY/HTTPS_PROXY/NO_PROXY when the
 * process is started with `--use-env-proxy`. This enables it programmatically,
 * which works in dev, production, and every OS.
 */
export function ensureProxySupport(): void {
  if (configured) return;
  configured = true;

  if (process.env.DEEPSEEK_DISABLE_PROXY === '1') {
    console.info('[network] proxy support disabled via DEEPSEEK_DISABLE_PROXY');
    return;
  }

  const hasProxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    process.env.ALL_PROXY ||
    process.env.all_proxy;

  if (!hasProxy) {
    return;
  }

  try {
    setGlobalDispatcher(new EnvHttpProxyAgent());
    console.info('[network] HTTP(S)_PROXY support enabled');
  } catch (error) {
    console.warn('[network] could not enable proxy support', error);
  }
}

/** Extracts the useful code/message from an undici/Node fetch failure. */
export function describeFetchError(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as { cause?: { code?: string; message?: string } }).cause;
    if (cause) {
      const code = cause.code ?? '';
      const message = cause.message ?? '';
      const detail = [code, message].filter(Boolean).join(': ');
      if (detail) return detail;
    }
    return error.message;
  }
  return String(error);
}
