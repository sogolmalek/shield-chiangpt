/**
 * Shield x ChainGPT — Content Script
 * Scans DOM for Solana token addresses, injects risk badges.
 * Badge now shows ChainGPT verdict when available.
 */

const SHIELD_API = "https://shield-chaingpt.onrender.com"; // update to your deployed URL
const SOLANA_MINT_RE = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;

const scanned = new Set();
const pending = new Set();

// ─── Badge colors ─────────────────────────────────────────────────────────────
const RISK_STYLE = {
  SAFE:    { bg: "#16a34a", label: "SAFE",    emoji: "🟢" },
  CAUTION: { bg: "#d97706", label: "CAUTION", emoji: "🟡" },
  DANGER:  { bg: "#dc2626", label: "DANGER",  emoji: "🔴" },
};

// ─── Inject badge next to a token address in the DOM ─────────────────────────
function injectBadge(node, mint, data) {
  if (document.querySelector(`[data-shield-mint="${mint}"]`)) return;

  const style = RISK_STYLE[data.risk_level] || RISK_STYLE.CAUTION;
  const badge = document.createElement("span");
  badge.setAttribute("data-shield-mint", mint);
  badge.className = "shield-badge";
  badge.style.cssText = `
    display:inline-flex;align-items:center;gap:4px;
    background:${style.bg};color:#fff;
    font-size:11px;font-weight:700;font-family:monospace;
    border-radius:4px;padding:2px 6px;margin:0 4px;
    cursor:pointer;position:relative;z-index:9999;
    white-space:nowrap;vertical-align:middle;
  `;
  badge.textContent = `${style.emoji} ${data.shield_score} ${style.label}`;

  // Sources indicator — dot if ChainGPT was active
  if (data.sources?.chaingpt_active) {
    const dot = document.createElement("span");
    dot.title = "ChainGPT Web3 LLM active";
    dot.style.cssText = "width:6px;height:6px;border-radius:50%;background:#60a5fa;display:inline-block;margin-left:2px;";
    badge.appendChild(dot);
  }

  // Tooltip
  badge.addEventListener("mouseenter", (e) => showTooltip(e, mint, data));
  badge.addEventListener("mouseleave", () => removeTooltip());
  badge.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    window.open(`https://rugcheck.xyz/tokens/${mint}`, "_blank");
  });

  node.parentNode?.insertBefore(badge, node.nextSibling);
}

// ─── Tooltip ──────────────────────────────────────────────────────────────────
function showTooltip(e, mint, data) {
  removeTooltip();
  const style = RISK_STYLE[data.risk_level] || RISK_STYLE.CAUTION;
  const tip = document.createElement("div");
  tip.id = "shield-tooltip";
  tip.style.cssText = `
    position:fixed;z-index:999999;
    background:#0f172a;color:#f1f5f9;
    border:1px solid ${style.bg};border-radius:8px;
    padding:12px 14px;font-size:12px;font-family:monospace;
    max-width:320px;line-height:1.6;box-shadow:0 8px 32px rgba(0,0,0,0.5);
    pointer-events:none;
  `;

  const risksHtml = (data.risks || [])
    .map(r => `<div style="margin-top:4px;color:#fbbf24;">⚠ ${r}</div>`)
    .join("");

  const verdictHtml = data.verdict
    ? `<div style="margin-top:8px;padding-top:8px;border-top:1px solid #334155;color:#93c5fd;font-style:italic;">🤖 ChainGPT: "${data.verdict}"</div>`
    : "";

  const sourcesHtml = `
    <div style="margin-top:8px;padding-top:6px;border-top:1px solid #334155;color:#64748b;font-size:10px;">
      Sources: ${(data.powered_by || []).join(" · ")}
    </div>
  `;

  tip.innerHTML = `
    <div style="font-size:14px;font-weight:700;color:${style.bg};">
      ${style.emoji} Shield Score: ${data.shield_score}/100 — ${style.label}
    </div>
    <div style="color:#94a3b8;margin-top:2px;font-size:10px;">
      ${data.token?.name || ""} ${data.token?.symbol ? `(${data.token.symbol})` : ""}
      ${data.token?.liquidity ? `· $${Number(data.token.liquidity).toLocaleString()} liquidity` : ""}
    </div>
    ${risksHtml}
    ${verdictHtml}
    ${sourcesHtml}
    <div style="margin-top:8px;color:#475569;font-size:10px;">
      ${mint.slice(0, 8)}…${mint.slice(-6)} · Click to view on RugCheck
    </div>
  `;

  document.body.appendChild(tip);

  const rect = e.target.getBoundingClientRect();
  const tipW = 320;
  let left = rect.left;
  if (left + tipW > window.innerWidth) left = window.innerWidth - tipW - 10;
  tip.style.left = `${left}px`;
  tip.style.top = `${rect.bottom + 8 + window.scrollY}px`;
}

function removeTooltip() {
  document.getElementById("shield-tooltip")?.remove();
}

// ─── Scan a mint address ──────────────────────────────────────────────────────
async function scanMint(mint, node) {
  if (scanned.has(mint) || pending.has(mint)) return;
  pending.add(mint);

  try {
    const wallet = await getWallet();
    const url = `${SHIELD_API}/scan/${mint}${wallet ? `?wallet=${wallet}` : ""}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) });

    if (res.status === 402) {
      // Payment required — show lock badge
      const lockBadge = document.createElement("span");
      lockBadge.className = "shield-badge";
      lockBadge.style.cssText = "display:inline-flex;align-items:center;background:#334155;color:#94a3b8;font-size:11px;font-weight:700;font-family:monospace;border-radius:4px;padding:2px 6px;margin:0 4px;cursor:pointer;";
      lockBadge.textContent = "🔒 Shield";
      lockBadge.title = "Free scans exhausted — $0.01 USDC/scan";
      node.parentNode?.insertBefore(lockBadge, node.nextSibling);
      scanned.add(mint);
      return;
    }

    if (!res.ok) return;
    const data = await res.json();
    scanned.add(mint);

    // Block interaction if DANGER
    if (data.risk_level === "DANGER") {
      chrome.runtime.sendMessage({ type: "DANGER_TOKEN", mint, score: data.shield_score });
    }

    injectBadge(node, mint, data);
  } catch (_) {
    // Silently fail — never break the page
  } finally {
    pending.delete(mint);
  }
}

// ─── Get connected wallet (Phantom) ──────────────────────────────────────────
async function getWallet() {
  try {
    if (window?.solana?.isPhantom && window.solana.publicKey) {
      return window.solana.publicKey.toString();
    }
  } catch (_) {}
  return null;
}

// ─── DOM Scanner ─────────────────────────────────────────────────────────────
function scanNodes(nodes) {
  for (const node of nodes) {
    if (node.nodeType !== Node.TEXT_NODE) continue;
    const text = node.textContent || "";
    const matches = text.match(SOLANA_MINT_RE);
    if (!matches) continue;
    for (const mint of matches) {
      if (mint.length >= 32 && mint.length <= 44) {
        scanMint(mint, node);
      }
    }
  }
}

function getAllTextNodes(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let n;
  while ((n = walker.nextNode())) nodes.push(n);
  return nodes;
}

// Initial scan
scanNodes(getAllTextNodes(document.body));

// Watch for dynamic content (DEXScreener, Twitter, etc.)
const observer = new MutationObserver((mutations) => {
  for (const m of mutations) {
    for (const node of m.addedNodes) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        scanNodes(getAllTextNodes(node));
      }
    }
  }
});

observer.observe(document.body, { childList: true, subtree: true });
