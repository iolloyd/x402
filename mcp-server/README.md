# ClearWallet MCP Server

Model Context Protocol (MCP) server for OFAC sanctions screening. Enables AI agents to screen cryptocurrency addresses for sanctions compliance.

## Installation

```bash
npm install @clearwallet/mcp-server
```

Or run directly with npx:

```bash
npx @clearwallet/mcp-server
```

## Configuration

### Claude Desktop

Add to your Claude Desktop config (`~/Library/Application Support/Claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "clearwallet": {
      "command": "npx",
      "args": ["@clearwallet/mcp-server"],
      "env": {
        "CLEARWALLET_API_KEY": "your-api-key-here"
      }
    }
  }
}
```

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `CLEARWALLET_API_KEY` | API key for authenticated requests | None (uses free tier) |
| `CLEARWALLET_BASE_URL` | API base URL | `https://clearwallet.vercel.app` |

## Available Tools

### `screen_address`

Screen a single cryptocurrency address against OFAC sanctions.

```json
{
  "chain": "ethereum",
  "address": "0x1234567890123456789012345678901234567890"
}
```

### `batch_screen`

Screen multiple addresses in a single request (up to 1000).

```json
{
  "addresses": [
    { "chain": "ethereum", "address": "0x..." },
    { "chain": "base", "address": "0x..." }
  ]
}
```

### `validate_transaction`

Validate a transaction by screening both sender and recipient.

```json
{
  "chain": "ethereum",
  "from": "0x...",
  "to": "0x..."
}
```

### `check_health`

Check service health and data freshness.

## Example Usage with Claude

Once configured, you can ask Claude:

> "Before I send ETH to 0x1234..., can you check if that address is sanctioned?"

Claude will automatically use the `screen_address` tool to check the address.

## Pricing

- **Per check**: $0.005 (100x cheaper than competitors)
- **Free tier**: 100 requests/day
- **Starter**: $99/month for 10,000 requests/day
- **Pro**: $999/month for 100,000 requests/day
- **Enterprise**: $2,999/month for 1,000,000 requests/day

## License

MIT
