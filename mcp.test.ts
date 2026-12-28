import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ connect: vi.fn(), callTool: vi.fn(), close: vi.fn(), transport: vi.fn() }));
vi.mock('@modelcontextprotocol/sdk/client/index.js', () => ({ Client: class { connect = mocks.connect; callTool = mocks.callTool; close = mocks.close; } }));
vi.mock('@modelcontextprotocol/sdk/client/streamableHttp.js', () => ({ StreamableHTTPClientTransport: class { constructor(...args: unknown[]) { mocks.transport(...args); } } }));
import { annotations, parseSearchResult, searchWeb } from './mcp.js';
import { executeSearch, inputSchema, outputSchema, secretSchema } from './index.js';

beforeEach(() => { vi.resetAllMocks(); mocks.close.mockResolvedValue(undefined); });
const row = { title: 'Docs', link: 'https://example.com/docs', snippet: 'Example docs' };
const reply = (data: unknown[]) => ({ content: [{ type: 'text', text: JSON.stringify({ data }) }] });
describe('MCP result normalization', () => {
  it('maps search-api URLs and highlights to FastGPT sources', () => {
    const results = [
      { title: 'Docs', url: row.link, highlights: ['First', 'Second'] },
      { title: 'Index', url: 'https://example.com' },
      { title: 'Unsafe', url: 'http://example.com' }
    ];
    const expected = { results: [
      { title: 'Docs', url: row.link, snippet: 'First Second' },
      { title: 'Index', url: 'https://example.com', snippet: '' }
    ] };
    expect(parseSearchResult({ content: [{ type: 'text', text: JSON.stringify({ results }) }] })).toEqual(expected);
    expect(parseSearchResult({ structuredContent: { results } })).toEqual(expected);
  });
  it('parses title, HTTPS source and snippet', () => expect(parseSearchResult(reply([row]))).toEqual({ results: [{ title: 'Docs', url: row.link, snippet: row.snippet }] }));
  it('parses structured content', () => expect(parseSearchResult({ structuredContent: { data: [row] } }).results).toHaveLength(1));
  it('supports empty results', () => expect(parseSearchResult(reply([]))).toEqual({ results: [] }));
  it('drops unusable sources', () => expect(parseSearchResult(reply([row, { ...row, link: 'http://example.com' }, { ...row, title: '' }, { ...row, link: 'https://user:pass@example.com' }])).results).toHaveLength(1));
  it('bounds output to ten sources', () => expect(parseSearchResult(reply(Array(15).fill(row))).results).toHaveLength(10));
  it.each([{ isError: true, content: [{ type: 'text', text: 'secret body' }] }, { content: [{ type: 'text', text: '<html>secret</html>' }] }, reply([{ ...row, link: 'javascript:alert(1)' }]), { structuredContent: { unexpected: [] } }])('rejects malformed/upstream errors without reflecting content', (result) => {
    expect(() => parseSearchResult(result)).toThrow(/Desearch/);
    try { parseSearchResult(result); } catch (error) { expect(String(error)).not.toContain('secret'); }
  });
});
describe('schemas', () => {
  it('trims the only tool input', () => expect(inputSchema.parse({ query: ' docs ' })).toEqual({ query: 'docs' }));
  it.each([{ query: '' }, { query: '   ' }, { query: 'x'.repeat(2001) }, { query: 'x', start: -10 }, { query: 'x', start: 1 }, { query: 'x', start: 110 }, { query: 'x', extra: true }])('rejects invalid input', (input) => expect(inputSchema.safeParse(input).success).toBe(false));
  it.each([undefined, {}, { apiKey: '' }, { apiKey: 'a\nb' }, { apiKey: 'x'.repeat(513) }])('requires a safe runtime key', (secrets) => expect(secretSchema.safeParse(secrets).success).toBe(false));
  it('validates normalized output', () => expect(outputSchema.safeParse(parseSearchResult(reply([row]))).success).toBe(true));
  it('keeps read-only annotations', () => expect(annotations).toMatchObject({ title: 'Desearch Web Search', readOnlyHint: true }));
});
describe('transport security and failures', () => {
  it.each([{ query: ' ' }, { query: 'x', start: -1 }, { query: 'x', start: 1 }, { query: 'x', extra: true }])('rejects invalid runtime input before network access', async (input) => {
    await expect(executeSearch(input, { apiKey: 'runtime-test-key' })).rejects.toThrow('Invalid search input');
    expect(mocks.connect).not.toHaveBeenCalled();
  });
  it.each([0, 10])('rejects a legacy start of %i before contacting MCP', async (start) => {
    await expect(executeSearch({ query: 'docs', start }, { apiKey: 'runtime-test-key' })).rejects.toThrow('Invalid search input');
    expect(mocks.connect).not.toHaveBeenCalled();
    expect(mocks.callTool).not.toHaveBeenCalled();
  });
  it('requires runtime secrets before network access', async () => {
    await expect(executeSearch({ query: 'docs' }, {})).rejects.toThrow('secret settings');
    expect(mocks.connect).not.toHaveBeenCalled();
  });
  it('normalizes runtime inputs and output', async () => {
    mocks.callTool.mockResolvedValue(reply([row]));
    const output = await executeSearch({ query: ' docs ' }, { apiKey: 'runtime-test-key' });
    expect(output.results[0]).toEqual({ title: row.title, url: row.link, snippet: row.snippet });
    expect(mocks.callTool.mock.calls[0]?.[0]).toStrictEqual({ name: 'search-api', arguments: { query: 'docs' } });
  });
  it('uses the shared MCP tool and runtime header, then closes', async () => {
    mocks.callTool.mockResolvedValue(reply([row]));
    await searchWeb('query', 'runtime-test-key');
    expect(mocks.transport.mock.calls[0]?.[0].href).toBe('https://mcp.desearch.ai/mcp');
    expect(mocks.transport.mock.calls[0]?.[1].requestInit).toMatchObject({ headers: { 'x-api-key': 'runtime-test-key' }, redirect: 'error' });
    expect(mocks.callTool).toHaveBeenCalledWith({ name: 'search-api', arguments: { query: 'query' } }, undefined, { timeout: 45000 });
    expect(mocks.close).toHaveBeenCalledOnce();
  });
  it.each(['connect', 'callTool'] as const)('sanitizes %s rejection and closes', async (method) => {
    mocks[method].mockRejectedValue(new Error('secret-key upstream response'));
    await expect(searchWeb('query', 'runtime-test-key')).rejects.toThrow('Check your API key');
    await expect(searchWeb('query', 'runtime-test-key')).rejects.not.toThrow('secret-key');
    expect(mocks.close).toHaveBeenCalledTimes(2);
  });
});
