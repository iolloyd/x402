import type { NextRequest } from 'next/server';
import { isValidChain, normalizeChain, SupportedChain, SUPPORTED_CHAINS } from '@/types/chains';
import { validateAddress } from '@/utils/validation';
import {
  InvalidAddressError,
  UnsupportedChainError,
  RateLimitError,
  PaymentRequiredError,
  handleError,
} from '@/utils/errors';
import { isAddressSanctioned } from '@/lib/ofac/checker';
import { assessRiskLevel, getRiskFlags } from '@/lib/risk/assessor';
import { ScreeningCache } from '@/lib/cache/strategies';
import { checkRateLimit, checkApiKeyRateLimit, getClientIdentifier } from '@/lib/ratelimit/limiter';
import { validateX402Payment, getPaymentRequirements } from '@/lib/x402/validator';
import { lookupApiKey, updateApiKeyUsage } from '@/lib/apikey/storage';
import { isValidApiKeyFormat } from '@/lib/apikey/generator';
import { getOrCreateCorrelationId, addCorrelationHeaders } from '@/utils/correlation';
import * as logger from '@/utils/logger';

export const config = {
  runtime: 'edge',
};

interface AddressScreenResult {
  address: string;
  risk_level: string;
  sanctioned: boolean;
  flags: string[];
}

interface TransactionValidationResult {
  safe: boolean;
  recommendation: 'PROCEED' | 'BLOCK' | 'REVIEW';
  chain: string;
  from: AddressScreenResult;
  to: AddressScreenResult;
  warnings: string[];
  checked_at: string;
  correlation_id: string;
  processing_time_ms: number;
}

interface ValidationRequest {
  chain: string;
  from: string;
  to: string;
  value?: string;
  token?: string;
}

/**
 * Transaction Validation Endpoint
 *
 * Validates a blockchain transaction by screening both sender and recipient
 * addresses against OFAC sanctions list.
 *
 * POST /api/transaction/validate
 *
 * Request body:
 * {
 *   "chain": "ethereum" | "base",
 *   "from": "0x...",
 *   "to": "0x...",
 *   "value": "1.0" (optional),
 *   "token": "ETH" (optional)
 * }
 *
 * Response:
 * {
 *   "safe": true/false,
 *   "recommendation": "PROCEED" | "BLOCK" | "REVIEW",
 *   "from": { address, risk_level, sanctioned, flags },
 *   "to": { address, risk_level, sanctioned, flags },
 *   "warnings": [],
 *   "checked_at": "2025-01-15T10:30:00Z"
 * }
 */
