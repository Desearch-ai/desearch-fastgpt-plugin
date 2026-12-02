import {
  createToolHandler, defineInputSchema, defineOutputSchema, defineSecretSchema, defineTool
} from '@fastgpt-plugin/sdk-factory';
import z from 'zod';
import { searchWeb, sourceSchema } from './mcp.js';

export const inputSchema = defineInputSchema({
  query: {
    type: z.string().trim().min(1).max(2000),
    title: { en: 'Search query', 'zh-CN': '搜索词' },
    description: { en: 'Text to search on the web.', 'zh-CN': '要在网络上搜索的文本。' },
    isToolParam: true
  },
  start: {
    type: z.number().int().min(0).max(100).multipleOf(10).default(0),
    title: { en: 'Result offset', 'zh-CN': '结果偏移量' },
    description: { en: 'Pagination offset: 0, 10, 20, up to 100.', 'zh-CN': '分页偏移量：0、10、20，最大为 100。' },
    isToolParam: true
  }
}).strict();
export const secretSchema = defineSecretSchema({
  apiKey: {
    type: z.string().trim().min(1).max(512).regex(/^[\x21-\x7e]+$/, 'API key must contain only printable non-space characters.'),
    title: { en: 'Desearch API key', 'zh-CN': 'Desearch API 密钥' },
    description: { en: 'Get your key at https://console.desearch.ai/api-keys.', 'zh-CN': '在 https://console.desearch.ai/api-keys 获取密钥。' },
    isSecret: true
  }
}).strict();
export const outputSchema = defineOutputSchema({
  results: {
    type: z.array(sourceSchema).max(10),
    title: { en: 'Search results', 'zh-CN': '搜索结果' },
    description: { en: 'Titles, HTTPS source URLs, and snippets. An empty array means no matches.', 'zh-CN': '标题、HTTPS 来源链接和摘要。空数组表示没有匹配结果。' }
  }
});
export async function executeSearch(input: unknown, secrets: unknown) {
  // FastGPT's factory emits schemas but does not parse runtime inputs for us.
  const parsedInput = inputSchema.safeParse(input);
  if (!parsedInput.success) throw new Error('Invalid search input. Check query and pagination offset.');
  const parsedSecrets = secretSchema.safeParse(secrets);
  if (!parsedSecrets.success) throw new Error('A valid Desearch API key is required in secret settings.');
  const { query, start } = parsedInput.data;
  return outputSchema.parse(await searchWeb(query, start, parsedSecrets.data.apiKey));
}
const handler = createToolHandler({
  inputSchema, outputSchema, secretSchema,
  handler: async (input, ctx) => executeSearch(input, ctx.secrets)
});
export default defineTool({
  manifest: {
    pluginId: 'desearchFastgptIntegration', version: '0.1.0',
    name: { en: 'Desearch Web Search', 'zh-CN': 'Desearch 网络搜索' },
    description: { en: 'Search the web with Desearch and return titles, HTTPS sources, and snippets.', 'zh-CN': '使用 Desearch 搜索网络，返回标题、HTTPS 来源链接和摘要。' },
    versionDescription: { en: 'Initial FastGPT adapter using the shared Desearch MCP server.', 'zh-CN': '通过共享 Desearch MCP 服务实现的首个 FastGPT 适配器。' }
  },
  handler
});
