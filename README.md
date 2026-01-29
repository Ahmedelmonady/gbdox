# Gameball Docs MCP Server

An MCP (Model Context Protocol) server that provides AI-powered access to the [Gameball developer documentation](https://developer.gameball.co/). It fetches docs directly from GitHub, indexes them locally, and exposes search, lookup, and code generation tools.

No local clone required. No API keys needed. Just add it to your AI tool and start querying.

## Quick Start

### Claude Code

```bash
claude mcp add gameball-docs -- npx -y gameball-docs-mcp
```

### Cursor

Add to `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "gameball-docs": {
      "command": "npx",
      "args": ["-y", "gameball-docs-mcp"]
    }
  }
}
```

### VS Code

Add to your settings:

```json
{
  "mcp": {
    "servers": {
      "gameball-docs": {
        "command": "npx",
        "args": ["-y", "gameball-docs-mcp"]
      }
    }
  }
}
```

### Windsurf

Add to your MCP config:

```json
{
  "mcpServers": {
    "gameball-docs": {
      "command": "npx",
      "args": ["-y", "gameball-docs-mcp"]
    }
  }
}
```

## Requirements

- Node.js >= 20

## Available Tools

| Tool | Purpose | When to Use |
|------|---------|-------------|
| `lookup-topic` | Returns tutorials, docs, and API endpoints for a topic in one call | **Start here** for any broad question |
| `get-doc` | Full content of a specific doc page | Drill into a page found via `lookup-topic` |
| `get-api-endpoint` | Full endpoint details with params, schemas, and cURL | Drill into an API endpoint |
| `generate-code-example` | Code snippet in a specific language | Need code in JS, Python, C#, Go, PHP, or Java |
| `search-docs` | Full-text search with snippets | `lookup-topic` didn't find what you need |
| `list-sections` | Browse the doc structure | Discover available topics and page paths |
| `get-tutorial` | Full tutorial content by topic | Need step-by-step guide content |

## Example Prompts

- "How do I create an order with points redemption?"
- "Show me the customer creation API endpoint"
- "Generate a C# example for the hold transaction endpoint"
- "What SDKs are available for mobile integration?"

## How It Works

1. On first run, the server fetches all documentation from the [`gameballers/gameball-docs`](https://github.com/gameballers/gameball-docs) GitHub repository
2. Content is cached locally and **invalidated automatically when the repo is updated** (see [Local Cache](#local-cache) below)
3. MDX files are parsed, JSX components stripped, and content split into **section-level chunks** (by heading) for precise full-text search
4. The OpenAPI spec is parsed for structured API endpoint data
5. Tools serve compact, token-efficient responses by default, with full detail available on drill-down

## Caching & GitHub Rate Limits

### What happens on your machine

**This server creates a directory and files on your machine** to cache documentation content and avoid re-fetching from GitHub on every startup. The server **only writes to this cache directory** — it does not modify any other files on your system.

| Detail | Value |
|--------|-------|
| **Location** | `~/.cache/gameball-docs-mcp/` |
| **What's stored** | Cached `.mdx` doc files, `docs.json`, `openapi.json`, and a `manifest.json` |
| **Size** | ~2-5 MB |
| **Created when** | First time the server starts |
| **Safe to delete** | Yes — the server will re-fetch everything on next startup |

The full path varies by OS:

| OS | Cache Path |
|----|------------|
| macOS | `/Users/<you>/.cache/gameball-docs-mcp/` |
| Linux | `/home/<you>/.cache/gameball-docs-mcp/` |
| Windows | `C:\Users\<you>\.cache\gameball-docs-mcp\` |

To remove the cache:

```bash
rm -rf ~/.cache/gameball-docs-mcp
```

### How cache invalidation works

The cache is **commit-based, not time-based**. On each startup, the server makes **1 lightweight API call** to check the latest commit SHA on the `main` branch of [`gameballers/gameball-docs`](https://github.com/gameballers/gameball-docs):

- **SHA matches cache** → cached files are used instantly (no further API calls)
- **SHA differs** → docs have changed, full re-fetch (~60-80 API calls to download all files)
- **GitHub unreachable** → stale cache is used as a fallback, with a warning logged to stderr

This means the cache stays valid indefinitely as long as the docs repo hasn't changed — and updates are picked up automatically on next startup after a push, rebase, force push, or any other change to `main`.

### GitHub API rate limits

The server uses GitHub's public API, which has rate limits per IP:

| Auth | Limit | When you'd hit it |
|------|-------|--------------------|
| No token (default) | 60 requests/hour | Unlikely — cached startups use only 1 request |
| With `GITHUB_TOKEN` | 5,000 requests/hour | Recommended for CI or frequent restarts |

A full re-fetch uses ~60-80 requests. Cached startups (no changes) use just 1. Under normal use without a token, you can restart the server ~60 times per hour before hitting the limit.

If you need a token (e.g., CI environments, shared IP), set it as an environment variable. The token only needs **read access to public repos** — no scopes required. Create one at [github.com/settings/tokens](https://github.com/settings/tokens).

```bash
export GITHUB_TOKEN=ghp_your_token_here
```

Or pass it in the MCP config:

```json
{
  "mcpServers": {
    "gameball-docs": {
      "command": "npx",
      "args": ["-y", "gameball-docs-mcp"],
      "env": {
        "GITHUB_TOKEN": "ghp_your_token_here"
      }
    }
  }
}
```

## Token Efficiency

The server is designed to minimize token usage:

- `lookup-topic` returns **compact pointers** (titles + paths), not full content
- `get-api-endpoint` search returns **one-liner summaries**; full detail only on specific lookups
- Tutorials are **truncated at 4,000 chars** with a pointer to `get-doc` for the full page
- Search snippets show **contextual matches**, not the entire document

## Development

### Build from source

```bash
git clone https://github.com/gameballers/gameball-docs-mcp
cd gameball-docs-mcp
npm install
npm run build
```

### Run locally with your MCP client

After building, point your MCP client at the local build instead of npx.

**Claude Code:**

```bash
claude mcp add gameball-docs -- node /path/to/gameball-docs-mcp/dist/index.js
```

**Cursor** (`.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "gameball-docs": {
      "command": "node",
      "args": ["/path/to/gameball-docs-mcp/dist/index.js"]
    }
  }
}
```

**VS Code:**

```json
{
  "mcp": {
    "servers": {
      "gameball-docs": {
        "command": "node",
        "args": ["/path/to/gameball-docs-mcp/dist/index.js"]
      }
    }
  }
}
```

Replace `/path/to/gameball-docs-mcp` with the actual path where you cloned the repo.

### Test without an MCP client

You can test the server directly by sending JSON-RPC over stdin:

```bash
echo '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"test","version":"1.0"}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | node dist/index.js
```

Or use the [MCP Inspector](https://github.com/modelcontextprotocol/inspector) for an interactive UI:

```bash
npx @modelcontextprotocol/inspector node dist/index.js
```

## License

MIT
