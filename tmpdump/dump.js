// Tạm thời: đọc số liệu báo cáo tuần (chỉ đọc), mã hoá kết quả. Sẽ xoá ngay sau khi chạy.
const admin=require("firebase-admin");
admin.initializeApp({credential:admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))});
const db=admin.firestore();
const SHOPS=['SHOP0072','SHOP0074','SHOP0089','SHOP0095','SHOP0121','SHOP0122','SHOP0163'];
const CODES=['TP08743','TH00915','TH09365','TB03839','TB06351','TB10247','TP05812','TC11365','TH11593','TH07797','TP11842','TP11841','TH11587','TC11922','TP11745','TB07337','TB10971','TH04028','TH11591','TP11845'];
const conv=v=>{ if(v&&typeof v.toDate==='function') return v.toDate().toISOString(); return v; };
const plain=o=>JSON.parse(JSON.stringify(o,(k,v)=>v&&v._seconds!==undefined&&v._nanoseconds!==undefined?new Date(v._seconds*1000).toISOString():v));
const pick=(o,re)=>{const r={};for(const k in o){if(re.test(k)){const v=o[k]; if(typeof v!=='object'||v===null||v.toDate) r[k]=conv(v);}}return r;};
(async()=>{
  const out={computedAt:new Date().toISOString()};
  const ra=(await db.doc('opsConfig/revenueAnalytics').get()).data()||{};
  out.rev={}; for(const s of SHOPS){const b=(ra.byShop||{})[s]||{}; out.rev[s]={rev:b.revenueByDay||{},hhs:b.hhsRevenueByDay||{},ord:b.orderCountByDay||{}};}
  out.raKeys=Object.keys(ra);
  out.exp={}; for(const s of SHOPS){const d=(await db.doc('externalInventoryExpiry/'+s).get()).data(); out.exp[s]=d?plain(d):null;}
  const u=await db.collection('inventoryMetrics').where('stockStatus','==','URGENT_REPLENISH').limit(800).get();
  out.urg=u.docs.map(d=>({_id:d.id,...plain(d.data())})).filter(x=>JSON.stringify(x).match(/SHOP0(072|074|089|095|121|122|163)/));
  out.wr={}; for(const t of ['2026-11-30','2026-12-07','2026-12-14']){const q=await db.collection('weeklyReports').where('tuanNgay','==',t).get(); out.wr[t]=q.docs.map(d=>({id:d.id,...plain(d.data())}));}
  const ep=await db.collection('externalEmployeePlan').where('planMonth','==','2026-12').get();
  out.emp=ep.docs.map(d=>({_id:d.id,...plain(d.data())}));
  out.lines=[]; out.lineKeys=null;
  const RE=/shop|product|unit|qty|quant|date|time|sales|header|invoice/i;
  for(let i=0;i<CODES.length;i+=10){const q=await db.collection('externalSalesLines').where('productID','in',CODES.slice(i,i+10)).get();
    for(const d of q.docs){const x=d.data(); if(!out.lineKeys) out.lineKeys=Object.keys(x); out.lines.push(pick(x,RE));}}
  out.inv=[]; out.invKeys=null;
  for(let i=0;i<CODES.length;i+=10){const q=await db.collection('externalInventory').where('ProductID','in',CODES.slice(i,i+10)).get();
    for(const d of q.docs){const x=d.data(); if(!out.invKeys) out.invKeys=Object.keys(x); out.inv.push(pick(x,RE));}}
  require('fs').writeFileSync('out.json',JSON.stringify(out));
  console.log('counts',out.urg.length,Object.values(out.wr).map(a=>a.length),out.emp.length,out.lines.length,out.inv.length);
})().catch(e=>{console.error('ERR',e.message);process.exit(1);});
