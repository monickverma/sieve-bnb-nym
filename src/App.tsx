import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  Code2,
  Copy,
  Check,
  Eye,
  KeyRound,
  Lock,
  Maximize2,
  Minimize2,
  Plug,
  PlugZap,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Unlock,
} from 'lucide-react';
import {
  BNB_NETWORKS,
  type AgentStepResult,
  type BnbNetworkId,
  type ConduitEvent,
  type IpComparisonSnapshot,
  type MixnetBootstrapStage,
  type MixnetStatus,
} from './sdk/types';
import { FailClosedBlockError, SieveTransportManager } from './sdk/failClosedTransport';
import {
  buildOfflineSignedBnbTx,
  fetchBnbNetworkHead,
  fetchMixnetExitIp,
  inspectBnbWalletPrivately,
  quotePancakeSwapPrivately,
  type NetworkHeadSnapshot,
  type OfflineSignedTxResult,
  type PancakeQuoteSnapshot,
  type WalletAuditSnapshot,
} from './sdk/bnbMixnetProvider';
import { AGENT_WORKFLOWS, runAgentWorkflow, type AgentWorkflowId } from './sdk/agentShield';
import {
  buildRoutingProofReceipt,
  exportEventsToCsv,
  triggerFileDownload,
} from './sdk/receiptExporter';
import { ConduitStrip } from './components/ConduitStrip';
import { TelemetryLedger } from './components/TelemetryLedger';

const STORAGE_KEY = 'sieve-bnb-nym-events-v1';

type BenchTab = 'rpc' | 'agent' | 'proof';

