/**
 * Shield x ChainGPT — Background Service Worker
 * Handles free tier tracking + danger token blocking
 */

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "DANGER_TOKEN") {
    chrome.action.setBadgeText({ text: "!" });
    chrome.action.setBadgeBackgroundColor({ color: "#dc2626" });
    // Auto-clear badge after 5s
    setTimeout(() => chrome.action.setBadgeText({ text: "" }), 5000);
  }
});

// Reset badge on tab change
chrome.tabs.onActivated.addListener(() => {
  chrome.action.setBadgeText({ text: "" });
});
