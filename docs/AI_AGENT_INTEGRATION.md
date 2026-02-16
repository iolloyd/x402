# AI Agent Integration Guide

This guide explains how to integrate ClearWallet's OFAC sanctions screening API with AI agents, LLMs, and autonomous systems.

## Why AI Agents Need Sanctions Screening

AI agents operating in crypto/DeFi need to ensure compliance before:
- Sending cryptocurrency transactions
- Interacting with smart contracts
- Accepting payments from unknown addresses
- Onboarding new wallet addresses

ClearWallet provides **real-time OFAC sanctions screening** that agents can call before any blockchain operation.

---

## Integration Options

### 1. MCP Server (Recommended for Claude)

The Model Context Protocol (MCP) server provides native integration with Claude and MCP-compatible AI systems.

**Installation:**

```bash
npm install @clearwallet/mcp-server
```

**Claude Desktop Configuration:**

Add to `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "clearwallet": {
      "command": "npx",
      "args": ["@clearwallet/mcp-server"],
      "env": {
        "CLEARWALLET_API_KEY": "your-api-key"
      }
    }
  }
}
```

**Available Tools:**

| Tool | Description |
|------|-------------|
| `screen_address` | Screen single address |
| `batch_screen` | Screen up to 1000 addresses |
| `validate_transaction` | Validate sender + recipient |
| `check_health` | Check service status |

---

### 2. OpenAI Function Calling

Get tool definitions at `/api/agent/tools?format=openai`:

```python
import openai
import requests

# Get tool definitions
tools = requests.get(
    'https://clearwallet.vercel.app/api/agent/tools?format=openai'
).json()['tools']

# Use with OpenAI
response = openai.chat.completions.create(
    model="gpt-4",
    messages=[{"role": "user", "content": "Check if 0x123... is sanctioned"}],
    tools=tools,
    tool_choice="auto"
)
```

**Tool Definitions:**

```json
{
  "type": "function",
  "function": {
    "name": "clearwallet_screen_address",
    "description": "Screen a cryptocurrency address against OFAC sanctions...",
    "parameters": {
      "type": "object",
      "properties": {
        "chain": {"type": "string", "enum": ["ethereum", "base"]},
        "address": {"type": "string", "pattern": "^0x[a-fA-F0-9]{40}$"}
      },
      "required": ["chain", "address"]
    }
  }
}
```

---

### 3. Anthropic Tool Use

Get tool definitions at `/api/agent/tools?format=anthropic`:

```python
import anthropic

tools = requests.get(
    'https://clearwallet.vercel.app/api/agent/tools?format=anthropic'
).json()['tools']

client = anthropic.Anthropic()
response = client.messages.create(
    model="claude-sonnet-4-20250514",
    max_tokens=1024,
    tools=tools,
    messages=[{"role": "user", "content": "Screen 0x123... for sanctions"}]
)
```

---

### 4. LangChain / LlamaIndex

**LangChain:**

```python
from langchain.tools import StructuredTool
from clearwallet import ClearWallet  # Python SDK (coming soon)

cw = ClearWallet(api_key="your-key")

screen_tool = StructuredTool.from_function(
    func=lambda chain, address: cw.screen(chain, address),
    name="screen_address",
    description="Screen a cryptocurrency address against OFAC sanctions"
)

# Use with agent
agent = create_openai_tools_agent(llm, [screen_tool], prompt)
```

**TypeScript SDK:**

```typescript
import { ClearWallet } from '@clearwallet/sdk';

const cw = new ClearWallet({ apiKey: 'your-key' });

// Direct usage
const result = await cw.screen('ethereum', '0x...');

// With auto-payment (no account needed)
const cw = new ClearWallet({ privateKey: process.env.WALLET_KEY });
const result = await cw.screen('ethereum', '0x...'); // Pays $0.005 automatically
```

---

### 5. Direct API Integration

**Discovery Endpoint:**

```bash
curl https://clearwallet.vercel.app/api/agent/manifest
```

Returns comprehensive agent-friendly manifest with:
- All tools and their schemas
- When to use each tool
- Authentication methods
- Pricing information
- Example requests/responses

**Screening Endpoint:**

```bash
curl -H "X-API-Key: your-key" \
  https://clearwallet.vercel.app/api/screen/ethereum/0x1234...
```

**Transaction Validation:**

```bash
curl -X POST \
  -H "X-API-Key: your-key" \
  -H "Content-Type: application/json" \
  -d '{"chain":"ethereum","from":"0x...","to":"0x..."}' \
  https://clearwallet.vercel.app/api/transaction/validate
```

---

## X402 Micropayments (No Account Needed)

AI agents can pay per-request using the X402 protocol without creating an account:

1. Make request without payment
2. Receive 402 response with payment requirements
3. Sign ERC-3009 USDC authorization
4. Retry with `X-PAYMENT` header

**Cost:** $0.005 per screening (100x cheaper than competitors)

The TypeScript SDK handles this automatically:

```typescript
const cw = new ClearWallet({ privateKey: '0x...' });
await cw.screen('ethereum', '0x...'); // Auto-pays via X402
```

---

## When to Call ClearWallet

**Always screen before:**
- Sending crypto to a new address
- Accepting payment from unknown wallet
- Adding an address to a whitelist
- Interacting with a smart contract for first time
- Processing bulk address lists

**Best practices:**
- Cache results locally (1 hour for clear, 24 hours for sanctioned)
- Use batch endpoint for 3+ addresses
- Check `/api/health` before critical operations
- Handle 402 responses for auto-payment

---

## Response Interpretation

| Risk Level | Meaning | Recommended Action |
|------------|---------|-------------------|
| `clear` | No sanctions detected | Safe to proceed |
| `low` | Minor risk indicators | Proceed with caution |
| `medium` | Moderate risk | Review before proceeding |
| `high` | OFAC sanctioned | **DO NOT TRANSACT** |

---

## Error Handling

| Error Code | Meaning | Action |
|------------|---------|--------|
| `INVALID_ADDRESS` | Malformed address | Fix address format |
| `UNSUPPORTED_CHAIN` | Chain not supported | Use ethereum or base |
| `RATE_LIMIT_EXCEEDED` | Too many requests | Wait and retry |
| `PAYMENT_REQUIRED` | Need payment/API key | Add payment or API key |

---

## Pricing Tiers

| Tier | Requests/Day | Price |
|------|--------------|-------|
| Free | 100 | $0 |
| Starter | 10,000 | $99/month |
| Pro | 100,000 | $999/month |
| Enterprise | 1,000,000 | $2,999/month |

**Per-check pricing:** $0.005 (via X402)

---

## Support

- OpenAPI Spec: `/openapi.yaml`
- Interactive Docs: `/docs`
- Agent Manifest: `/api/agent/manifest`
- Tool Definitions: `/api/agent/tools`
- X402 Discovery: `/.well-known/x402.json`
