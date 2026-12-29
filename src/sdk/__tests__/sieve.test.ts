import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  FailClosedBlockError,
  SieveTransportManager,
  isProtectedPrivacyTarget,
  type MixFetchBackend,
} from '../failClosedTransport';
import { buildOfflineSignedBnbTx, fetchBnbNetworkHead } from '../bnbMixnetProvider';
import { buildRoutingProofReceipt, escapeCsvCell, exportEventsToCsv } from '../receiptExporter';
import type { ConduitEvent } from '../types';
import { buildSocks5hConnectFrame, dialViaSocks5h, FailClosedSocks5Error } from '../../../cli/socks5-verify.mjs';

function createMockNymBackend(): MixFetchBackend {
  return {
    setupMixTunnel: vi.fn(async () => {}),
    disconnectMixTunnel: vi.fn(async () => {}),
    getTunnelState: vi.fn(async () => ({ state: 'ready' })),
    mixFetch: vi.fn(async () => new Response(JSON.stringify({ ip: '198.51.100.42' }), { status: 200 })),
    mixGetUrl: vi.fn(async (req) => {
      const bodyStr = req.body ? new TextDecoder().decode(req.body) : '{}';
      const parsed = JSON.parse(bodyStr);
      const handleOne = (rpc: { id: number; method: string }) => {
        if (rpc.method === 'eth_blockNumber') return { jsonrpc: '2.0', id: rpc.id, result: '0x2d4e1f0' };
        if (rpc.method === 'eth_gasPrice') return { jsonrpc: '2.0', id: rpc.id, result: '0x3b9aca00' };
        if (rpc.method === 'eth_maxPriorityFeePerGas') return { jsonrpc: '2.0', id: rpc.id, result: '0x3b9aca00' };
        if (rpc.method === 'eth_getBlockByNumber') {
          return {
            jsonrpc: '2.0',
            id: rpc.id,
            result: {
              number: '0x2d4e1f0',
              hash: '0x' + '1'.repeat(64),
              parentHash: '0x' + '0'.repeat(64),
              timestamp: '0x67700000',
              gasLimit: '0x8583b00',
              gasUsed: '0x100000',
              baseFeePerGas: '0x3b9aca00',
              transactions: [],
            },
          };
        }
        return { jsonrpc: '2.0', id: rpc.id, result: '0x38' };
      };
      const out = Array.isArray(parsed) ? parsed.map(handleOne) : handleOne(parsed);
      return {
        statusCode: 200,
        statusMessage: 'OK',
        headers: { 'content-type': 'application/json' },
        body: new TextEncoder().encode(JSON.stringify(out)),
      };
    }),
  };
}

