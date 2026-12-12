const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await p.route(/telegram.org|googleapis|gstatic/, (r) => r.abort());
  const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto("http://localhost:8787/?dev=1"); await p.waitForTimeout(600); await p.evaluate(() => document.querySelector("#splash") && document.querySelector("#splash").remove());
  const btn = await p.$("#hex"); for (let i = 0; i < 12; i++) { await btn.click({force:true}); }
  await p.waitForTimeout(900); await p.screenshot({ path: "/tmp/s1.png" });
  for (const [t, f] of [["tasks", "s2"], ["friends", "s3"], ["boost", "s4"], ["me", "s5"]]) { await p.click(`nav [data-t=${t}]`); await p.waitForTimeout(700); await p.screenshot({ path: `/tmp/${f}.png` }); }
  await p.evaluate(() => { vMe.sub = "adm"; }); await p.click("nav [data-t=boost]"); await p.click("nav [data-t=me]"); await p.waitForTimeout(700); await p.screenshot({ path: "/tmp/s6.png" });
  console.log("errors:", errs); await b.close();
})();