export default async function handler(req: NextRequest) {
  const startTime = Date.now();
  const correlationId = getOrCreateCorrelationId(req);

  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({
        error: 'Method not allowed. Use POST.',
        correlation_id: correlationId,
      }),
      {
        status: 405,
        headers: {
          'Content-Type': 'application/json',
          ...addCorrelationHeaders(correlationId),
        },
      }
    );
  }

  try {
    // Parse request body
    let body: ValidationRequest;
    try {
      body = await req.json();
    } catch {
      return new Response(
        JSON.stringify({
          error: 'Invalid JSON body',
          code: 'INVALID_REQUEST',
          correlation_id: correlationId,
        }),
        {
          status: 400,
          headers: {
            'Content-Type': 'application/json',
            ...addCorrelationHeaders(correlationId),
          },
        }
      );
    }

    const { chain, from, to } = body;

    // Validate required fields
    if (!chain || !from || !to) {
      return new Response(
        JSON.stringify({
          error: 'Missing required fields: chain, from, to',
          code: 'MISSING_FIELDS',
          correlation_id: correlationId,
        }),
        {
          status: 400,
          headers: {
            'Content-Type': 'application/json',
            ...addCorrelationHeaders(correlationId),
          },
        }
      );
    }

    // Validate chain
    if (!isValidChain(chain)) {
      throw new UnsupportedChainError(
        chain,
        SUPPORTED_CHAINS.map((c) => c.toString())
      );
    }

    const normalizedChain = normalizeChain(chain) as SupportedChain;

    // Validate addresses
    const fromValidation = validateAddress(normalizedChain, from);
    if (!fromValidation.valid) {
      throw new InvalidAddressError(from, normalizedChain);
    }

    const toValidation = validateAddress(normalizedChain, to);
    if (!toValidation.valid) {
      throw new InvalidAddressError(to, normalizedChain);
    }

    const normalizedFrom = fromValidation.normalized!;
    const normalizedTo = toValidation.normalized!;

    // Check for API key authentication
    const apiKeyHeader =
      req.headers.get('x-api-key') ||
      req.headers.get('authorization')?.replace('Bearer ', '');
    let apiKey = null;
    let useApiKey = false;

    if (apiKeyHeader && isValidApiKeyFormat(apiKeyHeader)) {
      apiKey = await lookupApiKey(apiKeyHeader);

      if (apiKey && apiKey.is_active) {
        useApiKey = true;
        logger.debug('Transaction validation authenticated with API key', {
          correlation_id: correlationId,
          key_id: apiKey.key_id,
          tier: apiKey.tier,
        });
      }
    }

    // Rate limiting
    let rateLimitResult;
    let hasPaidAccess = false;

    if (useApiKey && apiKey) {
      rateLimitResult = await checkApiKeyRateLimit(apiKey);
      hasPaidAccess = true;

      // Update API key usage (async)
      updateApiKeyUsage(apiKey.key_id).catch((err) => {
        logger.error('Failed to update API key usage', {
          key_id: apiKey.key_id,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    } else {
      // Check for X402 payment
      const paymentHeader = req.headers.get('x-payment');
      // Transaction validation costs 2x (screening both addresses)
      const price = String(parseFloat(process.env.PRICE_PER_CHECK || '0.005') * 2);
      hasPaidAccess = paymentHeader
        ? await validateX402Payment(paymentHeader, price)
        : false;

      const clientId = getClientIdentifier(req);
      rateLimitResult = await checkRateLimit(
        clientId,
        hasPaidAccess ? 'paid' : 'free'
      );
    }

    if (!rateLimitResult.success) {
      throw new RateLimitError(
        Math.ceil((rateLimitResult.reset - Date.now()) / 1000)
      );
    }

    // Require payment for transaction validation
    if (!hasPaidAccess) {
      throw new PaymentRequiredError({
        paymentRequirements: {
          ...getPaymentRequirements(),
          // Double the price for transaction validation
          maxAmountRequired: String(
            parseInt(getPaymentRequirements().maxAmountRequired) * 2
          ),
        },
      });
    }

    // Screen both addresses in parallel
    const cache = new ScreeningCache();

    const [fromCached, toCached] = await Promise.all([
      cache.get(normalizedChain, normalizedFrom),
      cache.get(normalizedChain, normalizedTo),
    ]);

    // Screen any addresses not in cache
    const [fromOfac, toOfac] = await Promise.all([
      fromCached
        ? Promise.resolve({
            sanctioned: fromCached.sanctioned,
            details: fromCached.details,
          })
        : isAddressSanctioned(normalizedChain, normalizedFrom),
      toCached
        ? Promise.resolve({
            sanctioned: toCached.sanctioned,
            details: toCached.details,
          })
        : isAddressSanctioned(normalizedChain, normalizedTo),
    ]);

    // Build results
    const fromRiskLevel = assessRiskLevel({ ofacSanctioned: fromOfac.sanctioned });
    const fromFlags = getRiskFlags({ ofacSanctioned: fromOfac.sanctioned });
    const toRiskLevel = assessRiskLevel({ ofacSanctioned: toOfac.sanctioned });
    const toFlags = getRiskFlags({ ofacSanctioned: toOfac.sanctioned });

    // Cache results if they were freshly fetched
    if (!fromCached) {
      await cache.set(normalizedChain, normalizedFrom, {
        address: normalizedFrom,
        chain: normalizedChain,
        sanctioned: fromOfac.sanctioned,
        risk_level: fromRiskLevel,
        flags: fromFlags,
        checked_at: new Date().toISOString(),
        sources: ['ofac_github'],
        cache_hit: false,
        correlation_id: correlationId,
      });
    }

    if (!toCached) {
      await cache.set(normalizedChain, normalizedTo, {
        address: normalizedTo,
        chain: normalizedChain,
        sanctioned: toOfac.sanctioned,
        risk_level: toRiskLevel,
        flags: toFlags,
        checked_at: new Date().toISOString(),
        sources: ['ofac_github'],
        cache_hit: false,
        correlation_id: correlationId,
      });
    }

    // Determine transaction safety
    const fromSafe = !fromOfac.sanctioned;
    const toSafe = !toOfac.sanctioned;
    const safe = fromSafe && toSafe;

    // Build warnings
    const warnings: string[] = [];
    if (fromOfac.sanctioned) {
      warnings.push(`SENDER ADDRESS ${normalizedFrom} IS SANCTIONED - DO NOT PROCEED`);
    }
    if (toOfac.sanctioned) {
      warnings.push(`RECIPIENT ADDRESS ${normalizedTo} IS SANCTIONED - DO NOT PROCEED`);
    }

    // Determine recommendation
    let recommendation: 'PROCEED' | 'BLOCK' | 'REVIEW' = 'PROCEED';
    if (!safe) {
      recommendation = 'BLOCK';
    } else if (fromRiskLevel !== 'clear' || toRiskLevel !== 'clear') {
      recommendation = 'REVIEW';
    }

    const processingTime = Date.now() - startTime;

    const result: TransactionValidationResult = {
      safe,
      recommendation,
      chain: normalizedChain,
      from: {
        address: normalizedFrom,
        risk_level: fromRiskLevel,
        sanctioned: fromOfac.sanctioned,
        flags: fromFlags,
      },
      to: {
        address: normalizedTo,
        risk_level: toRiskLevel,
        sanctioned: toOfac.sanctioned,
        flags: toFlags,
      },
      warnings,
      checked_at: new Date().toISOString(),
      correlation_id: correlationId,
      processing_time_ms: processingTime,
    };

    logger.info('Transaction validation completed', {
      correlation_id: correlationId,
      chain: normalizedChain,
      from: normalizedFrom,
      to: normalizedTo,
      safe,
      recommendation,
      processing_time_ms: processingTime,
      api_key_id: apiKey?.key_id,
    });

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'X-RateLimit-Limit': rateLimitResult.limit.toString(),
        'X-RateLimit-Remaining': rateLimitResult.remaining.toString(),
        'X-RateLimit-Reset': new Date(rateLimitResult.reset).toISOString(),
        ...addCorrelationHeaders(correlationId),
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
