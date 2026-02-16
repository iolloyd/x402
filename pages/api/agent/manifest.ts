import type { NextApiRequest, NextApiResponse } from 'next';
import { generateCorrelationId } from '../../../utils/correlation';

/**
 * Agent Manifest Endpoint
 *
 * Returns everything an AI agent needs to discover and use the ClearWallet API.
 * This endpoint is designed to be consumed by LLM-based agents for automatic
 * tool discovery and integration.
 *
 * GET /api/agent/manifest
 */

interface AgentTool {
  name: string;
  description: string;
  when_to_use: string;
  input_schema: object;
  output_schema: object;
  example_request: object;
  example_response: object;
}

interface AgentManifest {
  name: string;
  version: string;
  description: string;
  base_url: string;
  capabilities: string[];
  when_to_use: string;
  auth_methods: Array<{
    type: string;
    description: string;
    header?: string;
    required: boolean;
  }>;
  pricing: {
    per_check: string;
    per_check_cents: number;
    currency: string;
    payment_networks: string[];
  };
  rate_limits: {
    free: { per_minute: number; per_day: number };
    starter: { per_minute: number; per_day: number };
    pro: { per_minute: number; per_day: number };
    enterprise: { per_minute: number; per_day: number };
  };
  tools: AgentTool[];
  resources: {
    openapi: string;
    docs: string;
    x402_discovery: string;
    mcp_server: string;
  };
  supported_chains: string[];
  data_sources: string[];
  response_time_ms: {
    p50: number;
    p95: number;
    p99: number;
  };
  correlation_id: string;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<AgentManifest | { error: string }>
) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const correlationId = generateCorrelationId();
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://clearwallet.vercel.app';

  const manifest: AgentManifest = {
    name: 'ClearWallet OFAC Screening API',
    version: '1.0.0',
    description: 'Real-time OFAC sanctions screening for cryptocurrency addresses. Screen addresses before transactions to ensure compliance with US sanctions regulations.',

    base_url: baseUrl,

    capabilities: [
      'single_address_screening',
      'batch_screening',
      'transaction_validation',
      'health_monitoring',
    ],

    when_to_use: `Use ClearWallet BEFORE any cryptocurrency transaction with an unknown or unverified address. Key scenarios:
- Before sending crypto to a new address
- Before accepting payment from an unknown wallet
- When onboarding new users/wallets
- For bulk compliance checks on address lists
- Before interacting with smart contracts
- When validating counterparties in DeFi transactions`,

    auth_methods: [
      {
        type: 'api_key',
        description: 'Include API key in X-API-Key header for higher rate limits',
        header: 'X-API-Key',
        required: false,
      },
      {
        type: 'bearer',
        description: 'Include API key as Bearer token in Authorization header',
        header: 'Authorization',
        required: false,
      },
      {
        type: 'x402',
        description: 'Pay-per-request using X402 protocol (no account needed). Include payment in X-PAYMENT header.',
        header: 'X-PAYMENT',
        required: false,
      },
    ],

    pricing: {
      per_check: '$0.005',
      per_check_cents: 0.5,
      currency: 'USD',
      payment_networks: ['base', 'ethereum'],
    },

    rate_limits: {
      free: { per_minute: 10, per_day: 100 },
      starter: { per_minute: 100, per_day: 10000 },
      pro: { per_minute: 500, per_day: 100000 },
      enterprise: { per_minute: 2000, per_day: 1000000 },
    },

    tools: [
      {
        name: 'screen_address',
        description: 'Screen a single cryptocurrency address against OFAC sanctions list',
        when_to_use: 'Before ANY transaction with an unknown address. This is critical for compliance.',
        input_schema: {
          type: 'object',
          properties: {
            chain: {
              type: 'string',
              enum: ['ethereum', 'base'],
              description: 'Blockchain network',
            },
            address: {
              type: 'string',
              pattern: '^0x[a-fA-F0-9]{40}$',
              description: '0x-prefixed cryptocurrency address',
            },
          },
          required: ['chain', 'address'],
        },
        output_schema: {
          type: 'object',
          properties: {
            address: { type: 'string' },
            chain: { type: 'string' },
            sanctioned: { type: 'boolean', description: 'TRUE if address is sanctioned' },
            risk_level: { type: 'string', enum: ['clear', 'low', 'medium', 'high'] },
            flags: { type: 'array', items: { type: 'string' } },
            checked_at: { type: 'string', format: 'date-time' },
          },
        },
        example_request: {
          method: 'GET',
          url: '/api/screen/ethereum/0x1234567890123456789012345678901234567890',
          headers: { 'X-API-Key': 'your-api-key' },
        },
        example_response: {
          address: '0x1234567890123456789012345678901234567890',
          chain: 'ethereum',
          sanctioned: false,
          risk_level: 'clear',
          flags: [],
          checked_at: '2025-01-15T10:30:00Z',
          sources: ['ofac_github'],
          cache_hit: false,
        },
      },
      {
        name: 'batch_screen',
        description: 'Screen multiple addresses in a single request (up to 1000)',
        when_to_use: 'When checking 3+ addresses. More efficient than individual calls.',
        input_schema: {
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
              maxItems: 1000,
            },
          },
          required: ['addresses'],
        },
        output_schema: {
          type: 'object',
          properties: {
            total: { type: 'integer' },
            successful: { type: 'integer' },
            failed: { type: 'integer' },
            results: { type: 'array' },
            processing_time_ms: { type: 'integer' },
          },
        },
        example_request: {
          method: 'POST',
          url: '/api/screen/batch',
          body: {
            addresses: [
              { chain: 'ethereum', address: '0x1234567890123456789012345678901234567890' },
              { chain: 'base', address: '0x9876543210987654321098765432109876543210' },
            ],
          },
        },
        example_response: {
          total: 2,
          successful: 2,
          failed: 0,
          processing_time_ms: 45,
          results: [
            { address: '0x1234...', sanctioned: false, risk_level: 'clear' },
            { address: '0x9876...', sanctioned: false, risk_level: 'clear' },
          ],
        },
      },
      {
        name: 'validate_transaction',
        description: 'Validate a transaction by screening both sender and recipient',
        when_to_use: 'Before executing or signing any blockchain transaction',
        input_schema: {
          type: 'object',
          properties: {
            chain: { type: 'string', enum: ['ethereum', 'base'] },
            from: { type: 'string', pattern: '^0x[a-fA-F0-9]{40}$' },
            to: { type: 'string', pattern: '^0x[a-fA-F0-9]{40}$' },
          },
          required: ['chain', 'from', 'to'],
        },
        output_schema: {
          type: 'object',
          properties: {
            safe: { type: 'boolean' },
            recommendation: { type: 'string', enum: ['PROCEED', 'BLOCK'] },
            from: { type: 'object' },
            to: { type: 'object' },
            warnings: { type: 'array', items: { type: 'string' } },
          },
        },
        example_request: {
          method: 'POST',
          url: '/api/transaction/validate',
          body: {
            chain: 'ethereum',
            from: '0xSenderAddress...',
            to: '0xRecipientAddress...',
          },
        },
        example_response: {
          safe: true,
          recommendation: 'PROCEED',
          from: { address: '0x...', risk_level: 'clear', sanctioned: false },
          to: { address: '0x...', risk_level: 'clear', sanctioned: false },
          warnings: [],
        },
      },
      {
        name: 'check_health',
        description: 'Check service health and data freshness',
        when_to_use: 'To verify the service is operational before critical operations',
        input_schema: { type: 'object', properties: {} },
        output_schema: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['healthy', 'degraded', 'unhealthy'] },
            data_freshness: { type: 'object' },
          },
        },
        example_request: {
          method: 'GET',
          url: '/api/health',
        },
        example_response: {
          status: 'healthy',
          timestamp: '2025-01-15T10:30:00Z',
          version: '1.0.0',
          data_freshness: { fresh: true, age_hours: 5.5 },
        },
      },
    ],

    resources: {
      openapi: `${baseUrl}/openapi.yaml`,
      docs: `${baseUrl}/docs`,
      x402_discovery: `${baseUrl}/.well-known/x402.json`,
      mcp_server: 'npm:@clearwallet/mcp-server',
    },

    supported_chains: ['ethereum', 'base'],

    data_sources: [
      'OFAC SDN List (via 0xB10C GitHub)',
    ],

    response_time_ms: {
      p50: 35,
      p95: 120,
      p99: 200,
    },

    correlation_id: correlationId,
  };

  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('X-Correlation-ID', correlationId);

  return res.status(200).json(manifest);
}
