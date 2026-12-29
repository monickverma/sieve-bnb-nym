import type {
  EthersCancelSignal,
  EthersFetchRequest,
  EthersGetUrlResponse,
  SetupMixTunnelOpts,
} from '@nymproject/mix-fetch';
import type {
  BnbNetworkId,
  ConduitEvent,
  MixnetBootstrapStage,
  MixnetStatus,
} from './types';

export class FailClosedBlockError extends Error {
  public readonly code: string;
  public readonly targetHost: string;

  constructor(message: string, targetHost: string, code = 'FAIL_CLOSED_MIXNET_REQUIRED') {
    super(message);
    this.name = 'FailClosedBlockError';
    this.code = code;
    this.targetHost = targetHost;
  }
}

export interface MixFetchBackend {
  setupMixTunnel: (opts?: SetupMixTunnelOpts) => Promise<void>;
  disconnectMixTunnel: () => Promise<void>;
  getTunnelState: () => Promise<{ state: string }>;
  mixFetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  mixGetUrl: (req: EthersFetchRequest, cancel?: EthersCancelSignal) => Promise<EthersGetUrlResponse>;
}

const PROTECTED_HOST_PATTERNS: RegExp[] = [
  /\.bnbchain\.org$/i,
  /^bsc-dataseed\d*\./i,
  /^data-seed-prebsc/i,
  /^opbnb-/i,
  /^bsc-rpc\./i,
  /\.binance\.org$/i,
  /^api\.coingecko\.com$/i,
  /^api\.llama\.fi$/i,
  /^coins\.llama\.fi$/i,
  /^api\.pancakeswap\.info$/i,
  /^bsc\.publicnode\.com$/i,
];

export function extractHost(urlStr: string): string {
  try {
    return new URL(urlStr).hostname.toLowerCase();
  } catch {
    return urlStr;
  }
}

export function isProtectedPrivacyTarget(urlStr: string): boolean {
  const host = extractHost(urlStr);
  return PROTECTED_HOST_PATTERNS.some((re) => re.test(host));
}

