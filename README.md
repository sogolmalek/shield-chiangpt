# ⛨ Shield x ChainGPT — Rug Score Everywhere

> Every Solana token you see online, scored by **three independent sources in parallel**.

**Shield** is a Chrome extension that overlays real-time rug pull risk scores on every Solana token across the web. Version 2.0 integrates **ChainGPT's Web3-Specialized LLM** as an additional intelligence layer on top of the existing RugCheck + Solana RPC stack.

---

## What Changed in v2.0 (ChainGPT Integration)

| Source | Role | Weight |
|--------|------|--------|
| RugCheck API | Primary rug detection (unchanged) | 60% |
| Solana RPC | On-chain signals — mint/freeze authority, holder concentration, age (unchanged) | included in RugCheck score |
| **ChainGPT Web3 LLM** | **Second opinion — pattern recognition, additional risk insights, human-readable verdict** | **40%** |

ChainGPT degrades gracefully: if it times out, Shield falls back to 100% RugCheck + RPC with no user-facing error.

### Why ChainGPT as a Layer (not a replacement)

- **Specialized intelligence**: ChainGPT's LLM is fine-tuned on years of Web3 security data — it surfaces risks that rule-based systems miss (social patterns, tokenomics red flags, known exploit archetypes)
- **Ecosystem interoperability**: Shield risk scores become compatible with the AIVM (AI Virtual Machine) and broader ChainGPT ecosystem — Shield acts as a distribution gateway for $CGPT utility
- **Scalability**: ChainGPT handles model updates and new Solana standards (Token-2022 etc.); Shield handles UX and data pipes

---

## How It Works

```
You browse (DEXScreener, Twitter, Jupiter, Telegram)
        ↓
Shield detects Solana token address
        ↓
Three sources fire in parallel:
   ├─ RugCheck API        → safety score + risk flags
   ├─ Solana RPC          → mint/freeze authority, holders, age
   └─ ChainGPT Web3 LLM  → second opinion + verdict + additional insights
        ↓
Scores blended: RugCheck 60% + ChainGPT 40%
        ↓
Badge injected inline:
   🟢 82 SAFE   🟡 51 CAUTION   🔴 14 DANGER
        ↓
Tooltip shows: risks + ChainGPT verdict + source breakdown
        ↓
Score < 30? → 🛑 DANGER flag to background worker
```

---

## Architecture

```
┌─────────────────────────────────────────────────┐
│  Chrome Extension (content.js)                  │
│  • DOM scanner → detect Solana addresses        │
│  • Badge injection with ChainGPT verdict dot    │
│  • Tooltip: risks + ChainGPT verdict            │
│  • Popup: manual scan interface                 │
└──────────────────────┬──────────────────────────┘
                       │
            ┌──────────▼──────────┐
            │  Shield Backend      │
            │  (server.js)         │
            │                      │
            │  fetchRawTokenData() │◄── RugCheck API
            │                      │◄── Solana RPC (4 calls)
            │  fetchChainGPT()     │◄── ChainGPT Web3 LLM
            │                      │
            │  blendScores()       │
            │  60% RC + 40% CGPT  │
            └──────────────────────┘
```

---

## Security Checks

| Check | Source | What It Detects |
|-------|--------|-----------------|
| Mint Authority | Solana RPC | Can team print unlimited tokens? |
| Freeze Authority | Solana RPC | Can team freeze your wallet? |
| LP Lock % | RugCheck | Is liquidity locked or pullable? |
| Top Holder % | Solana RPC | Whale concentration risk |
| Honeypot | RugCheck | Can you actually sell? |
| Liquidity Depth | RugCheck | How much real liquidity? |
| Token Age | Solana RPC | How new is this token? |
| Risk Flags | RugCheck | All named risk categories |
| Pattern Analysis | **ChainGPT** | **Known exploit archetypes, tokenomics red flags** |
| Second Opinion Score | **ChainGPT** | **AI-based 0-100 safety score** |
| Plain-English Verdict | **ChainGPT** | **Retail-friendly 1-sentence summary** |

---

## Revenue Model

- $0.01 USDC per scan via x402 on Solana
- Free tier: 10 scans/day
- Revenue wallet: `A59AVvijPfVC62vxpWqHevgc5FEaQ6bEEmdvSdMYDebs`

---

## Project Structure

```
shield-chaingpt/
├── backend/
│   ├── server.js          # RugCheck + RPC + ChainGPT blend
│   └── package.json
├── extension/
│   ├── manifest.json      # Chrome MV3
│   └── src/
│       ├── content.js     # DOM scanner + badge (ChainGPT verdict dot)
│       ├── content.css
│       ├── background.js  # Service worker
│       ├── popup.html     # Manual scan UI
│       └── popup.js
├── skills/
│   └── shield-rug-check/
│       └── SKILL.md       # Jupiter Agent Skill
├── jupiter/
│   └── shield-jupiter.js
└── README.md
```

---

## Quick Start

### Backend

```bash
cd backend
npm install
CHAINGPT_API_KEY=your-key SOLANA_RPC=your-rpc node server.js
```

### Extension

```bash
# 1. Update SHIELD_API in extension/src/content.js and popup.js
# 2. chrome://extensions → Developer Mode → Load Unpacked → extension/
```

### API Response Shape

```json
{
  "mint": "...",
  "shield_score": 74,
  "risk_level": "SAFE",
  "risks": ["Mint authority active", "[ChainGPT] Tokenomics pattern matches known exit scams"],
  "verdict": "Moderate risk — proceed with caution and small position",
  "chaingpt_confidence": "high",
  "token": { "name": "...", "symbol": "...", "liquidity": 125000 },
  "sources": {
    "rugcheck_score": 80,
    "chaingpt_score": 65,
    "chaingpt_active": true,
    "blend": "RugCheck 60% + ChainGPT 40%"
  },
  "powered_by": ["RugCheck API", "Solana RPC", "ChainGPT Web3 LLM"]
}
```

---

## Tech Stack

Chrome Extension (MV3) · RugCheck API · Solana RPC · **ChainGPT Web3 LLM** · x402 micropayments · Solana

## License

MIT
