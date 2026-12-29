import { ShieldAlert, ShieldCheck, Lock, Radio, Server, Cpu } from 'lucide-react';
import type { BnbNetworkConfig, MixnetBootstrapStage, MixnetStatus } from '../sdk/types';

interface ConduitStripProps {
  status: MixnetStatus;
  stage: MixnetBootstrapStage;
  statusMessage: string;
  network: BnbNetworkConfig;
  globalGuardActive: boolean;
  isTransmitting: boolean;
  lastOutcome: 'idle' | 'sealed' | 'blocked';
}

const STAGE_STEPS: { key: MixnetBootstrapStage; label: string }[] = [
  { key: 'loading-wasm', label: '1. Load WASM' },
  { key: 'fetching-topology', label: '2. Fetch Topology' },
  { key: 'establishing-gateway', label: '3. Sphinx Handshake' },
  { key: 'ready', label: '4. Sealed' },
];

export function ConduitStrip({
  status,
  stage,
  statusMessage,
  network,
  globalGuardActive,
  isTransmitting,
  lastOutcome,
}: ConduitStripProps) {
  const isConnected = status === 'connected';
  const isConnecting = status === 'connecting';
  const currentStageIdx = STAGE_STEPS.findIndex((s) => s.key === stage);

  return (
    <section
      aria-label="Sphinx mixnet conduit status"
      className="rounded-lg border border-[var(--sieve-border)] bg-[var(--sieve-surface)] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--sieve-border)]">
        <div className="flex items-center gap-2.5">
          <span
            className={`inline-block h-2.5 w-2.5 rounded-full ${
              isConnected
                ? 'bg-[var(--sieve-sage)]'
                : isConnecting
                  ? 'bg-[var(--sieve-amber)]'
                  : 'bg-[var(--sieve-vermilion)]'
            }`}
            aria-hidden="true"
          />
          <span className="text-sm font-semibold tracking-tight text-[var(--sieve-ink)]">
            {isConnected
              ? 'Sphinx 3-Hop Mixnet Conduit Active'
              : isConnecting
                ? 'Establishing Nym Mixnet Tunnel'
                : 'Fail-Closed Gate Locked — Clearnet Blocked'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tech">
          <span
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 border ${
              globalGuardActive
                ? 'border-[rgba(91,185,140,0.35)] bg-[var(--sieve-sage-soft)] text-[var(--sieve-sage)]'
                : 'border-[rgba(217,83,79,0.35)] bg-[var(--sieve-vermilion-soft)] text-[var(--sieve-vermilion)]'
            }`}
          >
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            {globalGuardActive ? 'Egress Guard: ON' : 'Egress Guard: PAUSED'}
          </span>
          <span className="rounded border border-[var(--sieve-border)] bg-[var(--sieve-surface-2)] px-2.5 py-1 text-[var(--sieve-muted)]">
            Chain {network.chainIdDec} · {network.name}
          </span>
        </div>
      </div>

      {/* 5-Stage Conduit Pipeline */}
      <div className="mt-4">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_1.15fr_auto_1fr_auto_1fr_auto_1fr] sm:items-center">
          {/* Stage 1: Local Wallet/Agent */}
          <div className="rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-mono-tech uppercase text-[var(--sieve-muted)]">
              <Cpu className="h-3.5 w-3.5 text-[var(--sieve-amber)]" aria-hidden="true" />
              Origin
            </div>
            <div className="mt-1 text-xs font-medium text-[var(--sieve-ink)]">Wallet / Agent</div>
            <div className="text-[11px] font-mono-tech text-[var(--sieve-muted)]">Local signer</div>
          </div>

          <ConduitWire active={isConnected || lastOutcome === 'blocked'} transmitting={isTransmitting} blocked={lastOutcome === 'blocked' && !isConnected} />

          {/* Stage 2: Fail-Closed Gate */}
          <div
            className={`sieve-transition rounded border px-3 py-2.5 ${
              lastOutcome === 'blocked'
                ? 'animate-gate-latch border-[rgba(217,83,79,0.65)] bg-[var(--sieve-vermilion-soft)]'
                : isConnected
                  ? 'border-[rgba(91,185,140,0.45)] bg-[var(--sieve-sage-soft)]'
                  : 'border-[rgba(217,83,79,0.4)] bg-[var(--sieve-vermilion-soft)]'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-mono-tech uppercase">
              {isConnected ? (
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--sieve-sage)]" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5 text-[var(--sieve-vermilion)]" aria-hidden="true" />
              )}
              <span className={isConnected ? 'text-[var(--sieve-sage)]' : 'text-[var(--sieve-vermilion)]'}>
                Fail-Closed Gate
              </span>
            </div>
            <div className="mt-1 text-xs font-semibold text-[var(--sieve-ink)]">
              {isConnected ? 'Mixnet Verified' : 'Direct Egress Denied'}
            </div>
            <div className="text-[11px] font-mono-tech text-[var(--sieve-muted)]">
              {isConnected ? '0 clearnet fallback' : 'Awaiting Nym tunnel'}
            </div>
          </div>

          <ConduitWire active={isConnected} transmitting={isTransmitting && isConnected} blocked={false} />

          {/* Stage 3: Entry Gateway */}
          <div
            className={`rounded border px-3 py-2.5 ${
              isConnected
                ? 'border-[rgba(229,169,59,0.4)] bg-[var(--sieve-amber-soft)]'
                : 'border-[var(--sieve-border)] bg-[var(--sieve-ground)] opacity-60'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-mono-tech uppercase text-[var(--sieve-muted)]">
              <Radio className="h-3.5 w-3.5 text-[var(--sieve-amber)]" aria-hidden="true" />
              Entry
            </div>
            <div className="mt-1 text-xs font-medium text-[var(--sieve-ink)]">Nym Gateway</div>
            <div className="text-[11px] font-mono-tech text-[var(--sieve-muted)]">
              {isConnected ? 'TLS + WASM' : 'Offline'}
            </div>
          </div>

          <ConduitWire active={isConnected} transmitting={isTransmitting && isConnected} blocked={false} />

          {/* Stage 4: 3-Hop Sphinx Mixnet */}
          <div
            className={`rounded border px-3 py-2.5 ${
              isConnected
                ? 'border-[rgba(229,169,59,0.45)] bg-[var(--sieve-amber-soft)]'
                : 'border-[var(--sieve-border)] bg-[var(--sieve-ground)] opacity-60'
            }`}
          >
            <div className="text-[11px] font-mono-tech uppercase text-[var(--sieve-amber)]">
              3-Hop Sphinx
            </div>
            <div className="mt-1 text-xs font-medium text-[var(--sieve-ink)]">Mixnet Layers</div>
            <div className="text-[11px] font-mono-tech text-[var(--sieve-muted)]">
              {isConnected ? 'Onion + timing mix' : 'Unlinked'}
            </div>
          </div>

          <ConduitWire active={isConnected} transmitting={isTransmitting && isConnected} blocked={false} />

          {/* Stage 5: Exit -> BNB RPC */}
          <div
            className={`rounded border px-3 py-2.5 ${
              isConnected
                ? 'border-[var(--sieve-border-strong)] bg-[var(--sieve-ground)]'
                : 'border-[var(--sieve-border)] bg-[var(--sieve-ground)] opacity-60'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-mono-tech uppercase text-[var(--sieve-muted)]">
              <Server className="h-3.5 w-3.5 text-[var(--sieve-sage)]" aria-hidden="true" />
              Exit → RPC
            </div>
            <div className="mt-1 truncate text-xs font-medium text-[var(--sieve-ink)]">
              {network.name}
            </div>
            <div className="truncate text-[11px] font-mono-tech text-[var(--sieve-muted)]">
              IP hidden from RPC
            </div>
          </div>
        </div>
      </div>

      {/* Explicit step progress when connecting, or concise status message */}
      {isConnecting ? (
        <div className="mt-4 rounded border border-[rgba(229,169,59,0.3)] bg-[var(--sieve-ground)] p-3">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tech">
            {STAGE_STEPS.map((s, idx) => {
              const done = currentStageIdx > idx;
              const active = currentStageIdx === idx;
              return (
                <span
                  key={s.key}
                  className={`rounded px-2 py-0.5 ${
                    done
                      ? 'bg-[var(--sieve-sage-soft)] text-[var(--sieve-sage)]'
                      : active
                        ? 'bg-[var(--sieve-amber-soft)] text-[var(--sieve-amber)]'
                        : 'text-[var(--sieve-muted)]'
                  }`}
                >
                  {s.label}
                </span>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-[var(--sieve-muted)]">{statusMessage}</p>
        </div>
      ) : (
        <p className="mt-3 text-xs text-[var(--sieve-muted)]">{statusMessage}</p>
      )}
    </section>
  );
}

function ConduitWire({
  active,
  transmitting,
  blocked,
}: {
  active: boolean;
  transmitting: boolean;
  blocked: boolean;
}) {
  return (
    <div
      className="relative mx-auto h-3 w-[2px] overflow-hidden rounded-full bg-[var(--sieve-border-strong)] sm:mx-0 sm:h-[2px] sm:w-7"
      aria-hidden="true"
    >
      {blocked ? (
        <div className="h-full w-full bg-[var(--sieve-vermilion)]" />
      ) : active ? (
        <>
          <div className="h-full w-full bg-[rgba(229,169,59,0.45)]" />
          {transmitting && (
            <div className="animate-sphinx-pulse absolute inset-y-0 left-0 w-3 rounded-full bg-[var(--sieve-amber)]" />
          )}
        </>
      ) : null}
    </div>
  );
}
