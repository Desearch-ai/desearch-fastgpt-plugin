# Desearch Web Search for FastGPT

A standalone FastGPT SDK tool that calls the shared Desearch MCP server and returns up to ten web results with `title`, HTTPS `url`, and `snippet`. Metadata and credential labels support English and Simplified Chinese.

## Build and install

Use Node.js 22.23.1 or later and pnpm.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run check
pnpm run pack
test -f desearchFastgptIntegration.pkg
```

The installable artifact is `desearchFastgptIntegration.pkg` in the plugin root, regardless of the checkout directory name. The compiled build remains in `dist/` after packing. Import the package through your FastGPT plugin service's package upload and activation flow. Configure **Desearch API key** in the tool's secret settings using your Desearch console key. Do not put credentials in queries or workflow inputs. The package contains no key.

The adapter uses the same published SDK (`1.2.0-beta.2`) and CLI (`0.2.2-alpha.6`) versions as the pinned FastGPT plugin source. These prereleases are required for its schema helper API. Installation requires a compatible FastGPT plugin service; a CLI mock is insufficient to validate its runtime.

## Inputs and results

| Field | Meaning |
| --- | --- |
| `query` | Required trimmed text, 1 to 2,000 characters. |
| `apiKey` | Required secret credential, never an ordinary tool input. |
| `results` | At most ten sources. An empty array means no matches. |

The plugin sends only `query` to `search-api` and returns the first set of results. It joins each source's highlights into a snippet. Paging is unavailable. Remove `start` from existing workflows, even when it is zero. The plugin rejects requests with `start` before contacting Desearch.

The tool is read-only. It contacts only `https://mcp.desearch.ai/mcp` and authenticates with `x-api-key`. It creates an MCP session for each invocation and closes it afterward. It rejects redirects, malformed responses, and sources without a title and credential-free HTTPS URL. The request deadline is 45 seconds; upstream and transport errors are replaced with a fixed message to avoid exposing credentials or provider response bodies. Queries and credentials are sent to the shared Desearch MCP service; search results remain untrusted external content.

MCP `title` and `readOnlyHint` annotations are recorded in `mcp.ts`; FastGPT's tool manifest has localized names but no corresponding MCP annotation field. The upstream MCP server owns its native tool annotations and search behavior.

## Provenance and verification

- [FastGPT plugin development](https://doc.fastgpt.io/plugin/system-tool-development) and [debugging/publishing](https://doc.fastgpt.io/plugin/debugging-and-publishing).
- Host compatibility target: [labring/fastgpt-plugin at b067f36](https://github.com/labring/fastgpt-plugin/tree/b067f3647afd860279e08187d0bf727ff7e3389b).
- Shared MCP reference: [Desearch-ai/mcp-desearch at 42bb4ef](https://github.com/Desearch-ai/mcp-desearch/tree/42bb4ef2312c28976fb295521b6fda20132ef1fc). The plugin icon places its logo on a dark badge.
- [Host smoke test instructions](qa/README.md) cover package installation, two authenticated searches, and credential/input rejection in the official service's local-pool runtime. Unit tests cover normalization, bounds, transport configuration, cleanup and error sanitization. Studio UI/workflow configuration and marketplace publication are outside this package's verification.
