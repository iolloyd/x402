/**
 * ClearWallet SDK
 *
 * TypeScript SDK for OFAC sanctions screening with automatic X402 payment support.
 *
 * @example
 * ```typescript
 * import { ClearWallet } from '@clearwallet/sdk';
 *
 * // With API key (recommended for production)
 * const cw = new ClearWallet({ apiKey: 'your-api-key' });
 *
 * // With X402 auto-payment (no account needed)
 * const cw = new ClearWallet({ privateKey: process.env.WALLET_KEY });
 *
 * // Screen an address
 * const result = await cw.screen('ethereum', '0x123...');
 * console.log(result.sanctioned); // false
 * console.log(result.risk_level); // 'clear'
 * ```
 */

import { Wallet, JsonRpcProvider, Contract } from 'ethers';

// Types
export type Chain = 'ethereum' | 'base';
export type RiskLevel = 'clear' | 'low' | 'medium' | 'high';
export type Recommendation = 'PROCEED' | 'BLOCK' | 'REVIEW';

export interface ScreeningResult {
  address: string;
  chain: Chain;
  sanctioned: boolean;
  risk_level: RiskLevel;
  flags: string[];
  checked_at: string;
  sources: string[];
  cache_hit: boolean;
  correlation_id: string;
  details?: {
    list?: string;
    entity_name?: string;
    added_date?: string;
  };
}

export interface BatchScreeningResult {
  correlation_id: string;
  total: number;
  successful: number;
  failed: number;
  processing_time_ms: number;
  results: Array<ScreeningResult | ScreeningError>;
}

export interface ScreeningError {
  error: string;
  chain: string;
  address: string;
}

export interface TransactionValidationResult {
  safe: boolean;
  recommendation: Recommendation;
  chain: Chain;
  from: {
    address: string;
    risk_level: RiskLevel;
    sanctioned: boolean;
    flags: string[];
  };
  to: {
    address: string;
    risk_level: RiskLevel;
    sanctioned: boolean;
    flags: string[];
  };
  warnings: string[];
  checked_at: string;
  correlation_id: string;
  processing_time_ms: number;
}

export interface HealthCheckResult {
  status: 'healthy' | 'degraded' | 'unhealthy';
  timestamp: string;
  version: string;
  correlation_id: string;
  checks: {
    redis: boolean;
    ofac_data: boolean;
    config: boolean;
  };
  data_freshness: {
    fresh: boolean;
    age_hours: number;
    last_sync: string | null;
    ttl_remaining: number;
  };
}

export interface ClearWalletConfig {
  /** API key for authenticated requests (recommended) */
  apiKey?: string;

  /** Private key for X402 auto-payment (no account needed) */
  privateKey?: string;

  /** Base URL for the API (default: https://clearwallet.vercel.app) */
  baseUrl?: string;

  /** RPC URL for payment signing (default: Base mainnet) */
  rpcUrl?: string;

  /** Request timeout in ms (default: 30000) */
  timeout?: number;

  /** Retry failed requests (default: true) */
  retry?: boolean;

  /** Max retries (default: 3) */
  maxRetries?: number;
}

// USDC contract ABI for ERC-3009 authorization
const USDC_ABI = [
  'function authorizationState(address authorizer, bytes32 nonce) view returns (bool)',
  'function DOMAIN_SEPARATOR() view returns (bytes32)',
];

// Network configurations
const NETWORKS = {
  'base': {
    chainId: 8453,
    rpcUrl: 'https://mainnet.base.org',
    usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  },
  'base-sepolia': {
    chainId: 84532,
    rpcUrl: 'https://sepolia.base.org',
    usdc: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
  },
} as const;

/**
 * ClearWallet SDK Client
 *
 * Provides methods for OFAC sanctions screening with automatic
 * payment handling via X402 protocol or API key authentication.
 */
export class ClearWallet {
  private readonly config: Required<ClearWalletConfig>;
  private wallet?: Wallet;
  private provider?: JsonRpcProvider;

