#!/usr/bin/env node
/**
 * ClearWallet MCP Server
 *
 * Model Context Protocol server for OFAC sanctions screening.
 * Enables AI agents to screen cryptocurrency addresses for sanctions compliance.
 *
 * Usage:
 *   npx @clearwallet/mcp-server
 *
 * Configuration (environment variables):
 *   CLEARWALLET_API_KEY - API key for authenticated requests (optional)
 *   CLEARWALLET_BASE_URL - API base URL (default: https://clearwallet.vercel.app)
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

const API_BASE_URL = process.env.CLEARWALLET_BASE_URL || 'https://clearwallet.vercel.app';
const API_KEY = process.env.CLEARWALLET_API_KEY;

// Tool input schemas
const ScreenAddressSchema = z.object({
  chain: z.enum(['ethereum', 'base']).describe('Blockchain network (ethereum or base)'),
  address: z.string().regex(/^0x[a-fA-F0-9]{40}$/).describe('Cryptocurrency address to screen (0x-prefixed, 40 hex chars)'),
});

const BatchScreenSchema = z.object({
  addresses: z.array(z.object({
    chain: z.enum(['ethereum', 'base']),
    address: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
  })).min(1).max(1000).describe('Array of addresses to screen (max 1000)'),
});

const ValidateTransactionSchema = z.object({
  chain: z.enum(['ethereum', 'base']).describe('Blockchain network'),
  from: z.string().regex(/^0x[a-fA-F0-9]{40}$/).describe('Sender address'),
  to: z.string().regex(/^0x[a-fA-F0-9]{40}$/).describe('Recipient address'),
});

// API client
async function apiRequest(endpoint: string, options: RequestInit = {}) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'ClearWallet-MCP/1.0',
  };

  if (API_KEY) {
    headers['X-API-Key'] = API_KEY;
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers: { ...headers, ...options.headers },
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Unknown error' }));
    throw new Error(`API error: ${error.error || response.statusText}`);
  }

  return response.json();
}

// Tool implementations
async function screenAddress(chain: string, address: string) {
  return apiRequest(`/api/screen/${chain}/${address}`);
}

async function batchScreen(addresses: Array<{ chain: string; address: string }>) {
  return apiRequest('/api/screen/batch', {
    method: 'POST',
    body: JSON.stringify({ addresses }),
  });
}

async function validateTransaction(chain: string, from: string, to: string) {
  // Screen both addresses in parallel
  const [fromResult, toResult] = await Promise.all([
    screenAddress(chain, from),
    screenAddress(chain, to),
  ]);

  const fromSafe = !fromResult.sanctioned;
  const toSafe = !toResult.sanctioned;
  const safe = fromSafe && toSafe;

  return {
    safe,
    recommendation: safe ? 'PROCEED' : 'BLOCK',
    from: {
      address: from,
      risk_level: fromResult.risk_level,
      sanctioned: fromResult.sanctioned,
    },
    to: {
      address: to,
      risk_level: toResult.risk_level,
      sanctioned: toResult.sanctioned,
    },
    warnings: [
      ...(fromResult.sanctioned ? [`Sender address ${from} is SANCTIONED`] : []),
      ...(toResult.sanctioned ? [`Recipient address ${to} is SANCTIONED`] : []),
    ],
    checked_at: new Date().toISOString(),
  };
}

async function checkHealth() {
  return apiRequest('/api/health');
}

// Create MCP server
const server = new Server(
  {
    name: 'clearwallet',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
      resources: {},
    },
  }
);

// List available tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'screen_address',
        description: `Screen a cryptocurrency address against OFAC sanctions list.

WHEN TO USE: Before ANY transaction with an unknown or unverified address. This is critical for compliance - sanctioned addresses must never be transacted with.

Returns: Risk level (clear/low/medium/high), sanction status, and any flags.

Cost: $0.005 per check (100x cheaper than competitors)`,
        inputSchema: {
          type: 'object',
          properties: {
            chain: {
              type: 'string',
              enum: ['ethereum', 'base'],
              description: 'Blockchain network to check',
            },
            address: {
              type: 'string',
              pattern: '^0x[a-fA-F0-9]{40}$',
              description: 'Cryptocurrency address to screen',
            },
          },
          required: ['chain', 'address'],
        },
      },
      {
        name: 'batch_screen',
        description: `Screen multiple addresses in a single request (up to 1000).

WHEN TO USE: When you need to verify multiple addresses at once, such as:
- Checking all participants in a multi-sig
- Verifying a list of airdrop recipients
- Bulk compliance checking

More efficient than individual calls for 3+ addresses.`,
        inputSchema: {
          type: 'object',
          properties: {
            addresses: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  chain: { type: 'string', enum: ['ethereum', 'base'] },
                  address: { type: 'string', pattern: '^0x[a-fA-F0-9]{40}$' },
                },
                required: ['chain', 'address'],
              },
              minItems: 1,
              maxItems: 1000,
              description: 'Array of addresses to screen',
            },
          },
          required: ['addresses'],
        },
      },
      {
        name: 'validate_transaction',
        description: `Validate a transaction by screening both sender and recipient addresses.

WHEN TO USE: Before executing or signing any blockchain transaction. This checks BOTH the sender and recipient for sanctions.

Returns: Safe/unsafe recommendation with details for each party.`,
        inputSchema: {
          type: 'object',
          properties: {
            chain: {
              type: 'string',
              enum: ['ethereum', 'base'],
              description: 'Blockchain network',
            },
            from: {
              type: 'string',
              pattern: '^0x[a-fA-F0-9]{40}$',
              description: 'Sender address',
            },
            to: {
              type: 'string',
              pattern: '^0x[a-fA-F0-9]{40}$',
              description: 'Recipient address',
            },
          },
          required: ['chain', 'from', 'to'],
        },
      },
      {
        name: 'check_health',
        description: `Check the health status of the ClearWallet service.

WHEN TO USE: To verify the service is operational before critical operations, or to check data freshness.

Returns: Service status, data freshness, and system checks.`,
        inputSchema: {
          type: 'object',
          properties: {},
          required: [],
        },
      },
    ],
  };
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case 'screen_address': {
        const { chain, address } = ScreenAddressSchema.parse(args);
        const result = await screenAddress(chain, address);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      }

      case 'batch_screen': {
        const { addresses } = BatchScreenSchema.parse(args);
        const result = await batchScreen(addresses);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      }

      case 'validate_transaction': {
        const { chain, from, to } = ValidateTransactionSchema.parse(args);
        const result = await validateTransaction(chain, from, to);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      }

      case 'check_health': {
        const result = await checkHealth();
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ error: message }),
        },
      ],
      isError: true,
    };
  }
});

// List available resources
server.setRequestHandler(ListResourcesRequestSchema, async () => {
  return {
    resources: [
      {
        uri: 'clearwallet://api/openapi',
        name: 'OpenAPI Specification',
        description: 'Full OpenAPI 3.0 specification for the ClearWallet API',
        mimeType: 'application/yaml',
      },
      {
        uri: 'clearwallet://api/pricing',
        name: 'Pricing Information',
        description: 'Current pricing tiers and rate limits',
        mimeType: 'application/json',
      },
    ],
  };
});

// Read resources
server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  const { uri } = request.params;

  switch (uri) {
    case 'clearwallet://api/openapi':
      const openapi = await fetch(`${API_BASE_URL}/openapi.yaml`).then(r => r.text());
      return {
        contents: [
          {
            uri,
            mimeType: 'application/yaml',
            text: openapi,
          },
        ],
      };

    case 'clearwallet://api/pricing':
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify({
              per_check: '$0.005',
              tiers: {
                free: { requests_per_day: 100, price: '$0/month' },
                starter: { requests_per_day: 10000, price: '$99/month' },
                pro: { requests_per_day: 100000, price: '$999/month' },
                enterprise: { requests_per_day: 1000000, price: '$2999/month' },
              },
              payment_methods: ['api_key', 'x402_micropayment'],
            }, null, 2),
          },
        ],
      };

    default:
      throw new Error(`Unknown resource: ${uri}`);
  }
});

// Start server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('ClearWallet MCP server running on stdio');
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
