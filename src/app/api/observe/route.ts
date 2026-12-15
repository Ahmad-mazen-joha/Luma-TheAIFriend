import { handleObserve } from '../../../lib/observe';

/**
 * Next.js App Router route handler for POST /api/observe.
 * Next only allows HTTP-method exports from this file, so the logic lives in
 * `src/lib/observe.ts`.
 */
export async function POST(request: Request): Promise<Response> {
  return handleObserve(request);
}
