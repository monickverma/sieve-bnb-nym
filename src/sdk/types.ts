export type BnbNetworkId = 'bsc-mainnet' | 'bsc-testnet' | 'opbnb-mainnet';

export interface BnbNetworkConfig {
  id: BnbNetworkId;
  name: string;
  chainIdHex: string;
  chainIdDec: number;
  symbol: string;
  rpcUrl: string;
  explorerUrl: string;
  sampleAddress: string;
  sampleAddressLabel: string;
  usdtContract?: string;
  wbnbContract?: string;
  pancakeRouterV2?: string;
}

export const BNB_NETWORKS: Record<BnbNetworkId, BnbNetworkConfig> = {
  'bsc-mainnet': {
    id: 'bsc-mainnet',
    name: 'BNB Smart Chain',
    chainIdHex: '0x38',
    chainIdDec: 56,
    symbol: 'BNB',
    rpcUrl: 'https://bsc-dataseed.bnbchain.org',
    explorerUrl: 'https://bscscan.com',
    sampleAddress: '0x8894E0a0c962CB723c1976a4421c95949bE2D4E3',
    sampleAddressLabel: 'Binance Hot Wallet 6',
    usdtContract: '0x55d398326f99059fF775485246999027B3197955',
    wbnbContract: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    pancakeRouterV2: '0x10ED43C718714eb63d5aA57B78B54704E256024E',
  },
  'bsc-testnet': {
    id: 'bsc-testnet',
    name: 'BSC Testnet',
    chainIdHex: '0x61',
    chainIdDec: 97,
    symbol: 'tBNB',
    rpcUrl: 'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
    explorerUrl: 'https://testnet.bscscan.com',
    sampleAddress: '0x000000000000000000000000000000000000dEaD',
    sampleAddressLabel: 'Burn Vault (Testnet)',
  },
  'opbnb-mainnet': {
    id: 'opbnb-mainnet',
    name: 'opBNB Mainnet',
    chainIdHex: '0xcc',
    chainIdDec: 204,
    symbol: 'BNB',
    rpcUrl: 'https://opbnb-mainnet-rpc.bnbchain.org',
    explorerUrl: 'https://opbnbscan.com',
    sampleAddress: '0x4200000000000000000000000000000000000010',
    sampleAddressLabel: 'opBNB Standard Bridge',
  },
};

export type MixnetStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export type MixnetBootstrapStage =
  | 'idle'
  | 'loading-wasm'
  | 'fetching-topology'
  | 'establishing-gateway'
  | 'ready'
  | 'failed';

export type TransportOutcome = 'mixnet-sealed' | 'fail-closed-blocked' | 'clearnet-probe' | 'mixnet-error';

export interface ConduitEvent {
  id: string;
  timestamp: string;
  category: 'rpc' | 'oracle' | 'ip-check' | 'leak-test' | 'agent';
  targetHost: string;
  method: string;
  networkId?: BnbNetworkId;
  outcome: TransportOutcome;
  latencyMs: number;
  summary: string;
  rawResultPreview?: string;
  bytesSent?: number;
  bytesReceived?: number;
  exitIp?: string;
}

export interface IpComparisonSnapshot {
  clearnetIp: string | null;
  mixnetExitIp: string | null;
  checkedAt: string | null;
  ipMaskedVerified: boolean;
}

export interface AgentStepResult {
  id: string;
  label: string;
  method: string;
  status: 'pending' | 'running' | 'sealed' | 'blocked' | 'error';
  detail: string;
  latencyMs?: number;
}

export interface RoutingProofReceipt {
  schema: 'sieve-nym-bnb-proof/v1';
  generatedAt: string;
  transportEngine: string;
  failClosedPolicy: 'strict-block-no-clearnet-fallback';
  globalFetchGuardActive: boolean;
  mixnetConnected: boolean;
  networkRequesterMode: string;
  ipProof: IpComparisonSnapshot;
  totals: {
    mixnetSealedCalls: number;
    failClosedBlockedLeaks: number;
    clearnetProbes: number;
    mixnetErrors: number;
  };
  events: ConduitEvent[];
  sha256: string;
}
