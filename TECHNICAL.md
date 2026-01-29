# Technical Guide

Architecture, internals, and contribution guide for the Gameball Docs MCP Server.

## Architecture Overview

```
┌─────────────────────────────────────────────────┐
│                   MCP Client                     │
│         (Claude Code / Cursor / VS Code)         │
└──────────────────────┬──────────────────────────┘
                       │ stdio (JSON-RPC)
┌──────────────────────▼──────────────────────────┐
│                   index.ts                       │
│              Entry point + transport             │
└──────────────────────┬──────────────────────────┘
                       │
┌──────────────────────▼──────────────────────────┐
│                  server.ts                       │
│         McpServer + 7 tool registrations         │
└───────┬──────────────┬──────────────┬───────────┘
        │              │              │
┌───────▼───────┐ ┌────▼────┐ ┌──────▼──────┐
│   tools/*     │ │ indexer/ │ │  github/    │
│ 7 tool impls  │ │ parsers │ │  fetcher    │
└───────────────┘ └─────────┘ └─────────────┘
```

## Project Structure

```
src/
├── index.ts                     Entry point, stdio transport
├── server.ts                    McpServer setup, tool registration
├── types.ts                     Shared TypeScript interfaces
├── github/
│   └── fetcher.ts               GitHub API fetcher + disk cache
├── indexer/
│   ├── doc-indexer.ts           MDX file indexing + section-level chunking + MiniSearch setup
│   ├── mdx-parser.ts           Frontmatter extraction + JSX stripping
│   └── openapi-parser.ts       OpenAPI spec parser + $ref resolution
├── codegen/
│   └── templates.ts             Code generation templates (7 languages)
└── tools/
    ├── lookup-topic.ts          Composite lookup (tutorials + docs + endpoints)
    ├── get-doc.ts               Single doc page retrieval
    ├── get-api-endpoint.ts      OpenAPI endpoint lookup
    ├── generate-code-example.ts Code example generator
    ├── search-docs.ts           Full-text search
    ├── list-sections.ts         Navigation tree browser
    └── get-tutorial.ts          Tutorial retrieval
```

## Startup Flow

```
1. index.ts
   └── createServer()
       ├── fetchDocs()                    Fetch from GitHub or read cache
       │   ├── loadCache()               Read ~/.cache/gameball-docs-mcp/manifest.json
       │   ├── getLatestCommitSha()      GET /repos/.../commits/main (1 API call)
       │   │   └── SHA matches cache? → return cached files
       │   └── SHA changed or no cache?
       │       ├── GET /repos/.../git/trees/main?recursive=1
       │       ├── Download .mdx + .json files (batches of 15)
       │       ├── writeCache(sha, files)  Save to disk with commit SHA
       │       └── On failure → fallback to stale cache
       ├── indexDocs(files)
       │   ├── Parse docs.json → navigation tree
       │   ├── Parse each .mdx → DocPage (title, description, content)
       │   ├── Split each page into DocChunks by heading boundaries
       │   └── Build MiniSearch index over chunks (heading 3x boost)
       ├── parseOpenApi(openapi.json)
       │   ├── Resolve all $ref pointers
       │   └── Build Map<"METHOD /path", ApiEndpoint>
       └── Register 7 tools
   └── server.connect(StdioServerTransport)
```

## Core Components

### GitHub Fetcher (`github/fetcher.ts`)

Fetches the full doc repository from GitHub's public API.

**Cache strategy:**
- Location: `~/.cache/gameball-docs-mcp/` (created automatically on first run)
- Invalidation: **commit-based** — on each startup the server fetches the latest commit SHA on `main` (1 API call). If it matches the cached SHA, the cache is used as-is. If it differs, all docs are re-fetched.
- Contents: cached `.mdx` files (slashes replaced with `__`), `docs.json`, `openapi.json`, and `manifest.json` (stores commit SHA + file list)
- Size: ~2-5 MB total
- Fallback: if GitHub is unreachable, stale cache is used with a stderr warning
- Safe to delete: yes — the server re-fetches everything on next startup

**Rate limits:**
- Unauthenticated: 60 requests/hour per IP
- With `GITHUB_TOKEN` env var: 5,000 requests/hour
- In practice, a full fetch is ~60-80 requests (1 tree + 60-80 file downloads)
- Subsequent startups with unchanged repo make only 1 request (commit SHA check)

### MDX Parser (`indexer/mdx-parser.ts`)

Converts Mintlify MDX files into clean, searchable text.

**Processing pipeline:**
1. Extract YAML frontmatter (title, description)
2. Protect code blocks (replace with placeholders)
3. Strip self-closing JSX tags (`<Icon />`, `<img />`, etc.)
4. Iteratively unwrap content-bearing components (`<Tip>`, `<Warning>`, `<Note>`, `<Info>`, `<Accordion>`, `<Tab>`, `<Steps>`, `<Step>`, `<CodeGroup>`, `<Snippet>`) — keeps inner text, removes the tag wrapper
5. Remove layout-only components entirely (`<Card>`, `<CardGroup>`, `<Frame>`, `<ResponseField>`, `<ParamField>`, `<Expandable>`)
6. Clean any remaining JSX-style uppercase tags
7. Restore code blocks
8. Collapse excessive whitespace

