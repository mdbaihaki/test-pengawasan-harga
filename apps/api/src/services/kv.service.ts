import axios from 'axios';

/**
 * Minimal Redis client over HTTPS (Upstash REST API), used where the server has
 * no permanent disk or shared memory (Vercel).
 *
 * Enabled when KV_REST_API_URL and KV_REST_API_TOKEN (or the UPSTASH_REDIS_REST_*
 * names) are set. Without them the app keeps using the local file and memory.
 */
const url = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

export const kvEnabled = () => !!(url() && token());

export async function kvCommand<T = unknown>(...args: (string | number)[]): Promise<T> {
  try {
    const res = await axios.post(url() as string, args, {
      headers: { Authorization: `Bearer ${token()}` },
      timeout: 5000,
    });
    return res.data.result as T;
  } catch (error: any) {
    // Never pass the original error on: it carries the Authorization header.
    throw new Error(`Storage request failed: ${error.response?.status ?? error.code ?? 'unknown'}`);
  }
}