describe('Sieve Fail-Closed Nym × BNB Privacy Transport', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('classifies BNB Chain RPCs and crypto oracles as protected privacy targets', () => {
    expect(isProtectedPrivacyTarget('https://bsc-dataseed.bnbchain.org')).toBe(true);
    expect(isProtectedPrivacyTarget('https://opbnb-mainnet-rpc.bnbchain.org')).toBe(true);
    expect(isProtectedPrivacyTarget('https://api.coingecko.com/api/v3/simple/price')).toBe(true);
    expect(isProtectedPrivacyTarget('https://validator.nymtech.net/api/v1/mixnodes')).toBe(false);
  });

  it('hard-blocks BNB RPC calls when mixnet is disconnected (strict fail-closed)', async () => {
    const events: ConduitEvent[] = [];
    const backend = createMockNymBackend();
    const transport = new SieveTransportManager({ onEvent: (e) => events.push(e) }, backend);

    await expect(fetchBnbNetworkHead(transport, 'bsc-mainnet')).rejects.toThrow(
      FailClosedBlockError
    );
    expect(backend.mixGetUrl).not.toHaveBeenCalled();
    expect(events.length).toBeGreaterThan(0);
    expect(events[0].outcome).toBe('fail-closed-blocked');
  });

  it('blocks unauthorized direct globalThis.fetch() leaks to BNB RPC and CoinGecko', async () => {
    const events: ConduitEvent[] = [];
    const transport = new SieveTransportManager({ onEvent: (e) => events.push(e) });
    globalThis.fetch = vi.fn(async () => new Response('ok', { status: 200 }));

    transport.installGlobalFetchGuard();
    await expect(globalThis.fetch('https://bsc-dataseed.bnbchain.org')).rejects.toThrow(
      FailClosedBlockError
    );
    await expect(
      globalThis.fetch('https://api.coingecko.com/api/v3/simple/price?ids=binancecoin&vs_currencies=usd')
    ).rejects.toThrow(FailClosedBlockError);

    expect(events.filter((e) => e.outcome === 'fail-closed-blocked').length).toBe(2);
    transport.removeGlobalFetchGuard();
  });

  it('routes real ethers v6 BNB Chain RPC queries through mixGetUrl once connected', async () => {
    const events: ConduitEvent[] = [];
    const backend = createMockNymBackend();
    const transport = new SieveTransportManager({ onEvent: (e) => events.push(e) }, backend);

    await transport.connect();
    const head = await fetchBnbNetworkHead(transport, 'bsc-mainnet');

    expect(head.chainId).toBe(56);
    expect(head.blockNumber).toBe(0x2d4e1f0);
    expect(Number(head.gasPriceGwei)).toBeGreaterThan(0);
    expect(backend.mixGetUrl).toHaveBeenCalled();
    expect(events.every((e) => e.outcome === 'mixnet-sealed')).toBe(true);
  });

  it('signs EIP-155 BNB transactions offline with zero network calls and blocks broadcast when offline', async () => {
    const backend = createMockNymBackend();
    const transport = new SieveTransportManager({}, backend);

    const signed = await buildOfflineSignedBnbTx({
      transport,
      networkId: 'bsc-testnet',
      toAddress: '0x000000000000000000000000000000000000dEaD',
      valueBnb: '0.001',
      gasPriceGwei: '1',
      nonce: 0,
      broadcast: false,
    });
    expect(signed.rawSignedTx.startsWith('0x')).toBe(true);
    expect(signed.chainId).toBe(97);
    expect(signed.broadcasted).toBe(false);
    expect(backend.mixGetUrl).not.toHaveBeenCalled();

    await expect(
      buildOfflineSignedBnbTx({
        transport,
        networkId: 'bsc-testnet',
        toAddress: '0x000000000000000000000000000000000000dEaD',
        valueBnb: '0.001',
        gasPriceGwei: '1',
        nonce: 0,
        broadcast: true,
      })
    ).rejects.toThrow(FailClosedBlockError);
  });

  it('generates SHA-256 verifiable routing proof receipts and safely escapes CSV cells', async () => {
    const events: ConduitEvent[] = [
      {
        id: 'evt_1',
        timestamp: '2026-12-29T18:00:00.000Z',
        category: 'rpc',
        targetHost: 'bsc-dataseed.bnbchain.org',
        method: 'eth_blockNumber',
        networkId: 'bsc-mainnet',
        outcome: 'mixnet-sealed',
        latencyMs: 642,
        summary: '=HYPERLINK("evil","click") "quoted"',
      },
    ];

    const receipt = await buildRoutingProofReceipt({
      mixnetConnected: true,
      globalFetchGuardActive: true,
      networkRequesterMode: 'smolmix-wasm-ipr-auto',
      ipProof: {
        clearnetIp: '203.0.113.10',
        mixnetExitIp: '198.51.100.42',
        checkedAt: '2026-12-29T18:00:00.000Z',
        ipMaskedVerified: true,
      },
      events,
    });

    expect(receipt.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(receipt.totals.mixnetSealedCalls).toBe(1);
    expect(escapeCsvCell('=1+1')).toBe('"\'=1+1"');
    const csv = exportEventsToCsv(events);
    expect(csv).toContain('"\'=HYPERLINK(""evil"",""click"") ""quoted"""');
  });

  it('builds RFC 1928 SOCKS5h ATYP 0x03 domain frames and fails closed when proxy is offline', async () => {
    const frame = buildSocks5hConnectFrame('bsc-dataseed.bnbchain.org', 443);
    expect(frame[0]).toBe(0x05); // SOCKS5
    expect(frame[1]).toBe(0x01); // CONNECT
    expect(frame[3]).toBe(0x03); // ATYP DOMAINNAME (zero local DNS leak)
    expect(frame[4]).toBe('bsc-dataseed.bnbchain.org'.length);
    expect(frame.readUInt16BE(frame.length - 2)).toBe(443);

    await expect(
      dialViaSocks5h({
        proxyHost: '127.0.0.1',
        proxyPort: 19999,
        targetHost: 'bsc-dataseed.bnbchain.org',
        targetPort: 443,
        timeoutMs: 1500,
      })
    ).rejects.toThrow(FailClosedSocks5Error);
  });
});
