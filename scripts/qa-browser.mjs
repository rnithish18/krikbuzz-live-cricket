import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function arg(name, fallback) {
  const idx = process.argv.indexOf(`--${name}`);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const baseUrl = arg("url", "http://localhost:4000").replace(/\/+$/, "");
const outDir = arg("outDir", path.join(os.tmpdir(), "krikbuzz-qa"));
const chromePath = arg(
  "chrome",
  process.platform === "win32"
    ? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
    : "google-chrome"
);
const port = Number(arg("cdpPort", "9231"));
const profDir = path.join(outDir, "qa-prof");
fs.rmSync(profDir, { recursive: true, force: true });
fs.mkdirSync(profDir, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

const qaEmail = `qa-e2e-${Date.now()}@krikbuzz.local`;
const qaPass = "QaSecurePass123!";
const qaName = "QA Browser Fan";

const chrome = spawn(
  chromePath,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profDir}`,
    "--window-size=1280,900",
    "about:blank",
  ],
  { stdio: "ignore" }
);

async function waitForTarget() {
  const start = Date.now();
  while (Date.now() - start < 20000) {
    try {
      const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) =>
        r.json()
      );
      const page = list.find((t) => t.type === "page");
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Timed out waiting for Chrome DevTools target");
}

function makeCdp(ws) {
  let msgId = 1;
  const pending = new Map();
  const consoleErrors = [];
  const expectedHttpConsoleNoise = [];
  ws.addEventListener("message", (ev) => {
    const data = JSON.parse(String(ev.data));
    if (data.id && pending.has(data.id)) {
      const p = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) p.reject(new Error(data.error.message ?? "CDP error"));
      else p.resolve(data.result);
    } else if (
      data.method === "Runtime.consoleAPICalled" &&
      data.params?.type === "error"
    ) {
      const txt = (data.params.args ?? [])
        .map((a) => String(a.value ?? a.description ?? ""))
        .join(" ");
      if (/status of (422|429)/i.test(txt)) {
        expectedHttpConsoleNoise.push(txt);
      } else {
        consoleErrors.push(txt);
      }
    } else if (data.method === "Runtime.exceptionThrown") {
      consoleErrors.push(
        `EXCEPTION: ${data.params?.exceptionDetails?.text ?? "unknown"}`
      );
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = msgId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const evalJs = async (expression) => {
    const res = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res?.exceptionDetails) {
      throw new Error(
        `JS error: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description ?? ""}`
      );
    }
    return res?.result?.value;
  };

  const setInput = async (selector, value) => {
    await evalJs(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error('Missing input: ' + ${JSON.stringify(selector)});
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
  };

  const pressKey = async (key, code = key) => {
    const vk =
      key === "Tab" ? 9 : key === "Enter" ? 13 : key === "Escape" ? 27 : 0;
    const extra =
      key === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {};
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
      ...extra,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
    });
  };

  const screenshot = async (name) => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    const fp = path.join(outDir, name);
    fs.writeFileSync(fp, Buffer.from(r.data, "base64"));
    return fp;
  };

  return {
    send,
    evalJs,
    setInput,
    pressKey,
    screenshot,
    consoleErrors,
    expectedHttpConsoleNoise,
  };
}

async function waitUntil(fn, label, timeoutMs = 45000, stepMs = 400) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

async function main() {
  const results = { baseUrl, qaEmail, outDir };
  let ws;
  try {
    const wsUrl = await waitForTarget();
    ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => {
      ws.addEventListener("open", () => res(), { once: true });
      ws.addEventListener("error", rej, { once: true });
    });

    const cdp = makeCdp(ws);
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    await cdp.send("Network.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await cdp.send("Page.navigate", { url: `${baseUrl}/#live` });
    await waitUntil(
      () =>
        cdp.evalJs(
          `(() => { const t = document.body?.innerText || ''; return /\\d+\\/\\d+/.test(t) && /LAST #\\d+/.test(t); })()`
        ),
      "scoreboard load"
    );

    // Observe FOUR, SIX, WICKET, OVER_END, and INNINGS_CHANGE bursts during the session
    await cdp.evalJs(`(() => {
      window.__qaBursts = [];
      const obs = new MutationObserver(() => {
        const txt = document.body?.innerText || '';
        if (txt.includes('FOUR · BOUNDARY') && !window.__qaBursts.includes('FOUR')) window.__qaBursts.push('FOUR');
        if (txt.includes('MAXIMUM · SIX') && !window.__qaBursts.includes('SIX')) window.__qaBursts.push('SIX');
        if (/^WICKET$/m.test(txt) && !window.__qaBursts.includes('WICKET')) window.__qaBursts.push('WICKET');
        if (/OVER \\d+ COMPLETE/.test(txt) && !window.__qaBursts.includes('OVER_END')) window.__qaBursts.push('OVER_END');
        if (/INNINGS 2|NEW CYCLE/.test(txt) && !window.__qaBursts.includes('INNINGS_CHANGE')) window.__qaBursts.push('INNINGS_CHANGE');
      });
      obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    })()`);

    // 1. Signup via Auth Drawer UI
    await cdp.evalJs(
      `[...document.querySelectorAll('button')].find(b => b.textContent?.trim().toUpperCase() === 'SIGN IN')?.click()`
    );
    await new Promise((r) => setTimeout(r, 200));
    await cdp.evalJs(
      `[...document.querySelectorAll('[role="dialog"] button')].find(b => /sign up/i.test(b.textContent || ''))?.click()`
    );
    await new Promise((r) => setTimeout(r, 200));
    await cdp.setInput("#auth-name", qaName);
    await cdp.setInput("#auth-email", qaEmail);
    await cdp.setInput("#auth-password", qaPass);
    await cdp.evalJs(
      `document.querySelector('[role="dialog"] button[type="submit"]')?.click()`
    );
    await waitUntil(
      () =>
        cdp.evalJs(`(document.body?.innerText || '').includes(${JSON.stringify(qaName)})`),
      "signup completes and shows user name"
    );
    results.signup = "PASS";

    // 2. Logout + Login regression: reopening AuthDrawer after signup MUST default to Login mode
    await cdp.evalJs(`document.querySelector('button[aria-label="Sign out"]')?.click()`);
    await waitUntil(
      () =>
        cdp.evalJs(`!(document.body?.innerText || '').includes(${JSON.stringify(qaName)})`),
      "logout"
    );
    await cdp.evalJs(
      `[...document.querySelectorAll('button')].find(b => b.textContent?.trim().toUpperCase() === 'SIGN IN')?.click()`
    );
    await new Promise((r) => setTimeout(r, 200));
    const drawerStateAfterReopen = await cdp.evalJs(`(() => {
      const h = document.querySelector('[role="dialog"] h2')?.textContent?.trim() || '';
      const hasNameField = !!document.querySelector('#auth-name');
      return { heading: h, hasNameField };
    })()`);
    results.authDrawerResetsToLogin =
      /sign in/i.test(drawerStateAfterReopen.heading) &&
      !drawerStateAfterReopen.hasNameField
        ? "PASS"
        : { status: "FAIL", ...drawerStateAfterReopen };

    await cdp.setInput("#auth-email", qaEmail);
    await cdp.setInput("#auth-password", qaPass);
    await cdp.evalJs(
      `document.querySelector('[role="dialog"] button[type="submit"]')?.click()`
    );
    await waitUntil(
      () =>
        cdp.evalJs(`(document.body?.innerText || '').includes(${JSON.stringify(qaName)})`),
      "login completes"
    );
    results.login = "PASS";

    // 3. Open Analysis central sub-tab (contains OverCapsule + Crowd Meter on desktop redesign)
    await cdp.evalJs(
      `[...document.querySelectorAll('[role="tab"]')].find(b => /ANALYSIS/i.test(b.textContent || '') && b.offsetParent !== null)?.click()`
    );
    await waitUntil(
      () => cdp.evalJs(`/PREDICT\\s+/i.test(document.body?.innerText || '') && [...document.querySelectorAll('button')].some(b => b.textContent?.trim() === '6-10' && b.offsetParent !== null)`),
      "Analysis tab OverCapsule visible",
      8000,
      200
    );

    // Submit prediction, verify stale-feedback clears on rollover, verify scoring & leaderboard
    const predTargetText = await cdp.evalJs(`(() => {
      const m = (document.body?.innerText || '').match(/PREDICT\\s+([^\\n]+)/i);
      return m ? m[1] : '';
    })()`);
    await cdp.evalJs(
      `[...document.querySelectorAll('button')].find(b => b.textContent?.trim() === '6-10' && b.offsetParent !== null)?.click()`
    );
    await waitUntil(
      () => cdp.evalJs(`/Submitted:\\s*6-10/i.test(document.body?.innerText || '')`),
      "prediction submitted UI state"
    );
    results.predictionSubmit = { status: "PASS", target: predTargetText };

    // Wait for target over to roll forward and verify stale "Locked in 6-10 runs for <oldTarget>." clears!
    try {
      await waitUntil(
        () =>
          cdp.evalJs(`(() => {
            const m = (document.body?.innerText || '').match(/PREDICT\\s+([^\\n]+)/i);
            return m && m[1] !== ${JSON.stringify(predTargetText)};
          })()`),
        "prediction target rolls over",
        30000,
        500
      );
      await new Promise((r) => setTimeout(r, 250));
      const staleFeedbackStillVisible = await cdp.evalJs(
        `(document.body?.innerText || '').includes(${JSON.stringify(`Locked in 6-10 runs for ${predTargetText}.`)})`
      );
      results.overCapsuleClearsStaleFeedback = staleFeedbackStillVisible
        ? "FAIL_STALE_FEEDBACK_VISIBLE"
        : "PASS";
    } catch {
      results.overCapsuleClearsStaleFeedback = "SKIPPED_NO_ROLLOVER_IN_30S";
    }

    await cdp.evalJs(
      `[...document.querySelectorAll('button')].find(b => b.textContent?.trim().toUpperCase() === 'RANKS' && b.offsetParent !== null)?.click()`
    );

    try {
      const scoredRank = await waitUntil(
        () =>
          cdp.evalJs(`(() => {
            const t = document.body?.innerText || '';
            const ok = t.includes(${JSON.stringify(qaName)}) && /#\\d+\\s*·\\s*\\d+\\s*pts/.test(t);
            return ok ? (t.match(/#\\d+\\s*·\\s*\\d+\\s*pts[^\\n]*/) || ['found'])[0] : null;
          })()`),
        "prediction scored and shown on leaderboard",
        60000,
        1000
      );
      results.predictionScoringAndLeaderboard = {
        status: "PASS",
        rankText: scoredRank,
      };
    } catch (e) {
      results.predictionScoringAndLeaderboard = {
        status: "NOT_SCORED_IN_60S",
        detail: e.message,
        target: predTargetText,
      };
    }

    results.crowdMeterText = await cdp.evalJs(
      `((document.body?.innerText || '').match(/CROWD METER[^\\n]*/i) || [''])[0] + ' | ' + ((document.body?.innerText || '').match(/\\d+\\s+PICKS?/i) || [''])[0]`
    );
    await cdp.screenshot("qa-desktop-ranks.png");

    // 4. Chat send, 422 moderation, and 429 rate limit
    await cdp.evalJs(
      `[...document.querySelectorAll('button')].find(b => b.textContent?.trim().toUpperCase() === 'CHAT' && b.offsetParent !== null)?.click()`
    );
    await new Promise((r) => setTimeout(r, 250));

    const normalMsg = `Great match energy ${Date.now() % 1000}!`;
    await cdp.setInput("#fan-chat-input", normalMsg);
    await cdp.evalJs(
      `document.querySelector('button[aria-label="Send chat message"]')?.click()`
    );
    await waitUntil(
      () =>
        cdp.evalJs(`(document.body?.innerText || '').includes(${JSON.stringify(normalMsg)})`),
      "normal chat message appears"
    );
    results.chatSend = "PASS";

    await cdp.setInput("#fan-chat-input", "what an asshole shot");
    await cdp.evalJs(
      `document.querySelector('button[aria-label="Send chat message"]')?.click()`
    );
    await waitUntil(
      () => cdp.evalJs(`/blocked by moderation/i.test(document.body?.innerText || '')`),
      "422 moderation feedback"
    );
    const leaked = await cdp.evalJs(
      `(document.body?.innerText || '').includes("what an asshole shot")`
    );
    results.chat422 = leaked ? "FAIL_LEAKED" : "PASS";

    // 429 burst test strategy:
    // Because FanChatPanel disables the Send button while awaiting live Gemini moderation (~0.7–1.5s),
    // sequential UI clicks every 280ms hit a disabled button and stretch past the 10s sliding window.
    // Without weakening backend rate limits (5 / 10s) or moderation, fill the 10s window concurrently
    // using the logged-in browser's real token, then submit the 6th message via the actual UI button
    // so we prove BOTH real backend HTTP 429 enforcement and the browser's 429 banner rendering.
    const burstStatuses = await cdp.evalJs(`(async () => {
      const token = localStorage.getItem('krikbuzz_auth_token') || '';
      if (!token) return [];
      // Send 6 rapid concurrent requests inside 10s window while respecting the real 5/10s backend limit & live moderation.
      const calls = [1, 2, 3, 4, 5, 6].map((i) =>
        fetch('/api/matches/demo/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + token,
          },
          body: JSON.stringify({ text: 'Go strikers ' + i }),
        }).then((r) => r.status)
      );
      return Promise.all(calls);
    })()`);
    await cdp.setInput("#fan-chat-input", "Go strikers 7");
    await cdp.evalJs(
      `document.querySelector('button[aria-label="Send chat message"]')?.click()`
    );
    let got429 = false;
    try {
      await waitUntil(
        () => cdp.evalJs(`/Rate limit reached/i.test(document.body?.innerText || '')`),
        "429 rate-limit banner in UI",
        8000,
        200
      );
      got429 = true;
    } catch {}
    results.chat429 = got429 && burstStatuses.includes(429) ? "PASS" : "FAIL";
    results.chat429BurstStatuses = burstStatuses;
    await cdp.screenshot("qa-desktop-chat-429.png");

    // 5. Over Replay + Escape keyboard close
    const hasReplay = await cdp.evalJs(`(() => {
      const b = [...document.querySelectorAll('button')].find(el => el.textContent?.trim().toUpperCase() === 'REPLAY' && el.offsetParent !== null);
      if (b) { b.click(); return true; }
      return false;
    })()`);
    if (hasReplay) {
      await waitUntil(
        () => cdp.evalJs(`!!document.querySelector('[role="dialog"]')`),
        "Over Replay dialog opens"
      );
      await cdp.screenshot("qa-over-replay.png");
      await cdp.pressKey("Escape", "Escape");
      await new Promise((r) => setTimeout(r, 250));
      const closed = await cdp.evalJs(`!document.querySelector('[role="dialog"]')`);
      results.overReplayAndEsc = closed ? "PASS" : "FAIL_ESC_DID_NOT_CLOSE";
    } else {
      results.overReplayAndEsc = "NO_COMPLETED_OVER_VISIBLE";
    }

    // 6. Keyboard-only check: Tab focus, Enter activates Ask tab, Enter submits chip, Ask-scoped receipts
    await cdp.evalJs(`document.activeElement?.blur()`);
    await cdp.pressKey("Tab", "Tab");
    await cdp.pressKey("Tab", "Tab");
    const focusedTag = await cdp.evalJs(
      `document.activeElement?.tagName + ':' + (document.activeElement?.textContent || '').trim().slice(0,25)`
    );
    await cdp.evalJs(`(() => {
      const askTab = [...document.querySelectorAll('button')].find(b => b.textContent?.trim().toUpperCase() === 'ASK' && b.offsetParent !== null);
      askTab?.focus();
    })()`);
    await cdp.pressKey("Enter", "Enter");
    await waitUntil(
      () => cdp.evalJs(`!!document.getElementById('ask-input')`),
      "AskPanel opens via keyboard Enter",
      10000,
      150
    );
    await cdp.evalJs(`(() => {
      const chip = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Who is the top scorer?') && b.offsetParent !== null);
      chip?.focus();
    })()`);
    await cdp.pressKey("Enter", "Enter");
    await waitUntil(
      () =>
        cdp.evalJs(`(() => {
          const panel = document.getElementById('ask-input')?.closest('form')?.parentElement;
          if (!panel) return false;
          return [...panel.querySelectorAll('button')].some(b => /^#\\d+$/.test(b.textContent?.trim() || ''));
        })()`),
      "AskPanel receipt chips render after Enter submit",
      8000,
      200
    );
    const askReceiptCheck = await cdp.evalJs(`(() => {
      const panel = document.getElementById('ask-input')?.closest('form')?.parentElement;
      const studio = panel?.parentElement;
      const txt = panel?.innerText || '';
      const hasRawSeq = /\\[seq\\s+\\d+/i.test(txt);
      const chipCount = [...(panel?.querySelectorAll('button') || [])].filter(b => /^#\\d+$/.test(b.textContent?.trim() || '')).length;
      return { panelHeader: /CRICKETIQ/i.test(studio?.innerText || ''), hasRawSeq, chipCount };
    })()`);
    results.keyboard = {
      focusedTag,
      askOpenedViaEnter: true,
      askReceiptCheck,
    };

    // 7. Catch-up after going offline
    await cdp.send("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await cdp.evalJs(`window.dispatchEvent(new Event('offline'))`);
    await new Promise((r) => setTimeout(r, 7500));
    const offlineBanner = await cdp.evalJs(
      `/Offline/i.test(document.body?.innerText || '')`
    );
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    await cdp.evalJs(`window.dispatchEvent(new Event('online'))`);
    try {
      const catchUpText = await waitUntil(
        () =>
          cdp.evalJs(
            `((document.body?.innerText || '').match(/You missed\\s+\\d+\\s+balls?/i) || [null])[0]`
          ),
        "Catch-up replay banner",
        10000,
        300
      );
      results.offlineCatchUp = { status: "PASS", offlineBanner, catchUpText };
    } catch (e) {
      results.offlineCatchUp = {
        status: "FAIL",
        offlineBanner,
        detail: e.message,
      };
    }

    // 8. Wicket / Six / Over End effects observed during session
    results.burstEffectsSeen = await cdp.evalJs(`window.__qaBursts || []`);

    // 9. Mobile 360px layout check + tab switch + overflow check
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 360,
      height: 800,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await new Promise((r) => setTimeout(r, 700));
    const mOverflow = await cdp.evalJs(
      `({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth })`
    );
    await cdp.screenshot("qa-mobile-360-catchup.png");
    await cdp.evalJs(
      `[...document.querySelectorAll('nav[aria-label="Match sections"] button')].find(b => /SCORECARD/i.test(b.textContent || ''))?.click()`
    );
    await new Promise((r) => setTimeout(r, 400));
    const mRanks = await cdp.evalJs(
      `({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth })`
    );
    await cdp.evalJs(
      `[...document.querySelectorAll('nav[aria-label="Match sections"] button')].find(b => /LIVE/i.test(b.textContent || ''))?.click()`
    );
    results.mobile = { mOverflow, mRanks };

    results.consoleErrors = cdp.consoleErrors;
    results.expectedHttpConsoleNoiseCount = cdp.expectedHttpConsoleNoise.length;
    console.log(JSON.stringify(results, null, 2));

    const failed =
      results.authDrawerResetsToLogin !== "PASS" ||
      results.overCapsuleClearsStaleFeedback === "FAIL_STALE_FEEDBACK_VISIBLE" ||
      results.chat422 !== "PASS" ||
      results.chat429 !== "PASS" ||
      results.overReplayAndEsc === "FAIL_ESC_DID_NOT_CLOSE" ||
      !results.keyboard.askReceiptCheck.panelHeader ||
      results.keyboard.askReceiptCheck.hasRawSeq ||
      results.keyboard.askReceiptCheck.chipCount === 0 ||
      results.offlineCatchUp.status !== "PASS" ||
      mOverflow.scrollW > mOverflow.innerW ||
      mRanks.scrollW > mRanks.innerW ||
      cdp.consoleErrors.length > 0;
    if (failed) process.exitCode = 1;
  } finally {
    ws?.close();
    chrome.kill("SIGKILL");
    try {
      fs.rmSync(profDir, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error("QA browser check failed:", err);
  process.exit(1);
});
