# Sieve — Fail-Closed Nym Mixnet RPC & Agent Shield for BNB Chain

**BNB Chain Privacy Hackathon (Nym Track: Network Privacy for Wallets, Apps and Agents)**  
**Live App:** https://sieve-bnb-nym.vercel.app · **Repo:** https://github.com/monickverma/sieve-bnb-nym

Sieve routes BNB Smart Chain (`56`), BSC Testnet (`97`), and opBNB (`204`) JSON-RPC calls, DeFi contract reads, off-chain price oracles, and autonomous agent workflows strictly through the **Nym 3-hop Sphinx mixnet** (`@nymproject/mix-fetch@3.1.2` in the browser and RFC 1928 `SOCKS5h` in Node.js CLI) — with **hard fail-closed enforcement** so zero bytes ever leak over clearnet if the mixnet is unavailable.

---

## Why Sieve?

Even when users take precautions on-chain, standard wallets, dApps, and AI agents leak metadata at the network layer:
- Public BNB RPC nodes (`bsc-dataseed.bnbchain.org`, `opbnb-mainnet-rpc.bnbchain.org`) log your **origin IP address alongside every wallet address** (`eth_getBalance`, `eth_call`, `eth_sendRawTransaction`).
- Off-chain price oracles (`api.coingecko.com`) correlate trading and quote timing with the same IP.
- Most privacy wrappers **fail open** (silently falling back to `window.fetch` on errors), leaking the user's real IP the moment a tunnel drops.

**Sieve solves all three:**
1. **Real Nym 3-Hop Sphinx Transport (`@nymproject/mix-fetch@3.1.2` + `ethers v6`)**: Binds `ethers.FetchRequest.getUrlFunc` directly to `mixGetUrl` inside `SieveTransportManager`.
2. **Strict Fail-Closed Gate + Runtime Egress Guard**:
   - Refuses every BNB Chain RPC and oracle call (`FailClosedBlockError`) when the mixnet is disconnected — zero clearnet fallback.
   - Installs a live `globalThis.fetch` Egress Guard that intercepts and neutralizes unauthorized direct clearnet calls to BNB RPCs and crypto oracles (`0 bytes` leave the browser).
3. **Headless Agent CLI (`cli/socks5-verify.mjs`)**: Zero-dependency Node.js RFC 1928 **SOCKS5h** adapter compatible with `nym-socks5-client` (`127.0.0.1:1080`). Uses `ATYP 0x03` (`DOMAINNAME`) so DNS resolution happens exclusively inside the Nym Network Requester exit node (zero local DNS leaks) and exits with code `2` (`FAIL_CLOSED_BLOCKED`) if the proxy is unreachable.
4. **Verifiable Routing Proof Receipts**: Exports a SHA-256 hashed JSON proof receipt (`sieve-nym-bnb-proof/v1`) and RFC 4180 escaped CSV ledger recording every sealed call, blocked leak, latency, and optional side-by-side IP masking check.

---

## Architecture

```mermaid
flowchart LR
    A[BNB Wallet / Onchain Agent] --> B{Fail-Closed Gate\n+ Global Fetch Guard}
    B -- Mixnet Offline or Clearnet Bypass --> X[BLOCKED\n0 bytes leaked]
    B -- Mixnet Sealed --> C[Nym Entry Gateway\nTLS + smolmix WASM]
    C --> D[3-Hop Sphinx Mixnet\nOnion + Timing Obfuscation]
    D --> E[Nym Exit / IPR]
    E --> F[BNB Chain RPC\nBSC / Testnet / opBNB]
    E --> G[Off-chain Oracles\nCoinGecko / IP Verify]
```

---

## Live Verification Features

- **5-Stage Sphinx Conduit Strip**: Visualizes live packet state across `Origin → Fail-Closed Gate → Entry Gateway → 3-Hop Sphinx → Exit → BNB RPC`, with explicit multi-step bootstrap progress during WASM topology handshake.
- **RPC & Wallet Shield**:
  - Live `eth_blockNumber` + `eth_gasPrice` on BSC Mainnet (`56`), BSC Testnet (`97`), and opBNB (`204`) over Nym.
  - Private wallet balance, nonce, and BEP-20 USDT (`eth_call balanceOf`) inspection.
  - Live PancakeSwap V2 on-chain swap quote (`getAmountsOut` for `1 BNB → USDT`) routed through Nym.
  - **Offline EIP-155 Signer**: Signs real BNB transactions strictly in-memory (`0 packets`) with optional private `eth_sendRawTransaction` broadcast over Nym.
- **Onchain Agent Shield**:
  - **Fail-Closed Leak Audit**: Attempts unauthorized direct `fetch()` calls to `bsc-dataseed.bnbchain.org` and `api.coingecko.com` to prove the Egress Guard blocks every leak.
  - **Confidential Wallet Sentinel**: Multi-step agent workflow (chain head → wallet balance/nonce/USDT → CoinGecko price) with randomized Sphinx cover jitter.
  - **Private DEX vs. Oracle Spread**: Compares live PancakeSwap V2 on-chain quote against off-chain CoinGecko price entirely inside Nym.
- **IP Proof & CLI**: Side-by-side Nym Exit IP vs. opt-in baseline IP verification, live clearnet leak trigger, and SHA-256 proof receipt exporter.

---

## Quickstart

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

### Run Automated Privacy & Fail-Closed Tests

```bash
npm run typecheck
npm test
npm run build
```

### Run Headless RFC 1928 SOCKS5h CLI Verifier

1. **Test fail-closed behavior (without `nym-socks5-client` running — must exit with code `2` and zero clearnet dial):**
```bash
npm run cli:socks5 -- --proxy=127.0.0.1:1080 --rpc=https://bsc-dataseed.bnbchain.org/ --method=eth_blockNumber
```

2. **Test live BNB Chain RPC over `nym-socks5-client`:**
Start your local `nym-socks5-client` on `127.0.0.1:1080`, then run the same command above to receive a SHA-256 verified JSON-RPC receipt with zero local DNS leaks (`ATYP 0x03`).

---

## License

MIT
