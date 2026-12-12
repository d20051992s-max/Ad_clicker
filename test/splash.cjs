const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
  await p.route(/telegram.org|googleapis|gstatic/, (r) => r.abort());
  const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto("http://localhost:8787/?dev=7"); await p.waitForTimeout(600); await p.screenshot({ path: "/tmp/sp1.png" });
  const tch = (type, x) => p.evaluate(([type, x]) => { const s = document.querySelector("#splash"); if (!s) return; const t = new Touch({ identifier: 1, target: s, clientX: x, clientY: 400 }); s.dispatchEvent(new TouchEvent(type, { touches: type === "touchend" ? [] : [t], changedTouches: [t], bubbles: true })); }, [type, x]);
  await tch("touchstart", 330); await tch("touchmove", 270); await p.screenshot({ path: "/tmp/sp2.png" });
  await tch("touchmove", 200); await p.screenshot({ path: "/tmp/sp3.png" });
  await tch("touchmove", 110); await tch("touchend", 110); await p.waitForTimeout(700); await p.screenshot({ path: "/tmp/sp4.png" });
  await p.waitForTimeout(1300); await p.screenshot({ path: "/tmp/sp5.png" });
  await p.waitForTimeout(600); console.log("splash gone:", !(await p.$("#splash")), errs); await b.close();
})();