function makeEventId(): string {
  return `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

async function loadRealNymBackend(): Promise<MixFetchBackend> {
  const mod = await import('@nymproject/mix-fetch');
  return {
    setupMixTunnel: mod.setupMixTunnel,
    disconnectMixTunnel: mod.disconnectMixTunnel,
    getTunnelState: mod.getTunnelState,
    mixFetch: mod.mixFetch,
    mixGetUrl: mod.mixGetUrl,
  };
}

export interface TransportListeners {
  onStatusChange?: (status: MixnetStatus, stage: MixnetBootstrapStage, message?: string) => void;
  onEvent?: (event: ConduitEvent) => void;
}

/**
 * SieveTransportManager
 *
 * Enforces strict fail-closed network privacy over @nymproject/mix-fetch@3.1.2.
 * - Never falls back to clearnet window.fetch() when the mixnet tunnel is down.
 * - Optionally installs a runtime globalThis.fetch guard that blocks any direct
 *   clearnet calls to BNB Chain RPCs or crypto oracle hosts.
 */
export class SieveTransportManager {
  private backend: MixFetchBackend | null;
  private status: MixnetStatus = 'disconnected';
  private stage: MixnetBootstrapStage = 'idle';
  private listeners: TransportListeners;
  private nativeFetch: typeof globalThis.fetch | null = null;
  private globalGuardActive = false;
  private explicitClearnetToken = false;

  constructor(listeners: TransportListeners = {}, injectedBackend?: MixFetchBackend) {
    this.listeners = listeners;
    this.backend = injectedBackend ?? null;
  }

  public getStatus(): { status: MixnetStatus; stage: MixnetBootstrapStage } {
    return { status: this.status, stage: this.stage };
  }

  public isGlobalGuardActive(): boolean {
    return this.globalGuardActive;
  }

  private updateStatus(status: MixnetStatus, stage: MixnetBootstrapStage, message?: string): void {
    this.status = status;
    this.stage = stage;
    this.listeners.onStatusChange?.(status, stage, message);
  }

  private emitEvent(event: ConduitEvent): void {
    this.listeners.onEvent?.(event);
  }

  public async connect(opts: SetupMixTunnelOpts = {}): Promise<void> {
    if (this.status === 'connected') return;

    try {
      this.updateStatus('connecting', 'loading-wasm', 'Loading Nym smolmix WASM worker');
      if (!this.backend) {
        this.backend = await loadRealNymBackend();
      }

      this.updateStatus(
        'connecting',
        'fetching-topology',
        'Fetching Nym mixnet topology and selecting 3-hop Sphinx route'
      );

      // Brief tick so UI clearly shows topology phase before WASM handshake blocks worker
      await new Promise((r) => setTimeout(r, 120));

      this.updateStatus(
        'connecting',
        'establishing-gateway',
        'Handshaking with Nym entry gateway and IP Packet Router (typically 5–15 s)'
      );

      await this.backend.setupMixTunnel({
        forceTls: true,
        connectTimeoutMs: 45000,
        iprAttemptTimeoutMs: 25000,
        iprMaxAttempts: 3,
        ...opts,
      });

      const tunnelState = await this.backend.getTunnelState();
      if (tunnelState.state !== 'ready') {
        throw new Error(`Nym tunnel entered unexpected state: ${tunnelState.state}`);
      }

      this.updateStatus('connected', 'ready', 'Sphinx 3-hop mixnet tunnel sealed and ready');
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Unable to establish Nym mixnet tunnel.';
      this.updateStatus(
        'error',
        'failed',
        `Mixnet handshake did not complete (${reason}). Fail-closed gate remains locked—no clearnet traffic is allowed.`
      );
      throw err;
    }
  }

  public async disconnect(): Promise<void> {
    try {
      if (this.backend && this.status === 'connected') {
        await this.backend.disconnectMixTunnel();
      }
    } finally {
      this.updateStatus('disconnected', 'idle', 'Mixnet tunnel closed. Fail-closed gate locked.');
    }
  }

  /**
   * Installs a strict runtime guard over globalThis.fetch so that any code
   * attempting direct clearnet access to BNB RPCs or crypto oracles is blocked.
   */
  public installGlobalFetchGuard(): void {
    if (this.globalGuardActive || typeof globalThis.fetch !== 'function') return;
    this.nativeFetch = globalThis.fetch.bind(globalThis);
    const manager = this;

    globalThis.fetch = async function guardedFetch(
      input: RequestInfo | URL,
      init?: RequestInit
    ): Promise<Response> {
      const urlStr =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

      if (!manager.explicitClearnetToken && isProtectedPrivacyTarget(urlStr)) {
        const host = extractHost(urlStr);
        const error = new FailClosedBlockError(
          `Blocked direct clearnet fetch to ${host}. Protected BNB Chain and oracle traffic must traverse the Nym mixnet.`,
          host,
          'CLEARNET_EGRESS_BLOCKED'
        );
        manager.emitEvent({
          id: makeEventId(),
          timestamp: new Date().toISOString(),
          category: 'leak-test',
          targetHost: host,
          method: init?.method || 'GET',
          outcome: 'fail-closed-blocked',
          latencyMs: 0,
          summary: `Global Egress Guard blocked direct clearnet request to ${host}`,
        });
        throw error;
      }

      return manager.nativeFetch!(input, init);
    };

    this.globalGuardActive = true;
  }

  public removeGlobalFetchGuard(): void {
    if (!this.globalGuardActive || !this.nativeFetch) return;
    globalThis.fetch = this.nativeFetch;
    this.nativeFetch = null;
    this.globalGuardActive = false;
  }

  /**
   * Strictly fail-closed fetch wrapper through @nymproject/mix-fetch.
   * Refuses to execute over clearnet when disconnected.
   */
  public async sealedFetch(
    url: string,
    init: RequestInit | undefined,
    meta: {
      category: ConduitEvent['category'];
      methodLabel: string;
      networkId?: BnbNetworkId;
    }
  ): Promise<{ response: Response; latencyMs: number }> {
    const host = extractHost(url);

    if (this.status !== 'connected' || !this.backend) {
      const err = new FailClosedBlockError(
        `Fail-closed gate blocked ${meta.methodLabel} to ${host} because the Nym mixnet tunnel is not connected.`,
        host,
        'MIXNET_NOT_CONNECTED'
      );
      this.emitEvent({
        id: makeEventId(),
        timestamp: new Date().toISOString(),
        category: meta.category,
        targetHost: host,
        method: meta.methodLabel,
        networkId: meta.networkId,
        outcome: 'fail-closed-blocked',
        latencyMs: 0,
        summary: `Blocked ${meta.methodLabel} while mixnet offline (0 bytes leaked to clearnet)`,
      });
      throw err;
    }

    const startedAt = performance.now();
    try {
      const response = await this.backend.mixFetch(url, init);
      const latencyMs = Math.round(performance.now() - startedAt);
      const bytesSent =
        typeof init?.body === 'string'
          ? new TextEncoder().encode(init.body).byteLength
          : init?.body instanceof Uint8Array
            ? init.body.byteLength
            : 0;

      this.emitEvent({
        id: makeEventId(),
        timestamp: new Date().toISOString(),
        category: meta.category,
        targetHost: host,
        method: meta.methodLabel,
        networkId: meta.networkId,
        outcome: 'mixnet-sealed',
        latencyMs,
        bytesSent,
        summary: `Sealed ${meta.methodLabel} via Nym 3-hop Sphinx tunnel (${response.status})`,
      });

      return { response, latencyMs };
    } catch (err) {
      const latencyMs = Math.round(performance.now() - startedAt);
      const msg = err instanceof Error ? err.message : 'Mixnet transport error';
      this.emitEvent({
        id: makeEventId(),
        timestamp: new Date().toISOString(),
        category: meta.category,
        targetHost: host,
        method: meta.methodLabel,
        networkId: meta.networkId,
        outcome: 'mixnet-error',
        latencyMs,
        summary: `Mixnet error on ${meta.methodLabel}: ${msg} (no clearnet fallback attempted)`,
      });
      throw err;
    }
  }

  /**
   * Fail-closed ethers v6 FetchRequest.getUrlFunc adapter backed by @nymproject/mix-fetch.
   */
  public createEthersGetUrl(networkId: BnbNetworkId) {
    return async (
      req: EthersFetchRequest,
      cancel?: EthersCancelSignal
    ): Promise<EthersGetUrlResponse> => {
      const host = extractHost(req.url);
      let rpcMethod = req.method || 'POST';
      if (req.body) {
        try {
          const decoded = JSON.parse(new TextDecoder().decode(req.body));
          if (typeof decoded?.method === 'string') {
            rpcMethod = decoded.method;
          } else if (Array.isArray(decoded) && decoded[0]?.method) {
            rpcMethod = `batch(${decoded.length}): ${decoded[0].method}`;
          }
        } catch {
          // Keep HTTP method label
        }
      }

      if (this.status !== 'connected' || !this.backend) {
        const err = new FailClosedBlockError(
          `Fail-closed gate blocked ethers RPC call (${rpcMethod}) to ${host}. Connect Nym mixnet first.`,
          host,
          'MIXNET_NOT_CONNECTED'
        );
        this.emitEvent({
          id: makeEventId(),
          timestamp: new Date().toISOString(),
          category: 'rpc',
          targetHost: host,
          method: rpcMethod,
          networkId,
          outcome: 'fail-closed-blocked',
          latencyMs: 0,
          summary: `Blocked ethers ${rpcMethod} while mixnet offline (zero clearnet leak)`,
        });
        throw err;
      }

      const startedAt = performance.now();
      try {
        const res = await this.backend.mixGetUrl(req, cancel);
        const latencyMs = Math.round(performance.now() - startedAt);
        let preview = '';
        if (res.body) {
          try {
            const parsed = JSON.parse(new TextDecoder().decode(res.body));
            if (parsed?.result !== undefined) {
              const s = typeof parsed.result === 'string' ? parsed.result : JSON.stringify(parsed.result);
              preview = s.length > 48 ? `${s.slice(0, 48)}…` : s;
            }
          } catch {
            // ignore preview parse error
          }
        }

        this.emitEvent({
          id: makeEventId(),
          timestamp: new Date().toISOString(),
          category: 'rpc',
          targetHost: host,
          method: rpcMethod,
          networkId,
          outcome: 'mixnet-sealed',
          latencyMs,
          bytesSent: req.body?.byteLength ?? 0,
          bytesReceived: res.body?.byteLength ?? 0,
          rawResultPreview: preview || undefined,
          summary: `BNB RPC ${rpcMethod} sealed through Nym mixnet (${res.statusCode})`,
        });

        return res;
      } catch (err) {
        const latencyMs = Math.round(performance.now() - startedAt);
        const msg = err instanceof Error ? err.message : 'Mixnet RPC error';
        this.emitEvent({
          id: makeEventId(),
          timestamp: new Date().toISOString(),
          category: 'rpc',
          targetHost: host,
          method: rpcMethod,
          networkId,
          outcome: 'mixnet-error',
          latencyMs,
          summary: `BNB RPC ${rpcMethod} failed inside mixnet: ${msg} (fail-closed, no fallback)`,
        });
        throw err;
      }
    };
  }

  /**
   * Explicit user-initiated clearnet IP probe ONLY for side-by-side verification
   * that the user's real IP differs from the Nym Network Requester exit IP.
   */
  public async explicitClearnetIpProbe(ipEndpoint = 'https://api.ipify.org?format=json'): Promise<string> {
    const startedAt = performance.now();
    this.explicitClearnetToken = true;
    try {
      const fetchFn = this.nativeFetch ?? globalThis.fetch.bind(globalThis);
      const res = await fetchFn(ipEndpoint);
      if (!res.ok) throw new Error(`IP probe returned HTTP ${res.status}`);
      const json = (await res.json()) as { ip?: string };
      const ip = json.ip ?? 'unknown';
      this.emitEvent({
        id: makeEventId(),
        timestamp: new Date().toISOString(),
        category: 'ip-check',
        targetHost: extractHost(ipEndpoint),
        method: 'GET /ip (explicit baseline)',
        outcome: 'clearnet-probe',
        latencyMs: Math.round(performance.now() - startedAt),
        exitIp: ip,
        summary: `Explicit user baseline check revealed direct IP: ${ip}`,
      });
      return ip;
    } finally {
      this.explicitClearnetToken = false;
    }
  }
}
