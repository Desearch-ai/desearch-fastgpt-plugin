import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import z from 'zod';

export const annotations = {
  title: 'Desearch Web Search', readOnlyHint: true,
  destructiveHint: false, openWorldHint: true
} as const;

export const sourceSchema = z.object({
  title: z.string().trim().min(1),
  url: z.url().refine((value) => {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  }),
  snippet: z.string()
});

// The shared MCP server owns search behavior; this adapter only normalizes its output.
export function parseSearchResult(value: unknown) {
  const result = z.object({ isError: z.boolean().optional(), content: z.unknown().optional(), structuredContent: z.unknown().optional() }).parse(value);
  if (result.isError) throw new Error('Desearch search failed. Check your API key and try again.');
  let payload: unknown = result.structuredContent;
  if (!payload && Array.isArray(result.content)) {
    const text = result.content.find((item) => item?.type === 'text');
    try { payload = JSON.parse(text?.text ?? ''); }
    catch { throw new Error('Desearch returned an invalid search response.'); }
  }
  if (!payload || typeof payload !== 'object') {
    throw new Error('Desearch returned an unsupported search response.');
  }
  const rows = 'results' in payload ? payload.results : 'data' in payload ? payload.data : undefined;
  if (!Array.isArray(rows)) {
    throw new Error('Desearch returned an unsupported search response.');
  }
  const results = rows.flatMap((item: unknown) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    const parsed = sourceSchema.safeParse({
      title: row.title, url: row.url ?? row.link,
      snippet: Array.isArray(row.highlights)
        ? row.highlights.filter((text) => typeof text === 'string').join(' ')
        : typeof row.snippet === 'string' ? row.snippet : ''
    });
    return parsed.success ? [parsed.data] : [];
  }).slice(0, 10);
  if (rows.length && !results.length) {
    throw new Error('Desearch returned no usable HTTPS sources.');
  }
  return { results };
}

export async function searchWeb(query: string, apiKey: string) {
  const client = new Client({ name: 'desearch-fastgpt-integration', version: '0.1.0' });
  const transport = new StreamableHTTPClientTransport(new URL('https://mcp.desearch.ai/mcp'), {
    requestInit: { headers: { 'x-api-key': apiKey }, redirect: 'error', signal: AbortSignal.timeout(45_000) },
    reconnectionOptions: { maxRetries: 0, initialReconnectionDelay: 1000, maxReconnectionDelay: 1000, reconnectionDelayGrowFactor: 1 }
  });
  try {
    await client.connect(transport);
    const result = await client.callTool({ name: 'search-api', arguments: { query } }, undefined, { timeout: 45_000 });
    return parseSearchResult(result);
  } catch {
    // Upstream errors may contain auth headers or response bodies. Never expose them.
    throw new Error('Desearch search failed. Check your API key, service availability, and try again.');
  } finally {
    await client.close().catch(() => {});
  }
}
