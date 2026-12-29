import {
  Contract,
  FetchRequest,
  JsonRpcProvider,
  Wallet,
  formatEther,
  formatUnits,
  isAddress,
  parseEther,
  parseUnits,
} from 'ethers';
import { BNB_NETWORKS, type BnbNetworkId } from './types';
import type { SieveTransportManager } from './failClosedTransport';

const ERC20_ABI = [
  'function balanceOf(address owner) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
];

const PANCAKE_V2_ROUTER_ABI = [
  'function getAmountsOut(uint amountIn, address[] calldata path) external view returns (uint[] memory amounts)',
];

export interface NetworkHeadSnapshot {
  networkId: BnbNetworkId;
  chainId: number;
  blockNumber: number;
  gasPriceGwei: string;
  rpcUrl: string;
}

export interface WalletAuditSnapshot {
  networkId: BnbNetworkId;
  address: string;
  nativeBalance: string;
  nativeSymbol: string;
  txCount: number;
  usdtBalance?: string;
}

export interface PancakeQuoteSnapshot {
  amountInBnb: string;
  expectedUsdt: string;
  effectivePriceUsd: string;
  routerAddress: string;
}

export interface OfflineSignedTxResult {
  fromAddress: string;
  toAddress: string;
  chainId: number;
  nonce: number;
  valueBnb: string;
  gasPriceGwei: string;
  rawSignedTx: string;
  txHashPreview: string;
  broadcasted: boolean;
  broadcastResult?: string;
}

/**
 * Creates a real ethers v6 JsonRpcProvider whose FetchRequest.getUrlFunc
 * is strictly bound to Sieve's fail-closed Nym mixnet transport.
 */
export function createSieveBnbProvider(
  transport: SieveTransportManager,
  networkId: BnbNetworkId
): JsonRpcProvider {
  const cfg = BNB_NETWORKS[networkId];
  const req = new FetchRequest(cfg.rpcUrl);
  req.timeout = 35000;
  req.getUrlFunc = transport.createEthersGetUrl(networkId);
  return new JsonRpcProvider(req, cfg.chainIdDec, { staticNetwork: true });
}

export async function fetchBnbNetworkHead(
  transport: SieveTransportManager,
  networkId: BnbNetworkId
): Promise<NetworkHeadSnapshot> {
  const cfg = BNB_NETWORKS[networkId];
  const provider = createSieveBnbProvider(transport, networkId);

  const [blockHex, gasHex] = await Promise.all([
    provider.send('eth_blockNumber', []) as Promise<string>,
    provider.send('eth_gasPrice', []) as Promise<string>,
  ]);

  const blockNumber = Number.parseInt(blockHex, 16);
  const gasWei = BigInt(gasHex || '0x0');
  return {
    networkId,
    chainId: cfg.chainIdDec,
    blockNumber,
    gasPriceGwei: Number(formatUnits(gasWei, 'gwei')).toFixed(3),
    rpcUrl: cfg.rpcUrl,
  };
}

export async function inspectBnbWalletPrivately(
  transport: SieveTransportManager,
  networkId: BnbNetworkId,
  address: string
): Promise<WalletAuditSnapshot> {
  if (!isAddress(address)) {
    throw new Error('Please enter a valid 0x BNB Chain wallet address.');
  }

  const cfg = BNB_NETWORKS[networkId];
  const provider = createSieveBnbProvider(transport, networkId);

  const [rawBalance, txCount] = await Promise.all([
    provider.getBalance(address),
    provider.getTransactionCount(address),
  ]);

  let usdtBalance: string | undefined;
  if (cfg.usdtContract) {
    const usdt = new Contract(cfg.usdtContract, ERC20_ABI, provider);
    const bal: bigint = await usdt.balanceOf(address);
    usdtBalance = Number(formatUnits(bal, 18)).toLocaleString('en-US', {
      maximumFractionDigits: 2,
    });
  }

  return {
    networkId,
    address,
    nativeBalance: Number(formatEther(rawBalance)).toLocaleString('en-US', {
      maximumFractionDigits: 6,
    }),
    nativeSymbol: cfg.symbol,
    txCount,
    usdtBalance,
  };
}