  constructor(config: ClearWalletConfig = {}) {
    this.config = {
      apiKey: config.apiKey || '',
      privateKey: config.privateKey || '',
      baseUrl: config.baseUrl || 'https://clearwallet.vercel.app',
      rpcUrl: config.rpcUrl || NETWORKS['base'].rpcUrl,
      timeout: config.timeout || 30000,
      retry: config.retry ?? true,
      maxRetries: config.maxRetries || 3,
    };

    // Initialize wallet for X402 payments if private key provided
    if (this.config.privateKey) {
      this.provider = new JsonRpcProvider(this.config.rpcUrl);
      this.wallet = new Wallet(this.config.privateKey, this.provider);
    }
  }

  /**
   * Screen a single address against OFAC sanctions list.
   *
   * @param chain - Blockchain network (ethereum or base)
   * @param address - Address to screen (0x-prefixed)
   * @returns Screening result with risk assessment
   *
   * @example
   * ```typescript
   * const result = await cw.screen('ethereum', '0x1234...');
   * if (result.sanctioned) {
   *   console.log('DO NOT TRANSACT - Address is sanctioned');
   * }
   * ```
   */
  async screen(chain: Chain, address: string): Promise<ScreeningResult> {
    return this.request<ScreeningResult>(`/api/screen/${chain}/${address}`, {
      method: 'GET',
    });
  }

  /**
   * Screen multiple addresses in a single request.
   *
   * @param addresses - Array of { chain, address } objects (max 1000)
   * @returns Batch results with success/failure counts
   *
   * @example
   * ```typescript
   * const result = await cw.batchScreen([
   *   { chain: 'ethereum', address: '0x123...' },
   *   { chain: 'base', address: '0x456...' },
   * ]);
   * console.log(`${result.successful}/${result.total} addresses screened`);
   * ```
   */
  async batchScreen(
    addresses: Array<{ chain: Chain; address: string }>
  ): Promise<BatchScreeningResult> {
    return this.request<BatchScreeningResult>('/api/screen/batch', {
      method: 'POST',
      body: JSON.stringify({ addresses }),
    });
  }

  /**
   * Validate a transaction by screening both sender and recipient.
   *
   * @param chain - Blockchain network
   * @param from - Sender address
   * @param to - Recipient address
   * @returns Validation result with PROCEED/BLOCK recommendation
   *
   * @example
   * ```typescript
   * const result = await cw.validateTransaction('ethereum', '0x...', '0x...');
   * if (result.recommendation === 'BLOCK') {
   *   console.log('Transaction blocked:', result.warnings);
   * }
   * ```
   */
  async validateTransaction(
    chain: Chain,
    from: string,
    to: string
  ): Promise<TransactionValidationResult> {
    return this.request<TransactionValidationResult>('/api/transaction/validate', {
      method: 'POST',
      body: JSON.stringify({ chain, from, to }),
    });
  }

  /**
   * Check the health status of the ClearWallet service.
   *
   * @returns Health check result with data freshness info
   */
  async health(): Promise<HealthCheckResult> {
    return this.request<HealthCheckResult>('/api/health', {
      method: 'GET',
    });
  }

  /**
   * Check if the SDK is configured for authenticated requests.
   */
  isAuthenticated(): boolean {
    return !!this.config.apiKey || !!this.wallet;
  }

  /**
   * Get the configured authentication method.
   */
  getAuthMethod(): 'api_key' | 'x402' | 'none' {
    if (this.config.apiKey) return 'api_key';
    if (this.wallet) return 'x402';
    return 'none';
  }

