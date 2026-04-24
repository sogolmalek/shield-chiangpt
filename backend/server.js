/**
 * Shield x ChainGPT — Backend Server
 *
 * Data sources (ALL run in parallel):
 *   1. RugCheck API      — primary rug detection (unchanged)
 *   2. Solana RPC        — on-chain signals (unchanged)
 *   3. ChainGPT Web3 LLM — additional AI intelligence layer (new)
 *
 * Final score = RugCheck 60% + ChainGPT 40% (degrades gracefully if ChainGPT unavailable)
 */

const express = require("express");
const cors = require("cors");
const axios = require("axios");
const https = require("https");

const app = express();
app.use(cors());
app.use(express.json());

// ─── Config ───────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3000;
const SOLANA_RPC = process.env.SOLANA_RPC || "https://api.mainnet-beta.solana.com";
const RUGCHECK_BASE = "https://api.rugcheck.xyz/v1";

// ChainGPT — server-side only, never exposed to extension clients
const CHAINGPT_API_KEY = process.env.CHAINGPT_API_KEY || "9b2ebf66-92c5-4290-84c0-16b12d6866b2";

// x402 micropayments
const REVENUE_WALLET = "A59AVvijPfVC62vxpWqHevgc5FEaQ6bEEmdvSdMYDebs";
const FREE_SCANS_PER_DAY = 10;
const freeTierTracker = new Map();

// ─── Source 1 & 2: RugCheck + Solana RPC (original, unchanged) ───────────────

async function fetchRawTokenData(mint) {
  const [rugcheckRes, largestRes, mintInfoRes, signaturesRes] = await Promise.allSettled([
    axios.get(`${RUGCHECK_BASE}/tokens/${mint}/report`, { timeout: 6000 }),
    axios.post(SOLANA_RPC, {
      jsonrpc: "2.0", id: 1,
      method: "getTokenLargestAccounts",
      params: [mint]
    }, { timeout: 5000 }),
    axios.post(SOLANA_RPC, {
      jsonrpc: "2.0", id: 2,
      method: "getAccountInfo",
      params: [mint, { encoding: "jsonParsed" }]
    }, { timeout: 5000 }),
    axios.post(SOLANA_RPC, {
      jsonrpc: "2.0", id: 3,
      method: "getSignaturesForAddress",
      params: [mint, { limit: 20 }]
    }, { timeout: 5000 }),
  ]);

  const rugcheck = rugcheckRes.status === "fulfilled" ? rugcheckRes.value.data : null;
  const largestAccounts = largestRes.status === "fulfilled"
    ? largestRes.value.data?.result?.value || [] : [];
  const mintInfo = mintInfoRes.status === "fulfilled"
    ? mintInfoRes.value.data?.result?.value?.data?.parsed?.info || null : null;
  const signatures = signaturesRes.status === "fulfilled"
    ? signaturesRes.value.data?.result || [] : [];

  const supply = mintInfo?.supply ? Number(mintInfo.supply) : null;
  const topHolderPct = largestAccounts.length > 0 && supply
    ? ((Number(largestAccounts[0]?.amount || 0) / supply) * 100).toFixed(1)
    : null;
  const ageHours = signatures.length > 0 && signatures[signatures.length - 1]?.blockTime
    ? ((Date.now() / 1000 - signatures[signatures.length - 1].blockTime) / 3600).toFixed(1)
    : null;

  // Convert RugCheck score to 0-100 safety scale (RugCheck: higher = riskier)
  const rugcheckSafetyScore = rugcheck?.score !== undefined
    ? Math.max(0, Math.min(100, 100 - (rugcheck.score / 10)))
    : null;

  return {
    mint,
    rugcheck: rugcheck ? {
      raw_score: rugcheck.score,
      safety_score: rugcheckSafetyScore,
      risks: rugcheck.risks || [],
      lpLockedPct: rugcheck.lpLockedPct,
      liquidity: rugcheck.totalMarketLiquidity,
      name: rugcheck.tokenMeta?.name,
      symbol: rugcheck.tokenMeta?.symbol,
      is_honeypot: rugcheck.isHoneypot || false,
    } : null,
    onchain: {
      mintAuthority: mintInfo?.mintAuthority || null,
      freezeAuthority: mintInfo?.freezeAuthority || null,
      topHolderPct,
      ageHours,
      recentTxCount: signatures.length,
      supply,
      decimals: mintInfo?.decimals ?? null,
    }
  };
}

// ─── Source 3: ChainGPT Web3 LLM (additional layer) ──────────────────────────

