import { useState } from 'react';
import { Download, FileJson, Trash2, ChevronLeft, ChevronRight } from 'lucide-react';
import type { ConduitEvent, TransportOutcome } from '../sdk/types';

interface TelemetryLedgerProps {
  events: ConduitEvent[];
  onExportJson: () => void;
  onExportCsv: () => void;
  onClear: () => void;
  lastReceiptHash: string | null;
}

const PAGE_SIZE = 8;

const OUTCOME_BADGES: Record<TransportOutcome, { label: string; cls: string }> = {
  'mixnet-sealed': {
    label: 'SEALED',
    cls: 'border-[rgba(91,185,140,0.4)] bg-[var(--sieve-sage-soft)] text-[var(--sieve-sage)]',
  },
  'fail-closed-blocked': {
    label: 'BLOCKED',
    cls: 'border-[rgba(217,83,79,0.45)] bg-[var(--sieve-vermilion-soft)] text-[var(--sieve-vermilion)]',
  },
  'clearnet-probe': {
    label: 'BASELINE',
    cls: 'border-[rgba(229,169,59,0.45)] bg-[var(--sieve-amber-soft)] text-[var(--sieve-amber)]',
  },
  'mixnet-error': {
    label: 'NO FALLBACK',
    cls: 'border-[var(--sieve-border-strong)] bg-[var(--sieve-surface-2)] text-[var(--sieve-muted)]',
  },
};

export function TelemetryLedger({
  events,
  onExportJson,
  onExportCsv,
  onClear,
  lastReceiptHash,
}: TelemetryLedgerProps) {
  const [filter, setFilter] = useState<'all' | 'mixnet-sealed' | 'fail-closed-blocked'>('all');
  const [page, setPage] = useState(0);

  const filtered =
    filter === 'all' ? events : events.filter((ev) => ev.outcome === filter);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visible = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  const sealedCount = events.filter((e) => e.outcome === 'mixnet-sealed').length;
  const blockedCount = events.filter((e) => e.outcome === 'fail-closed-blocked').length;

  return (
    <aside
      aria-label="Live routing telemetry ledger"
      className="flex flex-col rounded-lg border border-[var(--sieve-border)] bg-[var(--sieve-surface)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--sieve-border)] px-4 py-3.5">
        <div>
          <h2 className="text-sm font-semibold text-[var(--sieve-ink)]">Routing Audit Ledger</h2>
          <p aria-live="polite" className="mt-0.5 text-xs font-mono-tech text-[var(--sieve-muted)]">
            {sealedCount} sealed · {blockedCount} blocked
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onExportJson}
            disabled={events.length === 0}
            aria-label="Export signed JSON routing proof"
            className="sieve-transition inline-flex min-h-[38px] items-center gap-1.5 rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] px-2.5 py-1.5 text-xs font-medium text-[var(--sieve-ink)] hover:border-[var(--sieve-amber)] disabled:opacity-40 active:scale-[0.98]"
          >
            <FileJson className="h-3.5 w-3.5 text-[var(--sieve-amber)]" aria-hidden="true" />
            Proof JSON
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            disabled={events.length === 0}
            aria-label="Export telemetry ledger as CSV"
            className="sieve-transition inline-flex min-h-[38px] items-center gap-1.5 rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] px-2.5 py-1.5 text-xs font-medium text-[var(--sieve-ink)] hover:border-[var(--sieve-border-strong)] disabled:opacity-40 active:scale-[0.98]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            CSV
          </button>
          <button
            type="button"
            onClick={onClear}
            disabled={events.length === 0}
            aria-label="Clear ledger history"
            className="sieve-transition inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] text-[var(--sieve-muted)] hover:border-[var(--sieve-vermilion)] hover:text-[var(--sieve-vermilion)] disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Compact fixed-width filter pills */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--sieve-border)] px-4 py-2.5">
        <div className="inline-flex rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] p-0.5 text-xs">
          {(
            [
              { id: 'all', label: `All (${events.length})` },
              { id: 'mixnet-sealed', label: `Sealed (${sealedCount})` },
              { id: 'fail-closed-blocked', label: `Blocked (${blockedCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilter(tab.id);
                setPage(0);
              }}
              className={`sieve-transition min-h-[34px] rounded px-2.5 py-1 font-medium ${
                filter === tab.id
                  ? 'bg-[var(--sieve-surface-2)] text-[var(--sieve-ink)]'
                  : 'text-[var(--sieve-muted)] hover:text-[var(--sieve-ink)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {lastReceiptHash && (
          <span
            className="text-[11px] font-mono-tech text-[var(--sieve-sage)]"
            title={`Latest exported SHA-256: ${lastReceiptHash}`}
          >
            SHA-256: {lastReceiptHash.slice(0, 12)}…
          </span>
        )}
      </div>

      {/* Paged event list */}
      <div className="flex-1 divide-y divide-[var(--sieve-border)] overflow-x-auto">
        {visible.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="text-sm font-medium text-[var(--sieve-ink)]">No packets recorded yet</p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--sieve-muted)]">
              Run a Fail-Closed Leak Test while offline to verify zero clearnet leaks, or connect
              the Nym Mixnet to seal live BNB Chain RPC calls.
            </p>
          </div>
        ) : (
          visible.map((ev) => {
            const badge = OUTCOME_BADGES[ev.outcome];
            const timeLabel = new Date(ev.timestamp).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            });
            return (
              <div key={ev.id} className="px-4 py-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`shrink-0 rounded border px-1.5 py-0.5 font-mono-tech text-[10px] font-semibold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                    <span className="truncate font-mono-tech font-medium text-[var(--sieve-ink)]">
                      {ev.method}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono-tech text-[11px] text-[var(--sieve-muted)]">
                    {ev.latencyMs > 0 ? `${ev.latencyMs} ms` : '0 ms'} · {timeLabel}
                  </span>
                </div>
                <p className="mt-1.5 text-[var(--sieve-muted)] leading-snug">{ev.summary}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-tech text-[11px] text-[var(--sieve-muted)]">
                  <span>Host: {ev.targetHost}</span>
                  {ev.rawResultPreview && (
                    <span className="truncate text-[var(--sieve-amber)]">
                      Res: {ev.rawResultPreview}
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Pagination */}
      {filtered.length > PAGE_SIZE && (
        <div className="flex items-center justify-between border-t border-[var(--sieve-border)] px-4 py-2.5 text-xs">
          <span className="font-mono-tech text-[var(--sieve-muted)]">
            Page {safePage + 1} of {totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={safePage === 0}
              aria-label="Previous ledger page"
              className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] text-[var(--sieve-ink)] disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={safePage >= totalPages - 1}
              aria-label="Next ledger page"
              className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] text-[var(--sieve-ink)] disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
