// Tạm thời: đọc số liệu tháng 11/2026 cho báo cáo tháng (chỉ ĐỌC, không ghi Firestore). Kết quả mã hoá.
const admin = require("firebase-admin");
const zlib = require("zlib"), crypto = require("crypto"), fs = require("fs");
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
const db = admin.firestore();
const PUB = "-----BEGIN PUBLIC KEY-----\nMIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEA+CaPzyoM0v5wbF5rG5Ha\nG0xNOoCXyAkLj9ZqOsWKwzPiA8gPXtMq9WCe/oI3AD5MPkIDQAIP++J5FPC7FPlb\nwPRWF/y/uhtIhdkz+ILCbs6OmEtyZzSEuDK8SqA+Z1vqsyJdnBgyaQW9CB1ONPyW\n1lEMOrIXFluEhg8Yj9zoIaBMnnrPdFkvdZLgxxSlmcg+TS+dFvyvNvyHCqjp2eZT\nbNq2twt6G44rJCBahsA9ALY59J2r9ovz3CRsuVwgUoUU/ktiCSKJ4EZhkyPljBME\nS6sks4YroCIiZg6FAGCXy1B4s/+YGB6er5zumWgv9nHYivBdOwMP/Ir4pG++BNKQ\nRQuEGUJmI8hgLW2TPuicC1omhhWMzbdRfZ27yJyrwByAMElVZApPIX9Q+yegPcfW\nK/z7BmbWsPKRllGmOxWvtA3xy4z3MzBEaxa/etU6XYhLh6RY1bCXpGS/Qwgp9LX5\nuJE+Leup3kY8dhVdNCXhBIeH8iTBH2hSulB2TfI4WjorAgMBAAE=\n-----END PUBLIC KEY-----\n";
const SHOPS = ["SHOP0058","SHOP0059","SHOP0072","SHOP0074","SHOP0089","SHOP0095","SHOP0121","SHOP0122","SHOP0163"];
const SS = new Set(SHOPS);
const KHOAN = new Set(["TP08743","TH00915","TH09365","TB03839","TB06351","TB10247","TP05812","TC11365","TH11593","TH07797","TP11842","TP11841","TH11587","TC11922","TP11745","TB07337","TB10971","TH04028","TH11591","TP11845"]);
let reads = 0;
const pick = (o, ks) => { const r = {}; ks.forEach((k) => { if (o[k] !== undefined) r[k] = o[k]; }); return r; };
function stream(q, fn) { return new Promise((res, rej) => q.stream().on("data", (d) => { reads++; fn(d); }).on("error", rej).on("end", res)); }
(async () => {
  const out = { at: new Date().toISOString() };
  // 1. revenueAnalytics
  const ra = await db.collection("opsConfig").doc("revenueAnalytics").get(); reads++;
  const R = ra.exists ? ra.data() : {};
  out.ra = { monthTracking: R.monthTracking || null, updatedAt: R.updatedAt || R.syncedAt || null, byShop: {} };
  SHOPS.forEach((s) => { const b = (R.byShop || {})[s]; if (b) out.ra.byShop[s] = pick(b, ["revenueByDay","hhsRevenueByDay","orderCountByDay","lineCountByDay","employees"]); });
  // 2. month docs
  out.months = {};
  const ms = await db.collection("opsConfig").doc("revenueAnalyticsMonths").collection("months").get();
  ms.forEach((d) => { reads++; const x = d.data(); const bs = {}; SHOPS.forEach((s) => { if (x.byShop && x.byShop[s]) bs[s] = x.byShop[s]; }); out.months[d.id] = { ...x, byShop: bs }; });
  // 3. employee plan
  out.emp = [];
  for (const m of ["2026-09","2026-10","2026-11"]) {
    const sn = await db.collection("externalEmployeePlan").where("planMonth", "==", m).get();
    sn.forEach((d) => { reads++; const x = d.data(); const sc = x.ShopCode || x.shopCode || x.ShopID || ""; if (!sc || SS.has(sc)) out.emp.push(x); });
  }
  // 4. hàng hệ số
  out.hhs = {};
  await stream(db.collection("externalPointSalesProducts"), (d) => { const x = d.data(); if (SS.has(x.shopCode)) (out.hhs[x.shopCode] || (out.hhs[x.shopCode] = {}))[x.productID] = x.ratio; });
  // 5. lines Oct–Nov
  const L = {}, LS = {}, LE = {}, LOT = {}, KH = {}; const names = {};
  await stream(db.collection("externalSalesLines").where("syncDate", ">=", "2026-10-01"), (d) => {
    const l = d.data(); if (!SS.has(l.shopCode)) return;
    const m = (l.syncDate || "").slice(0, 7); const pid = l.productID || "?"; const rev = Number(l.amountIncludingVAT) || Number(l.amount) || 0; const q = Number(l.quantity) || 0;
    names[pid] = l.productName;
    const k = l.shopCode + "|" + m + "|" + pid; const a = L[k] || (L[k] = { q: 0, r: 0, n: 0, u: {} }); a.q += q; a.r += rev; a.n++; a.u[l.unitOfMeasure || ""] = (a.u[l.unitOfMeasure || ""] || 0) + q;
    const ks = l.shopCode + "|" + m; const b = LS[ks] || (LS[ks] = { lines: 0, rev: 0, neg: 0, hdr: {} }); b.lines++; if (rev >= 0) b.rev += rev; else b.neg += rev; b.hdr[l.headerID] = 1;
    const ke = l.shopCode + "|" + m + "|" + (l.salesName || ""); const e = LE[ke] || (LE[ke] = { rev: 0, hhs: 0, hdr: {} }); e.rev += rev; e.hdr[l.headerID] = 1; if (out.hhs[l.shopCode] && Math.abs((out.hhs[l.shopCode][pid] || 0) - 1) < 0.001) e.hhs += rev;
    if (m === "2026-11" && l.lotCode) { const kl = l.shopCode + "|" + pid + "|" + l.lotCode; LOT[kl] = (LOT[kl] || 0) + q; }
    if (KHOAN.has(pid)) { const kk = l.shopCode + "|" + pid + "|" + l.syncDate + "|" + (l.unitOfMeasure || ""); KH[kk] = (KH[kk] || 0) + q; }
  });
  Object.values(LS).forEach((b) => { b.orders = Object.keys(b.hdr).length; delete b.hdr; });
  Object.values(LE).forEach((b) => { b.orders = Object.keys(b.hdr).length; delete b.hdr; });
  out.lines = L; out.lineShop = LS; out.lineEmp = LE; out.lotSoldNov = LOT; out.khoanDaily = KH; out.names = names;
  // 6. orders Sep–Nov (khách)
  const AMT = ["AmountIncludingVAT","TotalAmount","Amount","GrandTotal","TongTien"];
  const O = {}; const firstSeen = {}; const novCust = {}; let sampleKeys = null;
  await stream(db.collection("externalSalesOrders").where("syncDate", ">=", "2026-09-01"), (d) => {
    const o = d.data(); const s = o.shopCode; if (!SS.has(s)) return; if (!sampleKeys) sampleKeys = Object.keys(o);
    const m = (o.syncDate || "").slice(0, 7); const f = AMT.find((k) => typeof o[k] === "number"); const amt = f ? o[f] : 0;
    const k = s + "|" + m; const a = O[k] || (O[k] = { n: 0, amt: 0, noPhone: 0, cust: {}, bucket: {}, wd: {}, hr: {}, day: {} });
    a.n++; a.amt += amt; const day = o.syncDate; a.day[day] = (a.day[day] || [0, 0]); a.day[day][0]++; a.day[day][1] += amt;
    const bk = amt < 50000 ? "a<50" : amt < 100000 ? "b50-100" : amt < 200000 ? "c100-200" : amt < 500000 ? "d200-500" : "e>500"; a.bucket[bk] = a.bucket[bk] || [0, 0]; a.bucket[bk][0]++; a.bucket[bk][1] += amt;
    const wd = new Date(day + "T00:00:00Z").getUTCDay(); a.wd[wd] = a.wd[wd] || [0, 0]; a.wd[wd][0]++; a.wd[wd][1] += amt;
    const hh = String(o.OrderDate || "").slice(11, 13); a.hr[hh] = a.hr[hh] || [0, 0]; a.hr[hh][0]++; a.hr[hh][1] += amt;
    const ph = String(o.CustomerContact || "").replace(/\D/g, "").slice(-9);
    if (!ph || ph.length < 9) { a.noPhone++; return; }
    a.cust[ph] = a.cust[ph] || [0, 0]; a.cust[ph][0]++; a.cust[ph][1] += amt;
    const fk = s + "|" + ph; if (!firstSeen[fk] || day < firstSeen[fk]) firstSeen[fk] = day;
  });
  out.orderSampleKeys = sampleKeys;
  const OS = {};
  Object.entries(O).forEach(([k, a]) => {
    const [s, m] = k.split("|"); const cs = Object.entries(a.cust);
    let newC = 0, retC = 0, newAmt = 0, retAmt = 0, freq = { 1: 0, 2: 0, 3: 0, "4+": 0 };
    cs.forEach(([ph, v]) => { const fs = firstSeen[s + "|" + ph]; const isNew = fs >= m + "-01"; if (isNew) { newC++; newAmt += v[1]; } else { retC++; retAmt += v[1]; } const f = v[0] >= 4 ? "4+" : v[0]; freq[f]++; });
    // khách tháng trước không quay lại tháng này
    OS[k] = { n: a.n, amt: a.amt, noPhone: a.noPhone, uniqCust: cs.length, newC, retC, newAmt, retAmt, freq, bucket: a.bucket, wd: a.wd, hr: a.hr, day: a.day };
  });
  // churn: khách mua T10 có quay lại T11
  SHOPS.forEach((s) => { const o10 = O[s + "|2026-10"], o11 = O[s + "|2026-11"], o9 = O[s + "|2026-09"]; if (!o10 || !o11) return;
    const c10 = Object.keys(o10.cust), c11 = new Set(Object.keys(o11.cust)); const back = c10.filter((p) => c11.has(p)).length;
    let c9 = o9 ? Object.keys(o9.cust) : []; const c10s = new Set(c10); const back9 = c9.filter((p) => c10s.has(p)).length;
    OS[s + "|2026-11"].oct2nov = { oct: c10.length, back }; if (OS[s + "|2026-10"]) OS[s + "|2026-10"].sep2oct = { sep: c9.length, back: back9 };
    // top khách T10 (>=500k) không quay lại T11
    const lost = c10.filter((p) => !c11.has(p) && o10.cust[p][1] >= 500000); OS[s + "|2026-11"].lostVip = { n: lost.length, amt: lost.reduce((t, p) => t + o10.cust[p][1], 0) };
  });
  out.orders = OS;
  // 7. catalog for products sold
  out.cat = {};
  const pids = Object.keys(names);
  for (let i = 0; i < pids.length; i += 300) {
    const docs = await db.getAll(...pids.slice(i, i + 300).map((p) => db.collection("productCatalog").doc(String(p).replace(/\//g, "_"))));
    docs.forEach((d) => { reads++; if (d.exists) { const x = d.data(); out.cat[d.id] = pick(x, ["apiProductType","apiProductGroup","category","apiRetailUnit","apiOrderUnit","apiOrderUnitFactor","apiFlags"]); } });
  }
  // 8. expiry
  out.expiry = {};
  for (const s of SHOPS) { const d = await db.collection("externalInventoryExpiry").doc(s).get(); reads++; if (d.exists) out.expiry[s] = d.data(); }
  // 9. inventory metrics (aggregate)
  out.inv = {};
  await stream(db.collection("inventoryMetrics"), (d) => {
    const x = d.data(); const s = x.shopCode; if (!SS.has(s)) return;
    const a = out.inv[s] || (out.inv[s] = { status: {}, items: [] });
    const val = (Number(x.stockQty) || 0) * (Number(x.price) || 0);
    const st = x.stockStatus || "none"; a.status[st] = a.status[st] || [0, 0]; a.status[st][0]++; a.status[st][1] += val;
    if (x.isStockout || st === "URGENT_REPLENISH" || st === "DEAD_STOCK" || st === "OVERSTOCK" || KHOAN.has(x.productId) || (x.sales30 || 0) > 0)
      a.items.push(pick(x, ["productId","productName","unit","price","stockQty","sales30","sales60","sales90","weightedAds","velocityClass","stockStatus","isStockout","lostRevenuePerDay","lostRevenuePerDayRobust","daysOfInventory","doi","stockoutDays30","robustDailyRev"]));
  });
  // 10. weekly reports Nov
  out.weekly = [];
  const wr = await db.collection("weeklyReports").where("tuanNgay", ">=", "2026-10-26").get();
  wr.forEach((d) => { reads++; const x = d.data(); if (SS.has(x.shop)) out.weekly.push({ id: d.id, ...x }); });
  // 11. staff
  out.staff = [];
  const st = await db.collection("staff").get();
  st.forEach((d) => { reads++; const x = d.data(); if (SS.has(x.shop)) out.staff.push(pick(x, ["name","shop","role","status","resignDate","ngayNghi","startDate","active"])); });
  out.reads = reads;
  const raw = zlib.gzipSync(Buffer.from(JSON.stringify(out)));
  const key = crypto.randomBytes(32), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv); const enc = Buffer.concat([c.update(raw), c.final()]); const tag = c.getAuthTag();
  const ek = crypto.publicEncrypt({ key: PUB, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, key);
  fs.writeFileSync("tmp-t11/out.enc", Buffer.concat([Buffer.from([ek.length >> 8, ek.length & 255]), ek, iv, tag, enc]));
  console.log("reads", reads, "bytes", raw.length);
  process.exit(0);
})().catch((e) => { console.error("ERR", e && e.message); process.exit(1); });
