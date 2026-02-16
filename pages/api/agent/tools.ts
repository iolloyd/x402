import type { NextApiRequest, NextApiResponse } from 'next';
import { generateCorrelationId } from '../../../utils/correlation';

/**
 * Agent Tool Definitions Endpoint
 *
 * Returns tool definitions in various formats for different AI frameworks:
 * - OpenAI Function Calling format
 * - Anthropic Tool Use format
 * - LangChain format
 *
 * GET /api/agent/tools?format=openai|anthropic|langchain|all
 */

// OpenAI Function Calling format
const openAITools = [
  {
    type: 'function',
    function: {
      name: 'clearwallet_screen_address',
      description: `Screen a cryptocurrency address against OFAC sanctions list. Use this BEFORE any transaction with an unknown or unverified address to ensure compliance. Returns whether the address is sanctioned and its risk level.

Cost: $0.005 per check. Supports Ethereum and Base networks.`,
      parameters: {
        type: 'object',
        properties: {
          chain: {
            type: 'string',
            enum: ['ethereum', 'base'],
            description: 'The blockchain network (ethereum or base)',
          },
          address: {
            type: 'string',
            description: 'The cryptocurrency address to screen (must be 0x-prefixed, 40 hex characters)',
            pattern: '^0x[a-fA-F0-9]{40}$',
          },
        },
        required: ['chain', 'address'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'clearwallet_batch_screen',
      description: `Screen multiple cryptocurrency addresses in a single request. More efficient than individual calls when checking 3+ addresses. Maximum 1000 addresses per request.

Use cases: Checking multi-sig participants, verifying airdrop recipients, bulk compliance checks.`,
      parameters: {
        type: 'object',
        properties: {
          addresses: {
            type: 'array',
            description: 'Array of addresses to screen',
            items: {
              type: 'object',
              properties: {
                chain: {
                  type: 'string',
                  enum: ['ethereum', 'base'],
                },
                address: {
                  type: 'string',
                  pattern: '^0x[a-fA-F0-9]{40}$',
                },
              },
              required: ['chain', 'address'],
            },
            minItems: 1,
            maxItems: 1000,
          },
        },
        required: ['addresses'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'clearwallet_validate_transaction',
      description: `Validate a blockchain transaction by screening both the sender and recipient addresses. Returns a PROCEED or BLOCK recommendation.

Use BEFORE executing or signing any transaction to ensure both parties are compliant.`,
      parameters: {
        type: 'object',
        properties: {
          chain: {
            type: 'string',
            enum: ['ethereum', 'base'],
            description: 'The blockchain network',
          },
          from: {
            type: 'string',
            description: 'The sender address',
            pattern: '^0x[a-fA-F0-9]{40}$',
          },
          to: {
            type: 'string',
            description: 'The recipient address',
            pattern: '^0x[a-fA-F0-9]{40}$',
          },
        },
        required: ['chain', 'from', 'to'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'clearwallet_check_health',
      description: 'Check the health status and data freshness of the ClearWallet service. Use to verify the service is operational before critical compliance operations.',
      parameters: {
        type: 'object',
        properties: {},
        required: [],
      },
    },
  },
];

// Anthropic Tool Use format
const anthropicTools = [
  {
    name: 'clearwallet_screen_address',
    description: `Screen a cryptocurrency address against OFAC sanctions list.

<when_to_use>
Use this tool BEFORE any cryptocurrency transaction with an unknown or unverified address. This is critical for sanctions compliance.
</when_to_use>

<returns>
- sanctioned: boolean indicating if address is on OFAC list
- risk_level: clear | low | medium | high
- flags: array of risk indicators
</returns>

<pricing>
$0.005 per check (100x cheaper than competitors)
</pricing>`,
    input_schema: {
      type: 'object',
      properties: {
        chain: {
          type: 'string',
          enum: ['ethereum', 'base'],
          description: 'Blockchain network to check',
        },
        address: {
          type: 'string',
          description: 'Cryptocurrency address to screen (0x-prefixed, 40 hex chars)',
        },
      },
      required: ['chain', 'address'],
    },
  },
  {
    name: 'clearwallet_batch_screen',
    description: `Screen multiple cryptocurrency addresses in a single request.

<when_to_use>
- Checking all participants in a multi-sig wallet
- Verifying a list of airdrop recipients
- Bulk compliance checking for user lists
- More efficient than individual calls for 3+ addresses
</when_to_use>

<limits>
Maximum 1000 addresses per request
</limits>`,
    input_schema: {
      type: 'object',
      properties: {
        addresses: {
          type: 'array',
          description: 'Array of {chain, address} objects to screen',
          items: {
            type: 'object',
            properties: {
              chain: { type: 'string', enum: ['ethereum', 'base'] },
              address: { type: 'string' },
            },
            required: ['chain', 'address'],
          },
        },
      },
      required: ['addresses'],
    },
  },
  {
    name: 'clearwallet_validate_transaction',
    description: `Validate a blockchain transaction by screening both sender and recipient.

<when_to_use>
Before executing or signing ANY blockchain transaction. This checks BOTH parties for sanctions compliance.
</when_to_use>

<returns>
- safe: boolean (true if both addresses are clear)
- recommendation: PROCEED or BLOCK
- warnings: array of any compliance issues
</returns>`,
    input_schema: {
      type: 'object',
      properties: {
        chain: {
          type: 'string',
          enum: ['ethereum', 'base'],
          description: 'Blockchain network',
        },
        from: {
          type: 'string',
          description: 'Sender address (0x-prefixed)',
        },
        to: {
          type: 'string',
          description: 'Recipient address (0x-prefixed)',
        },
      },
      required: ['chain', 'from', 'to'],
    },
  },
  {
    name: 'clearwallet_check_health',
    description: `Check ClearWallet service health and data freshness.

<when_to_use>
To verify the service is operational before critical operations, or to check OFAC data freshness.
</when_to_use>`,
    input_schema: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
];

// LangChain format
const langchainTools = [
  {
    name: 'clearwallet_screen_address',
    description: 'Screen a cryptocurrency address against OFAC sanctions list. Use BEFORE any transaction with an unknown address.',
    schema: {
      type: 'object',
      properties: {
        chain: {
          type: 'string',
          enum: ['ethereum', 'base'],
          description: 'Blockchain network',
        },
        address: {
          type: 'string',
          description: 'Cryptocurrency address to screen',
        },
      },
      required: ['chain', 'address'],
    },
    returnDirect: false,
    verbose: true,
    metadata: {
      api_endpoint: '/api/screen/{chain}/{address}',
      method: 'GET',
      cost_per_call: '$0.005',
    },
  },
  {
    name: 'clearwallet_batch_screen',
    description: 'Screen multiple cryptocurrency addresses in one request. Max 1000 addresses.',
    schema: {
      type: 'object',
      properties: {
        addresses: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              chain: { type: 'string', enum: ['ethereum', 'base'] },
              address: { type: 'string' },
            },
            required: ['chain', 'address'],
          },
        },
      },
      required: ['addresses'],
    },
    returnDirect: false,
    verbose: true,
    metadata: {
      api_endpoint: '/api/screen/batch',
      method: 'POST',
    },
  },
  {
    name: 'clearwallet_validate_transaction',
    description: 'Validate a transaction by screening both sender and recipient addresses.',
    schema: {
      type: 'object',
      properties: {
        chain: { type: 'string', enum: ['ethereum', 'base'] },
        from: { type: 'string', description: 'Sender address' },
        to: { type: 'string', description: 'Recipient address' },
      },
      required: ['chain', 'from', 'to'],
    },
    returnDirect: false,
    verbose: true,
    metadata: {
      api_endpoint: '/api/transaction/validate',
      method: 'POST',
    },
  },
  {
    name: 'clearwallet_check_health',
    description: 'Check ClearWallet service health and data freshness.',
    schema: {
      type: 'object',
      properties: {},
      required: [],
    },
    returnDirect: false,
    metadata: {
      api_endpoint: '/api/health',
      method: 'GET',
    },
  },
];

type ToolFormat = 'openai' | 'anthropic' | 'langchain' | 'all';

interface ToolsResponse {
  format: ToolFormat;
  tools: unknown;
  api_base_url: string;
  documentation: string;
  correlation_id: string;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ToolsResponse | { error: string }>
) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const format = (req.query.format as ToolFormat) || 'all';
  const correlationId = generateCorrelationId();
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://clearwallet.vercel.app';

  let tools: unknown;

  switch (format) {
    case 'openai':
      tools = openAITools;
      break;
    case 'anthropic':
      tools = anthropicTools;
      break;
    case 'langchain':
      tools = langchainTools;
      break;
    case 'all':
    default:
      tools = {
        openai: openAITools,
        anthropic: anthropicTools,
        langchain: langchainTools,
      };
      break;
  }

  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('X-Correlation-ID', correlationId);

  return res.status(200).json({
    format,
    tools,
    api_base_url: baseUrl,
    documentation: `${baseUrl}/docs`,
    correlation_id: correlationId,
  });
}