export async function quotePancakeSwapPrivately(
  transport: SieveTransportManager,
  amountBnb = '1'
): Promise<PancakeQuoteSnapshot> {
  const cfg = BNB_NETWORKS['bsc-mainnet'];
  if (!cfg.pancakeRouterV2 || !cfg.wbnbContract || !cfg.usdtContract) {
    throw new Error('PancakeSwap V2 router config unavailable.');
  }

  const provider = createSieveBnbProvider(transport, 'bsc-mainnet');
  const router = new Contract(cfg.pancakeRouterV2, PANCAKE_V2_ROUTER_ABI, provider);
  const amountInWei = parseEther(amountBnb);
  const amounts: bigint[] = await router.getAmountsOut(amountInWei, [
    cfg.wbnbContract,
    cfg.usdtContract,
  ]);

  const usdtOut = Number(formatUnits(amounts[1], 18));
  const bnbInNum = Number(amountBnb) || 1;
  return {
    amountInBnb: amountBnb,
    expectedUsdt: usdtOut.toFixed(2),
    effectivePriceUsd: (usdtOut / bnbInNum).toFixed(2),
    routerAddress: cfg.pancakeRouterV2,
  };
}

export async function fetchMixnetExitIp(transport: SieveTransportManager): Promise<string> {
  const { response } = await transport.sealedFetch(
    'https://api.ipify.org?format=json',
    { method: 'GET' },
    { category: 'ip-check', methodLabel: 'GET api.ipify.org (Nym exit IP)' }
  );
  if (!response.ok) {
    throw new Error(`Exit IP check returned HTTP ${response.status}`);
  }
  const data = (await response.json()) as { ip?: string };
  return data.ip ?? 'unknown';
}

export async function fetchBnbOraclePricePrivately(
  transport: SieveTransportManager
): Promise<{ usdPrice: number; source: string }> {
  const { response } = await transport.sealedFetch(
    'https://api.coingecko.com/api/v3/simple/price?ids=binancecoin&vs_currencies=usd',
    { method: 'GET' },
    { category: 'oracle', methodLabel: 'GET CoinGecko BNB/USD', networkId: 'bsc-mainnet' }
  );
  if (!response.ok) {
    throw new Error(`Price oracle returned HTTP ${response.status}`);
  }
  const data = (await response.json()) as { binancecoin?: { usd?: number } };
  const price = data?.binancecoin?.usd;
  if (typeof price !== 'number') {
    throw new Error('Unexpected price oracle payload.');
  }
  return { usdPrice: price, source: 'CoinGecko API via Nym' };
}

/**
 * Signs a real EIP-155 BNB Chain transaction 100% locally in memory (zero network traffic
 * during signing). If `broadcast` is true, submits `eth_sendRawTransaction` strictly
 * through the fail-closed Nym mixnet provider.
 */
export async function buildOfflineSignedBnbTx(params: {
  transport: SieveTransportManager;
  networkId: BnbNetworkId;
  toAddress: string;
  valueBnb: string;
  gasPriceGwei: string;
  nonce: number;
  broadcast?: boolean;
}): Promise<OfflineSignedTxResult> {
  if (!isAddress(params.toAddress)) {
    throw new Error('Recipient must be a valid 0x BNB Chain address.');
  }

  const cfg = BNB_NETWORKS[params.networkId];
  // Ephemeral demo signer generated strictly client-side; never leaves memory
  const keyBytes = new Uint8Array(32);
  crypto.getRandomValues(keyBytes);
  const privKeyHex = `0x${Array.from(keyBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')}`;
  const ephemeralWallet = new Wallet(privKeyHex);

  const tx = {
    to: params.toAddress,
    value: parseEther(params.valueBnb || '0.0001'),
    gasLimit: 21000n,
    gasPrice: parseUnits(params.gasPriceGwei || '1', 'gwei'),
    nonce: params.nonce,
    chainId: cfg.chainIdDec,
  };

  const rawSignedTx = await ephemeralWallet.signTransaction(tx);
  const txHashPreview = `${rawSignedTx.slice(0, 26)}…${rawSignedTx.slice(-12)}`;

  if (!params.broadcast) {
    return {
      fromAddress: ephemeralWallet.address,
      toAddress: params.toAddress,
      chainId: cfg.chainIdDec,
      nonce: params.nonce,
      valueBnb: params.valueBnb || '0.0001',
      gasPriceGwei: params.gasPriceGwei || '1',
      rawSignedTx,
      txHashPreview,
      broadcasted: false,
    };
  }

  const provider = createSieveBnbProvider(params.transport, params.networkId);
  const broadcastResult = (await provider.send('eth_sendRawTransaction', [rawSignedTx])) as string;

  return {
    fromAddress: ephemeralWallet.address,
    toAddress: params.toAddress,
    chainId: cfg.chainIdDec,
    nonce: params.nonce,
    valueBnb: params.valueBnb || '0.0001',
    gasPriceGwei: params.gasPriceGwei || '1',
    rawSignedTx,
    txHashPreview,
    broadcasted: true,
    broadcastResult,
  };
}
