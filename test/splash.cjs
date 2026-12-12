const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
  await p.route(/telegram.org|googleapis|gstatic/, (r) => r.abort());
  const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto("http://localhost:8787/?dev=7"); await p.waitForTimeout(500); await p.screenshot({ path: "/tmp/sp1.png" });
  await p.evaluate(() => { const s = document.querySelector("#splash"); const t = (type, x) => s.dispatchEvent(new TouchEvent(type, { touches: [new Touch({ identifier: 1, target: s, clientX: x, clientY: 400 })], bubbles: true })); t("touchstart", 300); t("touchmove", 200); });
  await p.waitForTimeout(330); await p.screenshot({ path: "/tmp/sp2.png" });
  await p.waitForTimeout(1000); await p.screenshot({ path: "/tmp/sp3.png" });
  await p.waitForTimeout(1500); console.log("splash gone:", !(await p.$("#splash")), errs); await b.close();
})();
