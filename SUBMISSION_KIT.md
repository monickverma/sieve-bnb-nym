# Sieve — HackQuest Submission Kit (BNB Chain Privacy Hackathon)

**Target Track:** Nym Track — *Network Privacy for Wallets, Apps and Agents* (\$10,000 Prize Pool)  
**Submission Deadline:** January 15, 2027 (23:59 UTC)  
**Results Announced:** January 22, 2027

---

## 1. Your 4 Human-Only Steps (10–15 Minutes Total)

1. **Push this folder to a public GitHub repo** (e.g., `sieve-bnb-nym`):
   ```powershell
   cd C:\Users\KIIT\.gemini\antigravity\scratch\sieve-bnb-nym
   git init
   git add .
   git commit -m "feat: Sieve fail-closed Nym mixnet RPC & agent shield for BNB Chain"
   # Create a public repo on github.com and push:
   git branch -M main
   git remote add origin https://github.com/<YOUR_USERNAME>/sieve-bnb-nym.git
   git push -u origin main
   ```
2. **Deploy the live App Website (free, ~60 seconds):**
   - Option A (Vercel CLI): `npx vercel --prod` inside `sieve-bnb-nym`
   - Option B (Cloudflare Pages / Vercel Dashboard): Import your `sieve-bnb-nym` GitHub repo (Build command: `npm run build`, Output directory: `dist`).
3. **Record a 90-second Demo Video & Post the X Intro** (copy-paste scripts below).
4. **Submit on HackQuest** before **Jan 15, 2027 (23:59 UTC)** with all 4 mandatory links:
   - Public GitHub repo URL
   - Live deployed App URL
   - X (Twitter) launch post URL
   - Demo video link (YouTube unlisted/public or Loom)

---

## 2. Copy-Paste HackQuest Fields

**Project Name:**  
`Sieve`

**Tagline:**  
`Fail-closed Nym 3-hop Sphinx mixnet RPC shield, wallet inspector, and onchain agent workbench for BNB Chain.`

**Track Selection:**  
`Nym — Network Privacy for Wallets, Apps and Agents`

**Project Description:**  
Sieve eliminates network-layer IP and metadata leakage for BNB Chain wallets, dApps, and autonomous onchain agents.

Every standard BNB Smart Chain / opBNB RPC call (`eth_getBalance`, `eth_call`, `eth_sendRawTransaction`) and off-chain price lookup leaks a user's origin IP alongside their wallet addresses and trading timing. Worse, typical wrappers silently fall back to clearnet when a proxy drops.

Sieve combines two real Nym transports with hard fail-closed enforcement:
1. **Browser WASM Mixnet (`@nymproject/mix-fetch@3.1.2` + `ethers v6`):** Binds `ethers.FetchRequest.getUrlFunc` directly to Nym's `mixGetUrl` for BSC Mainnet (`56`), BSC Testnet (`97`), and opBNB (`204`). Includes private wallet & BEP-20 inspection, live PancakeSwap V2 on-chain swap quotes, offline EIP-155 transaction signing (0 packets), and multi-step Autonomous BNB Agent workflows with Sphinx cover jitter.
2. **Strict Fail-Closed Gate + Global Egress Guard:** When the Nym tunnel is offline, all BNB RPC and oracle calls throw `FailClosedBlockError` (0 bytes leaked). An active `globalThis.fetch` guard also intercepts and kills unauthorized direct clearnet fetches to BNB RPC and CoinGecko endpoints.
3. **Headless Agent CLI (`cli/socks5-verify.mjs`):** Zero-dependency Node.js RFC 1928 `SOCKS5h` adapter for `nym-socks5-client` using `ATYP 0x03` remote domain resolution (zero local DNS leaks) and exit code `2` fail-closed refusal.
4. **Verifiable Routing Proofs:** Generates SHA-256 signed JSON proof receipts and CSV packet logs, plus side-by-side Nym Exit IP vs. baseline IP verification.

**Tech Stack:**  
`TypeScript`, `React 19`, `Vite`, `@nymproject/mix-fetch (v3.1.2)`, `ethers v6`, `Node.js RFC 1928 SOCKS5h`, `Vitest`, `BNB Smart Chain / BSC Testnet / opBNB`

---

## 3. Ready-to-Post X (Twitter) Intro

> Built **Sieve** for the #BNBChain Privacy Hackathon (@BNBCHAIN × @nymproject)!
>
> Standard BNB wallets & AI agents leak your IP to RPC nodes and price oracles on every call—and silently fail open when proxies drop.
>
> Sieve routes BSC, Testnet & opBNB `ethers v6` JSON-RPC, PancakeSwap V2 quotes, offline-signed txs, and autonomous agent workflows through the **Nym 3-hop Sphinx mixnet** (`@nymproject/mix-fetch`) with:
> - Hard fail-closed blocking (0 bytes leaked when offline)
> - Runtime Clearnet Egress Guard
> - RFC 1928 SOCKS5h headless agent CLI (zero local DNS leaks)
> - SHA-256 verifiable routing proof receipts
>
> Live app: <YOUR_LIVE_URL>  
> Code: <YOUR_GITHUB_URL>

---

## 4. 90-Second Video Pitch Script (Screen Record)

- **0:00–0:15 (Problem + Offline Fail-Closed Proof):**  
  Open live Sieve app (Nym disconnected). Say: *"Every BNB wallet and agent leaks your IP to RPC nodes and oracles. Sieve enforces fail-closed Nym Sphinx routing—watch what happens when I click 'Query Block Head & Gas' while offline."* Click button → point to red `BLOCKED` entry (`0 ms`, zero clearnet leak) in the Routing Audit Ledger.
- **0:15–0:35 (Leak Guard Penetration Test + Offline Signing):**  
  Switch to **Onchain Agent Shield** → click **Fail-Closed Leak Audit** → show all 3 direct clearnet leak attempts (`bsc-dataseed.bnbchain.org`, `api.coingecko.com`, RPC) caught and killed (`0 bytes left browser`). Switch back to **RPC & Wallet Shield** → click **Sign Offline (0 Packets)** to show EIP-155 raw tx signing with zero network activity.
- **0:35–0:65 (Live Nym Mixnet Connection + Sealed BNB RPC & DEX Quote):**  
  Click **Connect Nym Mixnet** (you can trim the ~15–20s WASM handshake or speed it up 3x in edit). Once the 5-Stage Sphinx Conduit turns green (`Sphinx 3-Hop Mixnet Conduit Active`), click **Query Block Head & Gas** and **Quote 1 BNB → USDT (PancakeSwap V2)** → show the live BSC Mainnet block number, gas price, and PancakeSwap quote logged as `SEALED` (`HTTP 200`) in the ledger.
- **0:65–0:90 (IP Proof, SHA-256 Export & SOCKS5h CLI):**  
  Switch to **IP Proof & CLI** → click **Fetch Exit IP via Nym**, click **Proof JSON** to download the SHA-256 receipt, and flash a 3-second terminal clip of `npm run cli:socks5` exiting fail-closed (`FAIL_CLOSED_BLOCKED`, exit code `2`) plus `npm test` passing 7/7 tests.