function loadSavedEvents(): ConduitEvent[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 40) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [networkId, setNetworkId] = useState<BnbNetworkId>('bsc-mainnet');
  const [activeTab, setActiveTab] = useState<BenchTab>('rpc');
  const [focusMode, setFocusMode] = useState(false);

  const [mixnetStatus, setMixnetStatus] = useState<MixnetStatus>('disconnected');
  const [bootstrapStage, setBootstrapStage] = useState<MixnetBootstrapStage>('idle');
  const [statusMessage, setStatusMessage] = useState(
    'Nym mixnet is disconnected. All protected BNB Chain RPC and oracle requests are strictly blocked (fail-closed).'
  );
  const [globalGuardActive, setGlobalGuardActive] = useState(true);
  const [isTransmitting, setIsTransmitting] = useState(false);
  const [lastOutcome, setLastOutcome] = useState<'idle' | 'sealed' | 'blocked'>('idle');

  const [events, setEvents] = useState<ConduitEvent[]>(() => loadSavedEvents());
  const [lastReceiptHash, setLastReceiptHash] = useState<string | null>(null);

  // RPC & Wallet Shield state
  const [walletAddress, setWalletAddress] = useState(BNB_NETWORKS['bsc-mainnet'].sampleAddress);
  const [headSnapshot, setHeadSnapshot] = useState<NetworkHeadSnapshot | null>(null);
  const [walletSnapshot, setWalletSnapshot] = useState<WalletAuditSnapshot | null>(null);
  const [pancakeQuote, setPancakeQuote] = useState<PancakeQuoteSnapshot | null>(null);
  const [signedTx, setSignedTx] = useState<OfflineSignedTxResult | null>(null);
  const [txRecipient, setTxRecipient] = useState('0x000000000000000000000000000000000000dEaD');
  const [txAmountBnb, setTxAmountBnb] = useState('0.0001');
  const [rpcNotice, setRpcNotice] = useState<{ tone: 'error' | 'info' | 'success'; text: string } | null>(
    null
  );

  // Agent Shield state
  const [runningWorkflow, setRunningWorkflow] = useState<AgentWorkflowId | null>(null);
  const [agentSteps, setAgentSteps] = useState<AgentStepResult[]>([]);
  const [agentSummary, setAgentSummary] = useState<string | null>(null);

  // IP Proof state
  const [ipProof, setIpProof] = useState<IpComparisonSnapshot>({
    clearnetIp: null,
    mixnetExitIp: null,
    checkedAt: null,
    ipMaskedVerified: false,
  });
  const [proofNotice, setProofNotice] = useState<{ tone: 'error' | 'info' | 'success'; text: string } | null>(
    null
  );
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const network = BNB_NETWORKS[networkId];

  const transportRef = useRef<SieveTransportManager | null>(null);
  if (!transportRef.current) {
    transportRef.current = new SieveTransportManager({
      onStatusChange: (status, stage, message) => {
        setMixnetStatus(status);
        setBootstrapStage(stage);
        if (message) setStatusMessage(message);
      },
      onEvent: (event) => {
        setEvents((prev) => {
          const next = [event, ...prev].slice(0, 40);
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          } catch {
            // ignore storage quota
          }
          return next;
        });
        if (event.outcome === 'mixnet-sealed') setLastOutcome('sealed');
        if (event.outcome === 'fail-closed-blocked') setLastOutcome('blocked');
      },
    });
  }

  // Enable Global Clearnet Leak Guard by default on mount
  useEffect(() => {
    const mgr = transportRef.current!;
    mgr.installGlobalFetchGuard();
    setGlobalGuardActive(mgr.isGlobalGuardActive());
    return () => {
      mgr.removeGlobalFetchGuard();
    };
  }, []);

  // Escape exits Focus Mode cleanly without interrupting text inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      setFocusMode(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleNetworkSwitch = (nextId: BnbNetworkId) => {
    setNetworkId(nextId);
    setWalletAddress(BNB_NETWORKS[nextId].sampleAddress);
    setHeadSnapshot(null);
    setWalletSnapshot(null);
    setRpcNotice(null);
  };

  const toggleGlobalGuard = () => {
    const mgr = transportRef.current!;
    if (mgr.isGlobalGuardActive()) {
      mgr.removeGlobalFetchGuard();
    } else {
      mgr.installGlobalFetchGuard();
    }
    setGlobalGuardActive(mgr.isGlobalGuardActive());
  };

  const handleToggleMixnet = async () => {
    const mgr = transportRef.current!;
    setRpcNotice(null);
    setProofNotice(null);

    if (mixnetStatus === 'connected') {
      await mgr.disconnect();
      return;
    }

    try {
      await mgr.connect();
    } catch {
      // Status message is already set cleanly by transport callback
    }
  };

  const runWithTransmission = async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    setIsTransmitting(true);
    try {
      return await fn();
    } finally {
      setIsTransmitting(false);
    }
  };

  const handleQueryHead = async () => {
    setRpcNotice(null);
    await runWithTransmission(async () => {
      try {
        const res = await fetchBnbNetworkHead(transportRef.current!, networkId);
        setHeadSnapshot(res);
        setRpcNotice({
          tone: 'success',
          text: `Sealed block #${res.blockNumber.toLocaleString()} on ${network.name} via Nym mixnet.`,
        });
      } catch (err) {
        if (err instanceof FailClosedBlockError) {
          setRpcNotice({
            tone: 'error',
            text: 'Blocked by Fail-Closed Gate: connect the Nym Mixnet first so your IP never touches the BNB RPC node.',
          });
        } else {
          setRpcNotice({
            tone: 'error',
            text: err instanceof Error ? err.message : 'Unable to reach BNB Chain RPC through Nym.',
          });
        }
      }
    });
  };

  const handleInspectWallet = async () => {
    setRpcNotice(null);
    await runWithTransmission(async () => {
      try {
        const snap = await inspectBnbWalletPrivately(
          transportRef.current!,
          networkId,
          walletAddress.trim()
        );
        setWalletSnapshot(snap);
        setRpcNotice({
          tone: 'success',
          text: `Wallet balance and nonce fetched privately over Nym (${snap.nativeBalance} ${snap.nativeSymbol}).`,
        });
      } catch (err) {
        if (err instanceof FailClosedBlockError) {
          setRpcNotice({
            tone: 'error',
            text: 'Blocked by Fail-Closed Gate: wallet lookup refused while Nym Mixnet is offline.',
          });
        } else {
          setRpcNotice({
            tone: 'error',
            text: err instanceof Error ? err.message : 'Wallet lookup failed inside the mixnet.',
          });
        }
      }
    });
  };

  const handlePancakeQuote = async () => {
    setRpcNotice(null);
    await runWithTransmission(async () => {
      try {
        const quote = await quotePancakeSwapPrivately(transportRef.current!, '1');
        setPancakeQuote(quote);
        setRpcNotice({
          tone: 'success',
          text: `PancakeSwap V2 quote sealed: 1 BNB ≈ ${quote.expectedUsdt} USDT.`,
        });
      } catch (err) {
        if (err instanceof FailClosedBlockError) {
          setRpcNotice({
            tone: 'error',
            text: 'Blocked by Fail-Closed Gate: DEX quote refused while Nym Mixnet is offline.',
          });
        } else {
          setRpcNotice({
            tone: 'error',
            text: err instanceof Error ? err.message : 'PancakeSwap quote failed.',
          });
        }
      }
    });
  };

  const handleSignOffline = async (broadcast: boolean) => {
    setRpcNotice(null);
    await runWithTransmission(async () => {
      try {
        const res = await buildOfflineSignedBnbTx({
          transport: transportRef.current!,
          networkId,
          toAddress: txRecipient.trim(),
          valueBnb: txAmountBnb,
          gasPriceGwei: headSnapshot?.gasPriceGwei || '1',
          nonce: 0,
          broadcast,
        });
        setSignedTx(res);
        setRpcNotice({
          tone: 'success',
          text: broadcast
            ? 'Signed transaction broadcast strictly through Nym mixnet.'
            : 'EIP-155 BNB transaction signed 100% locally in memory (0 network packets sent).',
        });
      } catch (err) {
        if (err instanceof FailClosedBlockError) {
          setRpcNotice({
            tone: 'error',
            text: 'Blocked by Fail-Closed Gate: raw transaction broadcast requires an active Nym Mixnet tunnel.',
          });
        } else {
          setRpcNotice({
            tone: 'error',
            text:
              err instanceof Error
                ? err.message
                : 'Transaction signing or broadcast did not complete.',
          });
        }
      }
    });
  };

  const handleRunAgent = async (workflowId: AgentWorkflowId) => {
    setRunningWorkflow(workflowId);
    setAgentSummary(null);
    await runWithTransmission(async () => {
      const result = await runAgentWorkflow({
        workflowId,
        transport: transportRef.current!,
        networkId,
        walletAddress: walletAddress.trim() || network.sampleAddress,
        onProgress: (steps) => setAgentSteps(steps),
      });
      setAgentSummary(result.summary);
    });
    setRunningWorkflow(null);
  };

  const handleCheckExitIp = async () => {
    setProofNotice(null);
    await runWithTransmission(async () => {
      try {
        const exitIp = await fetchMixnetExitIp(transportRef.current!);
        setIpProof((prev) => ({
          ...prev,
          mixnetExitIp: exitIp,
          checkedAt: new Date().toISOString(),
          ipMaskedVerified: Boolean(prev.clearnetIp && prev.clearnetIp !== exitIp),
        }));
        setProofNotice({
          tone: 'success',
          text: `Nym exit IP confirmed: ${exitIp}. BNB Chain RPC nodes see this exit node, not your origin IP.`,
        });
      } catch (err) {
        if (err instanceof FailClosedBlockError) {
          setProofNotice({
            tone: 'error',
            text: 'Connect the Nym Mixnet first to inspect your Nym exit node IP.',
          });
        } else {
          setProofNotice({
            tone: 'error',
            text: err instanceof Error ? err.message : 'Could not fetch exit IP through Nym.',
          });
        }
      }
    });
  };

  const handleCheckBaselineIp = async () => {
    setProofNotice(null);
    await runWithTransmission(async () => {
      try {
        const clearIp = await transportRef.current!.explicitClearnetIpProbe();
        setIpProof((prev) => ({
          ...prev,
          clearnetIp: clearIp,
          checkedAt: new Date().toISOString(),
          ipMaskedVerified: Boolean(prev.mixnetExitIp && prev.mixnetExitIp !== clearIp),
        }));
        setProofNotice({
          tone: 'info',
          text: `Explicit baseline direct IP: ${clearIp}. Compare against your Nym Exit IP to verify masking.`,
        });
      } catch (err) {
        setProofNotice({
          tone: 'error',
          text: err instanceof Error ? err.message : 'Baseline IP check failed.',
        });
      }
    });
  };

  const handleTriggerLeakAttempt = async () => {
    setProofNotice(null);
    try {
      await globalThis.fetch(network.rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
      });
      setProofNotice({
        tone: 'error',
        text: 'Egress Guard was paused—direct clearnet request succeeded. Re-enable Egress Guard to block leaks.',
      });
    } catch (err) {
      if (err instanceof FailClosedBlockError) {
        setProofNotice({
          tone: 'success',
          text: `Leak neutralized: direct fetch() to ${err.targetHost} was blocked before leaving the browser.`,
        });
      } else {
        setProofNotice({
          tone: 'info',
          text: 'Direct clearnet request was blocked before completion.',
        });
      }
    }
  };

  const handleExportJson = async () => {
    const receipt = await buildRoutingProofReceipt({
      mixnetConnected: mixnetStatus === 'connected',
      globalFetchGuardActive: globalGuardActive,
      networkRequesterMode: 'smolmix-wasm-ipr-auto',
      ipProof,
      events,
    });
    setLastReceiptHash(receipt.sha256);
    triggerFileDownload(
      `sieve-bnb-nym-proof-${Date.now()}.json`,
      JSON.stringify(receipt, null, 2),
      'application/json'
    );
  };

  const handleExportCsv = () => {
    const csv = exportEventsToCsv(events);
    triggerFileDownload(`sieve-bnb-nym-telemetry-${Date.now()}.csv`, csv, 'text/csv;charset=utf-8');
  };

  const handleClearEvents = () => {
    setEvents([]);
    setLastReceiptHash(null);
    setLastOutcome('idle');
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const socks5Command = useMemo(
    () => `npm run cli:socks5 -- --proxy=127.0.0.1:1080 --rpc=${network.rpcUrl} --method=eth_blockNumber`,
    [network.rpcUrl]
  );

  const dropInSdkSnippet = useMemo(
    () =>
      `import { SieveTransportManager } from './sdk/failClosedTransport';
import { createSieveBnbProvider } from './sdk/bnbMixnetProvider';

const sieve = new SieveTransportManager();
sieve.installGlobalFetchGuard(); // blocks direct BNB RPC & oracle leaks
await sieve.connect();           // 3-hop Nym Sphinx WASM tunnel

const provider = createSieveBnbProvider(sieve, '${networkId}');
const block = await provider.getBlockNumber(); // fails closed if offline`,
    [networkId]
  );

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(dropInSdkSnippet);
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 2000);
    } catch {
      setProofNotice({
        tone: 'info',
        text: 'Clipboard unavailable in this browser context—select and copy the snippet directly.',
      });
    }
  };

  return (
    <div className="min-h-screen bg-[var(--sieve-ground)] text-[var(--sieve-ink)]">
      {/* Instrument Top Bar */}
      <header className="border-b border-[var(--sieve-border)] bg-[var(--sieve-surface)]">
        <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded border border-[rgba(229,169,59,0.45)] bg-[var(--sieve-amber-soft)]">
              <Shield className="h-4.5 w-4.5 text-[var(--sieve-amber)]" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-[var(--sieve-ink)]">SIEVE</h1>
                <span className="rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] px-1.5 py-0.5 font-mono-tech text-[10px] text-[var(--sieve-amber)]">
                  BNB × NYM
                </span>
              </div>
              {!focusMode && (
                <p className="text-xs text-[var(--sieve-muted)]">
                  Fail-Closed Mixnet RPC &amp; Agent Shield
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Network switcher */}
            <label className="sr-only" htmlFor="bnb-network-select">
              Select BNB Chain Network
            </label>
            <select
              id="bnb-network-select"
              value={networkId}
              onChange={(e) => handleNetworkSwitch(e.target.value as BnbNetworkId)}
              className="min-h-[44px] rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] px-3 py-2 text-xs font-medium text-[var(--sieve-ink)]"
            >
              {Object.values(BNB_NETWORKS).map((net) => (
                <option key={net.id} value={net.id}>
                  {net.name} ({net.chainIdDec})
                </option>
              ))}
            </select>

            {/* Egress Guard toggle */}
            <button
              type="button"
              onClick={toggleGlobalGuard}
              className={`sieve-transition inline-flex min-h-[44px] items-center gap-1.5 rounded border px-3 py-2 text-xs font-medium active:scale-[0.98] ${
                globalGuardActive
                  ? 'border-[rgba(91,185,140,0.45)] bg-[var(--sieve-sage-soft)] text-[var(--sieve-sage)]'
                  : 'border-[rgba(217,83,79,0.45)] bg-[var(--sieve-vermilion-soft)] text-[var(--sieve-vermilion)]'
              }`}
            >
              {globalGuardActive ? (
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {globalGuardActive ? 'Leak Guard Locked' : 'Leak Guard Paused'}
              </span>
              <span className="sm:hidden">{globalGuardActive ? 'Guard On' : 'Guard Off'}</span>
            </button>

            {/* Connect / Disconnect Nym Mixnet */}
            <button
              type="button"
              onClick={handleToggleMixnet}
              disabled={mixnetStatus === 'connecting'}
              className={`sieve-transition inline-flex min-h-[44px] items-center gap-2 rounded px-4 py-2 text-xs font-semibold active:scale-[0.98] disabled:opacity-60 ${
                mixnetStatus === 'connected'
                  ? 'border border-[var(--sieve-border-strong)] bg-[var(--sieve-surface-2)] text-[var(--sieve-ink)] hover:border-[var(--sieve-vermilion)]'
                  : 'bg-[var(--sieve-amber)] text-[#111210] hover:bg-[#efc05f]'
              }`}
            >
              {mixnetStatus === 'connected' ? (
                <>
                  <PlugZap className="h-4 w-4 text-[var(--sieve-sage)]" aria-hidden="true" />
                  Disconnect Mixnet
                </>
              ) : mixnetStatus === 'connecting' ? (
                <>
                  <Activity className="h-4 w-4 animate-pulse" aria-hidden="true" />
                  Connecting…
                </>
              ) : (
                <>
                  <Plug className="h-4 w-4" aria-hidden="true" />
                  Connect Nym Mixnet
                </>
              )}
            </button>

            {/* Focus Mode button */}
            <button
              type="button"
              onClick={() => setFocusMode((f) => !f)}
              aria-label={focusMode ? 'Exit focus mode' : 'Enter focus mode'}
              title={focusMode ? 'Exit focus mode (Esc)' : 'Focus workbench'}
              className="sieve-transition inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] text-[var(--sieve-muted)] hover:border-[var(--sieve-border-strong)] hover:text-[var(--sieve-ink)]"
            >
              {focusMode ? (
                <Minimize2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main
        id="main-workbench"
        className="mx-auto max-w-[1380px] space-y-5 px-4 py-5 sm:px-6 sm:py-6"
      >
        {/* Signature 5-Stage Sphinx Conduit */}
        <ConduitStrip
          status={mixnetStatus}
          stage={bootstrapStage}
          statusMessage={statusMessage}
          network={network}
          globalGuardActive={globalGuardActive}
          isTransmitting={isTransmitting}
          lastOutcome={lastOutcome}
        />

        {/* Primary Split Workbench */}
        <div
          className={`grid gap-5 ${
            focusMode ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-[1.35fr_0.9fr]'
          }`}
        >
          {/* Left: Active Control Bench */}
          <section className="rounded-lg border border-[var(--sieve-border)] bg-[var(--sieve-surface)]">
            {/* Bench Tabs */}
            <div
              role="tablist"
              aria-label="Sieve workbench sections"
              className="flex flex-wrap gap-1 border-b border-[var(--sieve-border)] px-3 pt-3"
            >
              {(
                [
                  { id: 'rpc', label: 'RPC & Wallet Shield', icon: ShieldCheck },
                  { id: 'agent', label: 'Onchain Agent Shield', icon: Bot },
                  { id: 'proof', label: 'IP Proof & CLI', icon: Eye },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    type="button"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`sieve-transition inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-t border-b-2 px-3.5 py-2 text-xs font-semibold sm:w-auto sm:justify-start ${
                      active
                        ? 'border-[var(--sieve-amber)] bg-[var(--sieve-ground)] text-[var(--sieve-ink)]'
                        : 'border-transparent text-[var(--sieve-muted)] hover:text-[var(--sieve-ink)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* TAB 1: RPC & WALLET SHIELD */}
            {activeTab === 'rpc' && (
              <div className="space-y-6 p-4 sm:p-5">
                {rpcNotice && (
                  <div
                    role="status"
                    className={`rounded border px-3.5 py-2.5 text-xs leading-relaxed ${
                      rpcNotice.tone === 'error'
                        ? 'border-[rgba(217,83,79,0.45)] bg-[var(--sieve-vermilion-soft)] text-[#f6c4c2]'
                        : rpcNotice.tone === 'success'
                          ? 'border-[rgba(91,185,140,0.45)] bg-[var(--sieve-sage-soft)] text-[#c6ecd9]'
                          : 'border-[var(--sieve-border-strong)] bg-[var(--sieve-ground)] text-[var(--sieve-ink)]'
                    }`}
                  >
                    {rpcNotice.text}
                  </div>
                )}

                {/* 1. Chain Head & PancakeSwap V2 Private Queries */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-[var(--sieve-ink)]">
                        1. Sealed BNB JSON-RPC Queries
                      </h2>
                      <p className="mt-0.5 text-xs text-[var(--sieve-muted)]">
                        Uses <code className="font-mono-tech text-[var(--sieve-amber)]">ethers v6</code>{' '}
                        bound to <code className="font-mono-tech">@nymproject/mix-fetch</code>.
                        Refuses to run when mixnet is disconnected.
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={handleQueryHead}
                      disabled={isTransmitting}
                      className="sieve-transition min-h-[44px] rounded border border-[var(--sieve-border-strong)] bg-[var(--sieve-ground)] px-4 py-2 text-xs font-semibold text-[var(--sieve-ink)] hover:border-[var(--sieve-amber)] active:scale-[0.98] disabled:opacity-50"
                    >
                      Query Block Head &amp; Gas
                    </button>
                    <button
                      type="button"
                      onClick={handlePancakeQuote}
                      disabled={isTransmitting}
                      className="sieve-transition min-h-[44px] rounded border border-[var(--sieve-border-strong)] bg-[var(--sieve-ground)] px-4 py-2 text-xs font-semibold text-[var(--sieve-ink)] hover:border-[var(--sieve-amber)] active:scale-[0.98] disabled:opacity-50"
                    >
                      Quote 1 BNB → USDT (PancakeSwap V2)
                    </button>
                  </div>

                  {(headSnapshot || pancakeQuote) && (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      {headSnapshot && (
                        <div className="rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] p-3.5">
                          <div className="text-[11px] font-mono-tech uppercase text-[var(--sieve-muted)]">
                            {BNB_NETWORKS[headSnapshot.networkId].name} Head
                          </div>
                          <div className="mt-1 font-mono-tech text-lg font-semibold text-[var(--sieve-amber)]">
                            #{headSnapshot.blockNumber.toLocaleString()}
                          </div>
                          <div className="mt-1 font-mono-tech text-xs text-[var(--sieve-muted)]">
                            Gas: {headSnapshot.gasPriceGwei} Gwei · Chain {headSnapshot.chainId}
                          </div>
                        </div>
                      )}
                      {pancakeQuote && (
                        <div className="rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] p-3.5">
                          <div className="text-[11px] font-mono-tech uppercase text-[var(--sieve-muted)]">
                            PancakeSwap V2 Onchain Quote
                          </div>
                          <div className="mt-1 font-mono-tech text-lg font-semibold text-[var(--sieve-sage)]">
                            {pancakeQuote.expectedUsdt} USDT
                          </div>
                          <div className="mt-1 font-mono-tech text-xs text-[var(--sieve-muted)]">
                            For {pancakeQuote.amountInBnb} BNB · Zero IP linkage
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 2. Private Wallet Balance & BEP-20 Inspector */}
                <div className="border-t border-[var(--sieve-border)] pt-5">
                  <h2 className="text-sm font-semibold text-[var(--sieve-ink)]">
                    2. Private Wallet Balance &amp; BEP-20 Inspection
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--sieve-muted)]">
                    Inspect any BNB address without revealing your IP-to-address link to RPC nodes.
                  </p>

                  <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
                    <label className="sr-only" htmlFor="wallet-address-input">
                      BNB Chain wallet address
                    </label>
                    <input
                      id="wallet-address-input"
                      type="text"
                      value={walletAddress}
                      onChange={(e) => setWalletAddress(e.target.value)}
                      placeholder="0x..."
                      className="min-h-[44px] flex-1 rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] px-3 py-2 font-mono-tech text-xs text-[var(--sieve-ink)] placeholder:text-[var(--sieve-muted)]"
                    />
                    <button
                      type="button"
                      onClick={handleInspectWallet}
                      disabled={isTransmitting}
                      className="sieve-transition min-h-[44px] shrink-0 rounded bg-[var(--sieve-surface-2)] border border-[var(--sieve-border-strong)] px-4 py-2 text-xs font-semibold text-[var(--sieve-ink)] hover:border-[var(--sieve-amber)] active:scale-[0.98] disabled:opacity-50"
                    >
                      Inspect Privately
                    </button>
                  </div>

                  {walletSnapshot && (
                    <div className="mt-3 rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono-tech text-xs text-[var(--sieve-muted)] break-all">
                          {walletSnapshot.address}
                        </span>
                        <span className="rounded bg-[var(--sieve-sage-soft)] px-2 py-0.5 font-mono-tech text-[10px] text-[var(--sieve-sage)]">
                          SEALED VIA NYM
                        </span>
                      </div>
                      <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
                        <div>
                          <div className="text-[11px] text-[var(--sieve-muted)]">Native Balance</div>
                          <div className="font-mono-tech text-sm font-semibold text-[var(--sieve-ink)]">
                            {walletSnapshot.nativeBalance} {walletSnapshot.nativeSymbol}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[var(--sieve-muted)]">Nonce (Tx Count)</div>
                          <div className="font-mono-tech text-sm font-semibold text-[var(--sieve-ink)]">
                            {walletSnapshot.txCount.toLocaleString()}
                          </div>
                        </div>
                        {walletSnapshot.usdtBalance && (
                          <div>
                            <div className="text-[11px] text-[var(--sieve-muted)]">BEP-20 USDT</div>
                            <div className="font-mono-tech text-sm font-semibold text-[var(--sieve-ink)]">
                              {walletSnapshot.usdtBalance} USDT
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* 3. Local Offline Signing + Mixnet Broadcast */}
                <div className="border-t border-[var(--sieve-border)] pt-5">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-[var(--sieve-amber)]" aria-hidden="true" />
                    <h2 className="text-sm font-semibold text-[var(--sieve-ink)]">
                      3. Offline EIP-155 Signer &amp; Mixnet Broadcast
                    </h2>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--sieve-muted)]">
                    Signs a real BNB Chain transaction with an ephemeral in-memory key (zero network
                    requests). Broadcasting sends <code className="font-mono-tech">eth_sendRawTransaction</code>{' '}
                    strictly through the Nym mixnet.
                  </p>

                  <div className="mt-3 grid gap-2.5 sm:grid-cols-[1fr_120px]">
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--sieve-muted)]" htmlFor="tx-to-input">
                        Recipient (0x)
                      </label>
                      <input
                        id="tx-to-input"
                        type="text"
                        value={txRecipient}
                        onChange={(e) => setTxRecipient(e.target.value)}
                        className="min-h-[44px] w-full rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] px-3 py-2 font-mono-tech text-xs text-[var(--sieve-ink)]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--sieve-muted)]" htmlFor="tx-amt-input">
                        Amount ({network.symbol})
                      </label>
                      <input
                        id="tx-amt-input"
                        type="text"
                        value={txAmountBnb}
                        onChange={(e) => setTxAmountBnb(e.target.value)}
                        className="min-h-[44px] w-full rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] px-3 py-2 font-mono-tech text-xs text-[var(--sieve-ink)]"
                      />
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleSignOffline(false)}
                      disabled={isTransmitting}
                      className="sieve-transition min-h-[44px] rounded border border-[var(--sieve-border-strong)] bg-[var(--sieve-ground)] px-4 py-2 text-xs font-semibold text-[var(--sieve-ink)] hover:border-[var(--sieve-amber)] active:scale-[0.98]"
                    >
                      Sign Offline (0 Packets)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSignOffline(true)}
                      disabled={isTransmitting}
                      className="sieve-transition min-h-[44px] rounded border border-[rgba(229,169,59,0.45)] bg-[var(--sieve-amber-soft)] px-4 py-2 text-xs font-semibold text-[var(--sieve-amber)] hover:bg-[rgba(229,169,59,0.22)] active:scale-[0.98]"
                    >
                      Test Broadcast via Nym
                    </button>
                  </div>

                  {signedTx && (
                    <div className="mt-3 rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] p-3 font-mono-tech text-[11px] text-[var(--sieve-muted)] space-y-1">
                      <div>
                        Ephemeral From: <span className="text-[var(--sieve-ink)] break-all">{signedTx.fromAddress}</span>
                      </div>
                      <div>
                        Signed Raw Tx: <span className="text-[var(--sieve-amber)] break-all">{signedTx.txHashPreview}</span>
                      </div>
                      <div>
                        Chain {signedTx.chainId} · {signedTx.valueBnb} {network.symbol} ·{' '}
                        {signedTx.broadcasted ? 'Sent via Nym' : 'Held locally (not broadcast)'}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: ONCHAIN AGENT SHIELD */}
            {activeTab === 'agent' && (
              <div className="space-y-5 p-4 sm:p-5">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--sieve-ink)]">
                    Autonomous BNB Agent Workflows
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--sieve-muted)]">
                    Every multi-step agent action routes through Sieve with randomized Sphinx cover
                    jitter. Run the Leak Audit first to verify fail-closed protection before
                    connecting.
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  {AGENT_WORKFLOWS.map((wf) => (
                    <div
                      key={wf.id}
                      className="flex flex-col justify-between rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] p-3.5"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--sieve-ink)]">
                            {wf.title}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-[var(--sieve-muted)]">
                          {wf.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRunAgent(wf.id)}
                        disabled={runningWorkflow !== null}
                        className="sieve-transition mt-4 min-h-[44px] w-full rounded border border-[var(--sieve-border-strong)] bg-[var(--sieve-surface)] px-3 py-2 text-xs font-semibold text-[var(--sieve-ink)] hover:border-[var(--sieve-amber)] active:scale-[0.98] disabled:opacity-50"
                      >
                        {runningWorkflow === wf.id ? 'Running…' : 'Run Workflow'}
                      </button>
                    </div>
                  ))}
                </div>

                {/* Live Agent Step Trace */}
                {agentSteps.length > 0 && (
                  <div className="rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] p-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--sieve-muted)]">
                      Execution Trace
                    </h3>
                    <ol className="mt-3 space-y-2.5">
                      {agentSteps.map((step) => (
                        <li
                          key={step.id}
                          className="flex flex-wrap items-start justify-between gap-2 rounded border border-[var(--sieve-border)] bg-[var(--sieve-surface)] px-3 py-2.5 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono-tech text-[10px] font-semibold ${
                                  step.status === 'sealed'
                                    ? 'bg-[var(--sieve-sage-soft)] text-[var(--sieve-sage)]'
                                    : step.status === 'blocked'
                                      ? 'bg-[var(--sieve-vermilion-soft)] text-[var(--sieve-vermilion)]'
                                      : step.status === 'running'
                                        ? 'bg-[var(--sieve-amber-soft)] text-[var(--sieve-amber)]'
                                        : 'bg-[var(--sieve-surface-2)] text-[var(--sieve-muted)]'
                                }`}
                              >
                                {step.status.toUpperCase()}
                              </span>
                              <span className="font-medium text-[var(--sieve-ink)]">{step.label}</span>
                            </div>
                            <p className="mt-1 text-[var(--sieve-muted)]">{step.detail}</p>
                          </div>
                          {typeof step.latencyMs === 'number' && (
                            <span className="font-mono-tech text-[11px] text-[var(--sieve-muted)]">
                              {step.latencyMs} ms
                            </span>
                          )}
                        </li>
                      ))}
                    </ol>
                    {agentSummary && (
                      <p className="mt-3 border-t border-[var(--sieve-border)] pt-3 text-xs text-[var(--sieve-ink)]">
                        {agentSummary}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: IP PROOF & CLI */}
            {activeTab === 'proof' && (
              <div className="space-y-5 p-4 sm:p-5">
                {proofNotice && (
                  <div
                    role="status"
                    className={`rounded border px-3.5 py-2.5 text-xs leading-relaxed ${
                      proofNotice.tone === 'error'
                        ? 'border-[rgba(217,83,79,0.45)] bg-[var(--sieve-vermilion-soft)] text-[#f6c4c2]'
                        : proofNotice.tone === 'success'
                          ? 'border-[rgba(91,185,140,0.45)] bg-[var(--sieve-sage-soft)] text-[#c6ecd9]'
                          : 'border-[var(--sieve-border-strong)] bg-[var(--sieve-ground)] text-[var(--sieve-ink)]'
                    }`}
                  >
                    {proofNotice.text}
                  </div>
                )}

                {/* Side-by-side IP Masking Verification */}
                <div>
                  <h2 className="text-sm font-semibold text-[var(--sieve-ink)]">
                    Side-by-Side IP Masking Proof
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--sieve-muted)]">
                    Verify that the IP seen by external endpoints through Nym differs from your
                    origin IP, and test the live clearnet leak guard.
                  </p>

                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] p-3.5">
                      <div className="text-[11px] font-mono-tech uppercase text-[var(--sieve-sage)]">
                        Nym Mixnet Exit IP
                      </div>
                      <div className="mt-1.5 font-mono-tech text-base font-semibold text-[var(--sieve-ink)]">
                        {ipProof.mixnetExitIp ?? 'Not checked yet'}
                      </div>
                      <button
                        type="button"
                        onClick={handleCheckExitIp}
                        disabled={isTransmitting}
                        className="sieve-transition mt-3 min-h-[44px] w-full rounded border border-[var(--sieve-border-strong)] bg-[var(--sieve-surface)] px-3 py-2 text-xs font-semibold text-[var(--sieve-ink)] hover:border-[var(--sieve-amber)] active:scale-[0.98]"
                      >
                        Fetch Exit IP via Nym
                      </button>
                    </div>

                    <div className="rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] p-3.5">
                      <div className="text-[11px] font-mono-tech uppercase text-[var(--sieve-amber)]">
                        Origin Baseline IP (Opt-In)
                      </div>
                      <div className="mt-1.5 font-mono-tech text-base font-semibold text-[var(--sieve-ink)]">
                        {ipProof.clearnetIp ?? 'Not revealed'}
                      </div>
                      <button
                        type="button"
                        onClick={handleCheckBaselineIp}
                        disabled={isTransmitting}
                        className="sieve-transition mt-3 min-h-[44px] w-full rounded border border-[var(--sieve-border)] bg-[var(--sieve-surface)] px-3 py-2 text-xs font-medium text-[var(--sieve-muted)] hover:border-[var(--sieve-border-strong)] hover:text-[var(--sieve-ink)] active:scale-[0.98]"
                      >
                        Probe Direct IP (Comparison Only)
                      </button>
                    </div>
                  </div>

                  {ipProof.ipMaskedVerified && (
                    <div className="mt-3 flex items-center gap-2 rounded border border-[rgba(91,185,140,0.45)] bg-[var(--sieve-sage-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--sieve-sage)]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Verified: Nym Exit IP ({ipProof.mixnetExitIp}) masks your direct origin IP (
                      {ipProof.clearnetIp}).
                    </div>
                  )}
                </div>

                {/* Live Clearnet Leak Trigger */}
                <div className="border-t border-[var(--sieve-border)] pt-5">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-[var(--sieve-vermilion)]" aria-hidden="true" />
                    <h2 className="text-sm font-semibold text-[var(--sieve-ink)]">
                      Live Clearnet Leak Trigger
                    </h2>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--sieve-muted)]">
                    Simulates a misbehaving wallet plugin attempting a raw clearnet{' '}
                    <code className="font-mono-tech">fetch()</code> directly to {network.rpcUrl}.
                  </p>
                  <button
                    type="button"
                    onClick={handleTriggerLeakAttempt}
                    className="sieve-transition mt-3 min-h-[44px] rounded border border-[rgba(217,83,79,0.5)] bg-[var(--sieve-vermilion-soft)] px-4 py-2 text-xs font-semibold text-[#f6c4c2] hover:bg-[rgba(217,83,79,0.22)] active:scale-[0.98]"
                  >
                    Attempt Direct RPC Leak (Expect Block)
                  </button>
                </div>

                {/* Headless Node.js RFC 1928 SOCKS5h CLI Adapter */}
                <div className="border-t border-[var(--sieve-border)] pt-5">
                  <div className="flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-[var(--sieve-amber)]" aria-hidden="true" />
                    <h2 className="text-sm font-semibold text-[var(--sieve-ink)]">
                      Headless Agent CLI (RFC 1928 SOCKS5h)
                    </h2>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--sieve-muted)]">
                    For server-side BNB trading bots and agents running alongside{' '}
                    <code className="font-mono-tech">nym-socks5-client</code>. Uses ATYP{' '}
                    <code className="font-mono-tech">0x03</code> remote domain resolution so zero
                    DNS queries leak locally, and exits with code 2 if the proxy is unreachable.
                  </p>
                  <div className="mt-2.5 overflow-x-auto rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] p-3 font-mono-tech text-xs text-[var(--sieve-amber)]">
                    <code>{socks5Command}</code>
                  </div>
                </div>

                {/* Drop-in Developer SDK Integration Snippet */}
                <div className="border-t border-[var(--sieve-border)] pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Code2 className="h-4 w-4 text-[var(--sieve-sage)]" aria-hidden="true" />
                      <h2 className="text-sm font-semibold text-[var(--sieve-ink)]">
                        Drop-In BNB × Nym Fail-Closed SDK
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopySnippet}
                      aria-label="Copy drop-in SDK snippet"
                      className="sieve-transition inline-flex min-h-[38px] items-center gap-1.5 rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] px-3 py-1.5 text-xs font-medium text-[var(--sieve-ink)] hover:border-[var(--sieve-amber)] active:scale-[0.98]"
                    >
                      {copiedSnippet ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[var(--sieve-sage)]" aria-hidden="true" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          Copy SDK Snippet
                        </>
                      )}
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-[var(--sieve-muted)]">
                    Add fail-closed Nym Sphinx routing to any <code className="font-mono-tech">ethers v6</code> BNB Chain wallet or agent in 6 lines.
                  </p>
                  <pre className="mt-2.5 overflow-x-auto rounded border border-[var(--sieve-border)] bg-[var(--sieve-ground)] p-3.5 font-mono-tech text-[11px] leading-relaxed text-[var(--sieve-ink)]">
                    <code>{dropInSdkSnippet}</code>
                  </pre>
                </div>
              </div>
            )}
          </section>

          {/* Right: Live Routing Audit Ledger */}
          {!focusMode && (
            <TelemetryLedger
              events={events}
              onExportJson={handleExportJson}
              onExportCsv={handleExportCsv}
              onClear={handleClearEvents}
              lastReceiptHash={lastReceiptHash}
            />
          )}
        </div>
      </main>
    </div>
  );
}
