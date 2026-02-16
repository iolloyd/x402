# ClearWallet SDK

TypeScript SDK for OFAC sanctions screening with automatic X402 payment support.

## Installation

```bash
npm install @clearwallet/sdk
```

## Quick Start

### With API Key (Recommended for Production)

```typescript
import { ClearWallet } from '@clearwallet/sdk';

const cw = new ClearWallet({
  apiKey: process.env.CLEARWALLET_API_KEY,
});

// Screen a single address
const result = await cw.screen('ethereum', '0x1234567890123456789012345678901234567890');

if (result.sanctioned) {
  console.log('BLOCKED - Address is sanctioned');
} else {
  console.log('CLEAR - Safe to transact');
}
```

### With X402 Auto-Payment (No Account Needed)

```typescript
import { ClearWallet } from '@clearwallet/sdk';

// SDK automatically handles X402 micropayments
const cw = new ClearWallet({
  privateKey: process.env.WALLET_PRIVATE_KEY,
});

// Each call costs $0.005 in USDC, paid automatically
const result = await cw.screen('ethereum', '0x...');
```

## API Reference

### `screen(chain, address)`

Screen a single address against OFAC sanctions list.

```typescript
const result = await cw.screen('ethereum', '0x...');

// Result:
{
  address: '0x...',
  chain: 'ethereum',
  sanctioned: false,
  risk_level: 'clear',  // 'clear' | 'low' | 'medium' | 'high'
  flags: [],
  checked_at: '2025-01-15T10:30:00Z',
  sources: ['ofac_github'],
  cache_hit: false,
  correlation_id: 'abc123'
}
```

### `batchScreen(addresses)`

Screen multiple addresses in a single request (max 1000).

```typescript
const result = await cw.batchScreen([
  { chain: 'ethereum', address: '0x...' },
  { chain: 'base', address: '0x...' },
]);

// Result:
{
  total: 2,
  successful: 2,
  failed: 0,
  processing_time_ms: 45,
  results: [...]
}
```

### `validateTransaction(chain, from, to)`

Validate a transaction by screening both sender and recipient.

```typescript
const result = await cw.validateTransaction(
  'ethereum',
  '0xSender...',
  '0xRecipient...'
);

// Result:
{
  safe: true,
  recommendation: 'PROCEED',  // 'PROCEED' | 'BLOCK' | 'REVIEW'
  from: { address: '...', risk_level: 'clear', sanctioned: false },
  to: { address: '...', risk_level: 'clear', sanctioned: false },
  warnings: []
}
```

### `health()`

Check service health and data freshness.

```typescript
const health = await cw.health();

// Result:
{
  status: 'healthy',
  data_freshness: { fresh: true, age_hours: 5.5 }
}
```

## Configuration Options

```typescript
const cw = new ClearWallet({
  // Authentication (choose one)
  apiKey: 'your-api-key',           // API key auth
  privateKey: '0x...',              // X402 auto-payment

  // Optional settings
  baseUrl: 'https://clearwallet.vercel.app',
  rpcUrl: 'https://mainnet.base.org',
  timeout: 30000,                   // Request timeout (ms)
  retry: true,                      // Retry failed requests
  maxRetries: 3,                    // Max retry attempts
});
```

## Error Handling

```typescript
import { ClearWallet, ClearWalletError } from '@clearwallet/sdk';

try {
  const result = await cw.screen('ethereum', '0x...');
} catch (error) {
  if (error instanceof ClearWalletError) {
    console.error(`Error ${error.code}: ${error.message}`);
    console.error(`HTTP Status: ${error.status}`);
  }
}
```

## Use with AI Agents

The SDK is designed for use with AI agents:

```typescript
// LangChain example
import { ClearWallet } from '@clearwallet/sdk';
import { StructuredTool } from 'langchain/tools';

class ScreenAddressTool extends StructuredTool {
  name = 'screen_address';
  description = 'Screen a crypto address against OFAC sanctions';

  private cw = new ClearWallet({ apiKey: process.env.API_KEY });

  async _call({ chain, address }: { chain: string; address: string }) {
    const result = await this.cw.screen(chain as any, address);
    return JSON.stringify(result);
  }
}
```

## Pricing

- **Per check**: $0.005 (100x cheaper than competitors)
- **Batch screening**: Same price per address
- **Transaction validation**: $0.01 (screens 2 addresses)

## Supported Networks

- Ethereum Mainnet
- Base Mainnet

## License

MIT
