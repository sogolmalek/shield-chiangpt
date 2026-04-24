const SHIELD_API = "https://shield-chaingpt.onrender.com";

const RISK_COLOR = { SAFE: "#16a34a", CAUTION: "#d97706", DANGER: "#dc2626" };
const RISK_EMOJI = { SAFE: "🟢", CAUTION: "🟡", DANGER: "🔴" };

document.getElementById("scan-btn").addEventListener("click", async () => {
  const mint = document.getElementById("mint-input").value.trim();
  const result = document.getElementById("result");

  if (!mint || mint.length < 32) {
    result.innerHTML = `<div class="error">Invalid mint address.</div>`;
    return;
  }

  const btn = document.getElementById("scan-btn");
  btn.disabled = true;
  btn.textContent = "Scanning…";
  result.innerHTML = `<div class="loading">⏳ Querying RugCheck + ChainGPT…</div>`;

  try {
    const res = await fetch(`${SHIELD_API}/scan/${mint}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    const color = RISK_COLOR[data.risk_level] || "#d97706";
    const emoji = RISK_EMOJI[data.risk_level] || "🟡";

    const risksHtml = (data.risks || [])
      .map(r => `<div class="risk-item">⚠ ${r}</div>`)
      .join("");

    const verdictHtml = data.verdict
      ? `<div class="verdict">🤖 ChainGPT: "${data.verdict}"</div>`
      : "";

    const blendHtml = data.sources?.blend
      ? `<div class="sources">Blend: ${data.sources.blend}</div>`
      : "";

    result.innerHTML = `
      <div class="score-row">
        <div class="score-num" style="color:${color}">${data.shield_score}</div>
        <div>
          <div class="score-label" style="color:${color}">${emoji} ${data.risk_level}</div>
          <div class="score-meta">
            ${data.token?.symbol || ""} ${data.token?.name || ""}
            ${data.token?.liquidity ? `· $${Number(data.token.liquidity).toLocaleString()} liq` : ""}
          </div>
        </div>
      </div>
      ${risksHtml ? `<div class="risks-title">Risk Signals</div>${risksHtml}` : ""}
      ${verdictHtml}
      ${blendHtml}
    `;
  } catch (err) {
    result.innerHTML = `<div class="error">Scan failed: ${err.message}</div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = "Scan Token";
  }
});

// Allow Enter key
document.getElementById("mint-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") document.getElementById("scan-btn").click();
});