async function fetchChainGPTAnalysis(rawData) {
  const { mint, rugcheck, onchain } = rawData;

  const prompt = `
You are a Solana token security analyst providing a second opinion alongside RugCheck.

Token mint: ${mint}

RUGCHECK REPORT (primary source — already computed):
- Safety Score: ${rugcheck?.safety_score ?? "unavailable"}/100
- Raw RugCheck Score: ${rugcheck?.raw_score ?? "unavailable"} (higher = riskier)
- Risks flagged: ${rugcheck?.risks?.map(r => `${r.name} [${r.level}]`).join(", ") || "none"}
- LP Locked: ${rugcheck?.lpLockedPct ?? "unknown"}%
- Liquidity: $${rugcheck?.liquidity ?? "unknown"}
- Honeypot: ${rugcheck?.is_honeypot ? "YES — CRITICAL" : "no"}

ON-CHAIN SIGNALS (Solana RPC):
- Mint Authority: ${onchain.mintAuthority ? "ACTIVE" : "revoked"}
- Freeze Authority: ${onchain.freezeAuthority ? "ACTIVE" : "revoked"}
- Top Holder: ${onchain.topHolderPct ?? "unknown"}% of supply
- Token Age: ${onchain.ageHours ? `${onchain.ageHours} hours` : "unknown"}
- Recent Txs: ${onchain.recentTxCount}

Your job: use your Web3 LLM knowledge to provide a SECOND OPINION score and surface any risks that RugCheck may have missed (e.g. social patterns, tokenomics red flags, known exploit patterns for similar tokens).

Respond ONLY in this exact JSON, no markdown, no preamble:
{
  "ai_score": <0-100, where 100 = very safe>,
  "confidence": "<high|medium|low>",
  "additional_insights": ["<risk not in rugcheck, max 15 words>", "<optional second insight>"],
  "verdict": "<one plain-English sentence, max 15 words>"
}
`.trim();

  return new Promise((resolve) => {
    let buffer = "";
    const timeout = setTimeout(() => resolve(null), 9000); // graceful timeout

    const req = https.request({
      hostname: "api.chaingpt.org",
      path: "/chat/stream",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${CHAINGPT_API_KEY}`,
      }
    }, (res) => {
      res.on("data", (chunk) => { buffer += chunk.toString(); });
      res.on("end", () => {
        clearTimeout(timeout);
        try {
          const lines = buffer.split("\n").filter(l => l.startsWith("data:"));
          let fullText = "";
          for (const line of lines) {
            const raw = line.replace(/^data:\s*/, "").trim();
            if (raw === "[DONE]") break;
            try {
              const parsed = JSON.parse(raw);
              fullText += parsed.choices?.[0]?.delta?.content || parsed.data || "";
            } catch (_) { fullText += raw; }
          }
          const match = fullText.match(/\{[\s\S]*\}/);
          resolve(match ? JSON.parse(match[0]) : null);
        } catch (err) {
          console.error("[ChainGPT] parse error:", err.message);
          resolve(null);
        }
      });
    });

    req.on("error", (err) => {
      clearTimeout(timeout);
      console.error("[ChainGPT] request error:", err.message);
      resolve(null);
    });

    req.write(JSON.stringify({
      model: "web3_ai",
      question: prompt,
      chatHistory: "off",
    }));
    req.end();
  });
}

// ─── Score Blending ───────────────────────────────────────────────────────────
// RugCheck is primary. ChainGPT adds weight if available.

function blendScores(rawData, chaingptResult) {
  const { rugcheck, onchain } = rawData;
  const risks = [];

  // Base from RugCheck
  let rugcheckScore = rugcheck?.safety_score ?? 50;

  // Hard on-chain penalties (same as original Shield logic)
  if (rugcheck?.is_honeypot)                          { rugcheckScore = 0;   risks.push("HONEYPOT — token cannot be sold"); }
  if (onchain.mintAuthority)                          { rugcheckScore -= 20; risks.push("Mint authority active — unlimited token printing possible"); }
  if (onchain.freezeAuthority)                        { rugcheckScore -= 15; risks.push("Freeze authority active — team can freeze your wallet"); }
  if (parseFloat(onchain.topHolderPct) > 30)          { rugcheckScore -= 10; risks.push(`Top wallet holds ${onchain.topHolderPct}% of supply`); }
  if (!rugcheck?.lpLockedPct || rugcheck.lpLockedPct < 50) { rugcheckScore -= 10; risks.push("LP unlocked or < 50% — rug-pull risk"); }
  if (parseFloat(onchain.ageHours) < 24)              { rugcheckScore -= 5;  risks.push("Token is less than 24 hours old"); }

  // Add RugCheck's own flagged risks
  rugcheck?.risks?.forEach(r => {
    const label = `${r.name}: ${r.description || r.level}`;
    if (!risks.some(e => e.toLowerCase().includes(r.name?.toLowerCase()))) {
      risks.push(label);
    }
  });

  rugcheckScore = Math.max(0, Math.min(100, rugcheckScore));

  // Blend with ChainGPT (40% weight) if available
  let finalScore;
  const chaingptUsed = chaingptResult?.ai_score !== undefined;

  if (chaingptUsed) {
    finalScore = Math.round(rugcheckScore * 0.60 + chaingptResult.ai_score * 0.40);

    // Append ChainGPT additional insights (deduped)
    chaingptResult.additional_insights?.forEach(insight => {
      if (insight && !risks.some(r => r.toLowerCase().includes(insight.toLowerCase().slice(0, 20)))) {
        risks.push(`[ChainGPT] ${insight}`);
      }
    });
  } else {
    finalScore = rugcheckScore;
  }

  const risk_level = finalScore >= 70 ? "SAFE" : finalScore >= 40 ? "CAUTION" : "DANGER";

  return {
    shield_score: finalScore,
    risk_level,
    risks: risks.slice(0, 6),
    verdict: chaingptResult?.verdict || null,
    chaingpt_confidence: chaingptResult?.confidence || null,
    sources: {
      rugcheck_score: rugcheckScore,
      chaingpt_score: chaingptResult?.ai_score ?? null,
      chaingpt_active: chaingptUsed,
      blend: chaingptUsed ? "RugCheck 60% + ChainGPT 40%" : "RugCheck 100% (ChainGPT unavailable)",
    }
  };
}

// ─── Free Tier ────────────────────────────────────────────────────────────────

function checkFreeTier(wallet) {
  if (!wallet) return { allowed: false, reason: "no_wallet" };
  const now = Date.now();
  const record = freeTierTracker.get(wallet);
  if (!record || now - record.firstSeen > 86400000) {
    freeTierTracker.set(wallet, { count: 1, firstSeen: now });
    return { allowed: true, remaining: FREE_SCANS_PER_DAY - 1 };
  }
  if (record.count < FREE_SCANS_PER_DAY) {
    record.count++;
    return { allowed: true, remaining: FREE_SCANS_PER_DAY - record.count };
  }
  return { allowed: false, reason: "limit_reached", remaining: 0 };
}

// ─── Routes ───────────────────────────────────────────────────────────────────

app.get("/scan/:mint", async (req, res) => {
  const { mint } = req.params;
  const wallet = req.query.wallet;
  const paid = req.query.paid === "true";

  if (!mint || mint.length < 32) {
    return res.status(400).json({ error: "Invalid mint address" });
  }

  if (!paid) {
    const tier = checkFreeTier(wallet);
    if (!tier.allowed) {
      return res.status(402).json({
        error: "Free tier exhausted",
        payment_required: true,
        price_usdc: 0.01,
        revenue_wallet: REVENUE_WALLET,
        network: "solana",
      });
    }
  }

  try {
    // Step 1: RugCheck + RPC in parallel (original behavior)
    const rawData = await fetchRawTokenData(mint);

    // Step 2: ChainGPT analysis in parallel with step 1 result
    const chaingptResult = await fetchChainGPTAnalysis(rawData);

    // Step 3: Blend all sources
    const blended = blendScores(rawData, chaingptResult);

    res.json({
      mint,
      shield_score: blended.shield_score,
      risk_level: blended.risk_level,
      risks: blended.risks,
      verdict: blended.verdict,
      chaingpt_confidence: blended.chaingpt_confidence,
      token: {
        name: rawData.rugcheck?.name,
        symbol: rawData.rugcheck?.symbol,
        liquidity: rawData.rugcheck?.liquidity,
        age_hours: rawData.onchain.ageHours,
        is_honeypot: rawData.rugcheck?.is_honeypot,
      },
      sources: blended.sources,
      powered_by: [
        "RugCheck API",
        "Solana RPC",
        blended.sources.chaingpt_active ? "ChainGPT Web3 LLM" : null
      ].filter(Boolean),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("Scan error:", err.message);
    res.status(500).json({ error: "Scan failed", message: err.message });
  }
});

// Streamed ChainGPT Q&A about a specific token
app.post("/ask", async (req, res) => {
  const { question, token_context } = req.body;
  if (!question) return res.status(400).json({ error: "question required" });

  const prompt = token_context
    ? `Token context: ${JSON.stringify(token_context)}\n\nQuestion: ${question}`
    : question;

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");

  const cgReq = https.request({
    hostname: "api.chaingpt.org",
    path: "/chat/stream",
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${CHAINGPT_API_KEY}`,
    }
  }, (cgRes) => { cgRes.pipe(res); });

  cgReq.on("error", (err) => {
    res.write(`data: {"error":"${err.message}"}\n\n`);
    res.end();
  });

  cgReq.write(JSON.stringify({ model: "web3_ai", question: prompt, chatHistory: "off" }));
  cgReq.end();
});

app.get("/health", (_, res) => res.json({
  status: "ok",
  sources: ["RugCheck API", "Solana RPC", "ChainGPT Web3 LLM"],
  blend: "RugCheck 60% + ChainGPT 40%",
  revenue_wallet: REVENUE_WALLET,
}));

app.listen(PORT, () => {
  console.log(`Shield x ChainGPT backend :${PORT}`);
  console.log(`Sources: RugCheck (primary) + Solana RPC + ChainGPT Web3 LLM (supplementary)`);
});