  /**
   * Make an authenticated request to the API.
   */
  private async request<T>(endpoint: string, options: RequestInit): Promise<T> {
    const url = `${this.config.baseUrl}${endpoint}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'User-Agent': 'ClearWallet-SDK/1.0',
    };

    // Add authentication
    if (this.config.apiKey) {
      headers['X-API-Key'] = this.config.apiKey;
    }

    let attempts = 0;
    let lastError: Error | null = null;

    while (attempts < this.config.maxRetries) {
      attempts++;

      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.config.timeout);

        const response = await fetch(url, {
          ...options,
          headers: { ...headers, ...(options.headers || {}) },
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        // Handle 402 Payment Required - auto-pay with X402
        if (response.status === 402 && this.wallet) {
          const paymentRequired = await response.json();
          const paymentHeader = await this.createX402Payment(paymentRequired);

          // Retry with payment
          const paidResponse = await fetch(url, {
            ...options,
            headers: {
              ...headers,
              'X-PAYMENT': paymentHeader,
              ...(options.headers || {}),
            },
          });

          if (!paidResponse.ok) {
            const error = await paidResponse.json().catch(() => ({
              error: 'Payment failed',
            }));
            throw new ClearWalletError(
              error.error || 'Payment failed',
              error.code || 'PAYMENT_FAILED',
              paidResponse.status
            );
          }

          return paidResponse.json();
        }

        // Handle errors
        if (!response.ok) {
          const error = await response.json().catch(() => ({
            error: 'Unknown error',
          }));

          // Don't retry client errors
          if (response.status >= 400 && response.status < 500) {
            throw new ClearWalletError(
              error.error || 'Request failed',
              error.code || 'REQUEST_FAILED',
              response.status
            );
          }

          throw new ClearWalletError(
            error.error || 'Server error',
            error.code || 'SERVER_ERROR',
            response.status
          );
        }

        return response.json();
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        // Don't retry if it's a client error
        if (error instanceof ClearWalletError && error.status < 500) {
          throw error;
        }

        // Don't retry if retries are disabled
        if (!this.config.retry || attempts >= this.config.maxRetries) {
          throw error;
        }

        // Exponential backoff
        await this.sleep(Math.pow(2, attempts) * 1000);
      }
    }

    throw lastError || new Error('Request failed after retries');
  }

  /**
   * Create X402 payment header for a request.
   */
  private async createX402Payment(paymentRequired: {
    payment_details: {
      maxAmountRequired: string;
      payTo: string;
      network: string;
    };
  }): Promise<string> {
    if (!this.wallet || !this.provider) {
      throw new ClearWalletError(
        'Wallet not configured for X402 payments',
        'NO_WALLET',
        402
      );
    }

    const { maxAmountRequired, payTo } = paymentRequired.payment_details;
    const network = NETWORKS['base']; // Default to Base mainnet

    // Create ERC-3009 authorization
    const nonce = this.generateNonce();
    const validAfter = 0;
    const validBefore = Math.floor(Date.now() / 1000) + 3600; // Valid for 1 hour

    // Get USDC contract for domain separator
    const usdc = new Contract(network.usdc, USDC_ABI, this.provider);
    const domainSeparator = await usdc.DOMAIN_SEPARATOR();

    // Create typed data for ERC-3009 TransferWithAuthorization
    const domain = {
      name: 'USD Coin',
      version: '2',
      chainId: network.chainId,
      verifyingContract: network.usdc,
    };

    const types = {
      TransferWithAuthorization: [
        { name: 'from', type: 'address' },
        { name: 'to', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'validAfter', type: 'uint256' },
        { name: 'validBefore', type: 'uint256' },
        { name: 'nonce', type: 'bytes32' },
      ],
    };

    const value = {
      from: await this.wallet.getAddress(),
      to: payTo,
      value: maxAmountRequired,
      validAfter,
      validBefore,
      nonce,
    };

    // Sign the typed data
    const signature = await this.wallet.signTypedData(domain, types, value);

    // Create X402 payment payload
    const payload = {
      x402Version: 1,
      scheme: 'exact',
      network: 'base-mainnet',
      payload: {
        signature,
        authorization: {
          from: value.from,
          to: value.to,
          value: value.value,
          validAfter: value.validAfter.toString(),
          validBefore: value.validBefore.toString(),
          nonce: value.nonce,
        },
      },
    };

    return Buffer.from(JSON.stringify(payload)).toString('base64');
  }

  /**
   * Generate a random nonce for ERC-3009.
   */
  private generateNonce(): string {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return '0x' + Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  /**
   * Sleep for a given duration.
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

/**
 * Error class for ClearWallet SDK errors.
 */
export class ClearWalletError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number
  ) {
    super(message);
    this.name = 'ClearWalletError';
  }
}

// Re-export for convenience
export default ClearWallet;