**Why iterative stripping:** Components can be nested (e.g., `<AccordionGroup><Accordion>text</Accordion></AccordionGroup>`). A single regex pass would miss the outer wrapper. The loop runs until no more changes occur.

### OpenAPI Parser (`indexer/openapi-parser.ts`)

Parses `api-reference/openapi.json` into structured `ApiEndpoint` objects.

**Features:**
- Resolves `$ref` pointers within the document
- Recursively summarizes JSON schemas into human-readable text
- Extracts parameters (path, query, header) with types
- Expands request body schemas
- Expands response body schemas per status code

**Schema summarization example:**
```
Input:  { "type": "object", "properties": { "name": { "type": "string" }, "age": { "type": "number" } } }
Output: - name (string)
        - age (number)
```

### Search Index (`indexer/doc-indexer.ts`)

Uses [MiniSearch](https://lucaong.github.io/minisearch/) for full-text search with **section-level (chunk) indexing**.

#### How chunking works

Instead of indexing each page as a single document, the indexer splits every page into **chunks at heading boundaries** (`#`, `##`, `###`). Each chunk contains the text from one heading to the next.

```
Page: "tutorials-new/general/entities/attributes"
  ├── Chunk 0: "Attributes" (intro paragraphs before first subheading)
  ├── Chunk 1: "Default Attributes" (content under ## Default Attributes)
  ├── Chunk 2: "Custom Attributes" (content under ## Custom Attributes)
  └── Chunk 3: "Attribute Types" (content under ## Attribute Types)
```

Each chunk is stored with an ID in the format `"pageSlug#chunkIndex"` (e.g. `"tutorials-new/general/entities/attributes#2"`), along with its `pageSlug`, `pageTitle`, `heading`, `section`, and `content`.

Chunks shorter than 30 characters are discarded to avoid noise from empty sections.

#### Why chunks instead of full pages

| Aspect | Full-page indexing | Chunk-level indexing |
|--------|-------------------|---------------------|
| Search precision | A match anywhere in a long page ranks the whole page | A match in a specific section ranks that section — more relevant results |
| Token efficiency | Search snippets come from arbitrary positions in the page | Snippets come from the matched section — more focused context |
| Deduplication | N/A | Results are deduplicated by page slug — only the best-matching chunk per page is shown |

#### Configuration

- Indexed fields: `heading` (3x boost), `content`
- Stored fields: `pageSlug`, `pageTitle`, `heading`, `section`
- ID field: `id` (format: `"slug#chunkIdx"`)
- Fuzzy matching: 0.2 tolerance
- Prefix search: enabled

## Tool Design Principles

### Token Efficiency

Every tool is designed to return the **minimum useful information**:

| Mode | Behavior |
|------|----------|
| Search/browse | Compact summaries with paths for drill-down |
| Specific lookup | Full detail (params, schemas, curl) |
| Tutorials | Truncated at 4,000 chars, pointer to `get-doc` for full content |

### Tool Routing

`lookup-topic` is marked with "START HERE" in its description so the LLM calls it first. Its compact output contains paths that naturally lead the LLM to call `get-doc` or `get-api-endpoint` for specifics, creating a **two-step lookup pattern** instead of dumping everything in one call.

```
User: "How do I handle order redemption?"
  └── LLM calls: lookup-topic("order redemption")     →  ~1,400 chars
      └── LLM calls: get-doc("tutorials-new/...")      →  ~4,000 chars
          └── LLM calls: get-api-endpoint(endpoint, method) → ~2,000 chars
                                                        ─────────────
                                                 Total:  ~7,400 chars

vs. old approach:
  └── LLM calls: get-tutorial + search-docs + get-api-endpoint (3 calls)
                                                 Total: ~25,000+ chars
```

### `get-api-endpoint` Dual Mode

- **Search mode** (`search` param): returns compact one-liner list — `METHOD /path — summary`
- **Specific mode** (`endpoint` + `method`): returns full formatted detail with parameters table, request/response schemas, cURL example, and language prompt

### Code Generation (`codegen/templates.ts`)

Generates ready-to-use code from OpenAPI endpoint data.

**Supported languages:**

| Language | Pattern |
|----------|---------|
| curl | `curl -X METHOD URL -H "..." -d '{...}'` |
| JavaScript | `fetch()` with headers and body |
| Python | `requests.method()` with headers and json |
| C# | `HttpClient` with `StringContent` |
| Go | `http.NewRequest` with body |
| PHP | `curl_init()` with options |
| Java | `HttpClient` (Java 11+) |

All templates include Gameball's auth headers (`APIKey`, `SecretKey`) with placeholder values.

## Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GITHUB_TOKEN` | No | — | GitHub personal access token to avoid rate limits (60/hr unauthenticated vs 5,000/hr authenticated) |

## Building

```bash
npm install
npm run build          # tsc → dist/
npm run dev            # tsx (no build step, for development)
```

## Running Locally

See the [Development section in README.md](README.md#development) for how to configure Claude Code, Cursor, or VS Code to use a local build instead of npx.

## Testing

Send raw JSON-RPC over stdin:

```bash
echo '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"test","version":"1.0"}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | node dist/index.js
```

Or use the [MCP Inspector](https://github.com/modelcontextprotocol/inspector):

```bash
npx @modelcontextprotocol/inspector node dist/index.js
```

## Publishing

```bash
npm version patch
npm publish
```

After publish, users can use it immediately via `npx -y gameball-docs-mcp`.
