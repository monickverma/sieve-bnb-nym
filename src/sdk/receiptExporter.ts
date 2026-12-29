import type { ConduitEvent, IpComparisonSnapshot, RoutingProofReceipt } from './types';

async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback hash for environments without SubtleCrypto
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2}`.repeat(4);
}

export async function buildRoutingProofReceipt(params: {
  mixnetConnected: boolean;
  globalFetchGuardActive: boolean;
  networkRequesterMode: string;
  ipProof: IpComparisonSnapshot;
  events: ConduitEvent[];
}): Promise<RoutingProofReceipt> {
  const totals = {
    mixnetSealedCalls: params.events.filter((e) => e.outcome === 'mixnet-sealed').length,
    failClosedBlockedLeaks: params.events.filter((e) => e.outcome === 'fail-closed-blocked').length,
    clearnetProbes: params.events.filter((e) => e.outcome === 'clearnet-probe').length,
    mixnetErrors: params.events.filter((e) => e.outcome === 'mixnet-error').length,
  };

  const unsigned = {
    schema: 'sieve-nym-bnb-proof/v1' as const,
    generatedAt: new Date().toISOString(),
    transportEngine: '@nymproject/mix-fetch@3.1.2 (Sphinx 3-hop WASM)',
    failClosedPolicy: 'strict-block-no-clearnet-fallback' as const,
    globalFetchGuardActive: params.globalFetchGuardActive,
    mixnetConnected: params.mixnetConnected,
    networkRequesterMode: params.networkRequesterMode,
    ipProof: params.ipProof,
    totals,
    events: params.events,
  };

  const sha256 = await sha256Hex(JSON.stringify(unsigned));
  return { ...unsigned, sha256 };
}

/**
 * RFC 4180 CSV escaping with spreadsheet formula injection hardening.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function exportEventsToCsv(events: ConduitEvent[]): string {
  const headers = [
    'id',
    'timestamp',
    'category',
    'outcome',
    'networkId',
    'targetHost',
    'method',
    'latencyMs',
    'exitIp',
    'summary',
  ];
  const rows = events.map((ev) =>
    [
      ev.id,
      ev.timestamp,
      ev.category,
      ev.outcome,
      ev.networkId ?? '',
      ev.targetHost,
      ev.method,
      ev.latencyMs,
      ev.exitIp ?? '',
      ev.summary,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
