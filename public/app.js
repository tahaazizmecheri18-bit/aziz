import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut, createUserWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, collection, getDocs, query, where, limit } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBdbWoef9gVStJk6qA3QTgPOPKZxX05NDU",
  authDomain: "aziz-a85e3.firebaseapp.com",
  projectId: "aziz-a85e3",
  storageBucket: "aziz-a85e3.firebasestorage.app",
  messagingSenderId: "858056047517",
  appId: "1:858056047517:web:b86ac308db5fdfc2590d74"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

/* ================= ثوابت ================= */
const PROV = { Djezzy: "جيزي", Ooredoo: "أوريدو", Mobilis: "موبيليس" };
const BOXES = { box_general: "🏦 الصندوق العام", box_tobacco: "🚬 صندوق التبغ", box_flexy: "📱 صندوق الفليكسي" };
const CATS = { tobacco: "🚬 تبغ", cosmetics: "💄 كوسميتيك", other: "🛒 أخرى", flexy: "📱 فليكسي" };
const OWNER_ONLY = ["home", "stock", "settings"];
const DEF_TIERS = [{ min: 100, fee: 10 }, { min: 500, fee: 20 }, { min: 1000, fee: 50 }];

/* ================= أدوات ================= */
const $ = id => document.getElementById(id);
const clone = o => JSON.parse(JSON.stringify(o));
const uid = p => p + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const r2 = n => Math.round((+n || 0) * 100) / 100;
const r4 = n => Math.round((+n || 0) * 10000) / 10000;
const num = id => +($(id).value || 0);
const sum = (arr, f) => arr.reduce((s, x) => s + (+f(x) || 0), 0);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = n => (+n || 0).toLocaleString("ar-DZ", { maximumFractionDigits: 2 }) + " دج";
const pad = n => String(n).padStart(2, "0");
const ymd = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const today = () => ymd(new Date());
const daysIn = (y, m) => new Date(y, m + 1, 0).getDate();
const normCode = s => String(s ?? "").trim().replace(/[\s-]/g, "").replace(/^0+(?=\d)/, "");

function toast(m) {
  const t = $("toast");
  if(!t) return;
  t.textContent = m; t.classList.add("show");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("show"), 2400);
}

/* ================= الباركود ================= */
function genInternalBarcode() {
  for (let i = 0; i < 100; i++) {
    const rand = String(Math.floor(Math.random() * 1e9)).padStart(9, "0");
    const body = "200" + rand;
    const code = body + ean13CheckDigit(body);
    if (!S.products.some(p => normCode(p.barcode) === normCode(code))) return code;
  }
  const body = "200" + String(Date.now()).slice(-9).padStart(9, "0");
  return body + ean13CheckDigit(body);
}
function ean13CheckDigit(body12) {
  let s = 0;
  for (let i = 0; i < 12; i++) s += (+body12[i]) * (i % 2 === 0 ? 1 : 3);
  return String((10 - (s % 10)) % 10);
}
function barcodeTaken(code, exceptPid = null) {
  const c = normCode(code);
  if (!c) return null;
  return S.products.find(p => p.id !== exceptPid && normCode(p.barcode) === c) || null;
}
function findByBarcode(code) {
  const c = normCode(code);
  if (!c) return null;
  return S.products.find(p => normCode(p.barcode) === c) || null;
}

/* ================= الحالة ================= */
let S = {
  shopId: null, name: "محل", role: "owner", userId: null, userName: "المالك",
  products: [], sales: [], customers: [], payments: [], purchases: [], expenses: [],
  fixed: [], supPays: [], flexyBuys: [], users: [], expiresAt: null,
  comm: { Djezzy: clone(DEF_TIERS), Ooredoo: clone(DEF_TIERS), Mobilis: clone(DEF_TIERS) },
  audit: []
};

let cart = [], filter = "all", sessFilter = "all";

// دالة الحفظ في Firebase
async function save() {
  if (!S.shopId) return;
  try {
    await setDoc(doc(db, "shops", S.shopId), { 
      name: S.name, 
      staff: S.users,
      expiresAt: S.expiresAt 
    }, { merge: true });
    for (const p of S.products) await setDoc(doc(db, "shops", S.shopId, "products", p.id), p, { merge: true });
    for (const s of S.sales) await setDoc(doc(db, "shops", S.shopId, "sales", s.id), s, { merge: true });
    for (const c of S.customers) await setDoc(doc(db, "shops", S.shopId, "customers", c.id), c, { merge: true });
    for (const e of S.expenses) await setDoc(doc(db, "shops", S.shopId, "expenses", e.id), e, { merge: true });
    for (const f of S.fixed) await setDoc(doc(db, "shops", S.shopId, "fixed", f.id), f, { merge: true });
    for (const pu of S.purchases) await setDoc(doc(db, "shops", S.shopId, "purchases", pu.id), pu, { merge: true });
    for (const fb of S.flexyBuys) await setDoc(doc(db, "shops", S.shopId, "flexyBuys", fb.id), fb, { merge: true });
    for (const sp of S.supPays) await setDoc(doc(db, "shops", S.shopId, "supPays", sp.id), sp, { merge: true });
    for (const pm of S.payments) await setDoc(doc(db, "shops", S.shopId, "payments", pm.id), pm, { merge: true });
  } catch (e) { console.error("Save error:", e); }
}

// دالة التحميل من Firebase
async function loadFromFirebase(shopId) {
  try {
    const shopSnap = await getDoc(doc(db, "shops", shopId));
    if (!shopSnap.exists()) {
      await setDoc(doc(db, "shops", shopId), { name: "محل جديد", expiresAt: Date.now() + (7 * 24 * 60 * 60 * 1000) }); // 7 أيام تجريبية
      S.expiresAt = Date.now() + (7 * 24 * 60 * 60 * 1000);
    } else {
      const data = shopSnap.data();
      S.name = data.name || "محل";
      S.expiresAt = data.expiresAt || null;
      S.users = data.staff || [];
    }

    const getCol = async (col) => {
      const snap = await getDocs(collection(db, "shops", shopId, col));
      return snap.docs.map(d => d.data());
    };

    S.products = await getCol("products");
    S.sales = await getCol("sales");
    S.customers = await getCol("customers");
    S.expenses = await getCol("expenses");
    S.fixed = await getCol("fixed");
    S.purchases = await getCol("purchases");
    S.flexyBuys = await getCol("flexyBuys");
    S.supPays = await getCol("supPays");
    S.payments = await getCol("payments");

    // فحص الاشتراك
    if (S.role === "owner" && S.expiresAt && S.expiresAt < Date.now()) {
      $("blockScreen").classList.remove("hide");
      $("loginScreen").classList.add("hide");
      $("appScreen").classList.add("hide");
      $("blockMsg").textContent = `انتهى اشتراك ${S.name} في ${new Date(S.expiresAt).toLocaleDateString("ar-DZ")}`;
    } else {
      $("blockScreen").classList.add("hide");
    }
  } catch (e) { console.error("Load error:", e); toast("⚠️ خطأ في تحميل البيانات"); }
}

const me = () => ({ role: S.role, name: S.userName, id: S.userId });
const isOwner = () => S.role === "owner";
function audit(a) { S.audit.unshift({ date: new Date().toISOString(), by: me().name, a }); }
const P = id => S.products.find(p => p.id === id);
const catBox = c => c === "tobacco" ? "box_tobacco" : "box_general";

function setU(p, name, factor, price) {
  const u = p.units.find(x => x.name === name);
  if (u) { u.factor = factor; u.price = price; }
  else p.units.push({ name, factor, price });
  p.units.sort((a, b) => a.factor - b.factor);
}
function stockText(p) {
  let rem = p.stock; const parts = [];
  for (const u of [...p.units].filter(u => u.factor > 1).sort((a, b) => b.factor - a.factor)) {
    const n = Math.floor(rem / u.factor);
    if (n > 0) { parts.push(n + " " + u.name); rem = r2(rem - n * u.factor); }
  }
  if (rem > 0 || !parts.length) parts.push(r2(rem) + " " + p.base);
  return parts.join(" + ");
}

/* ================= الفترات والإحصائيات ================= */
function range(k) {
  const n = new Date(), s = new Date(n.getFullYear(), n.getMonth(), n.getDate());
  if (k === "today") return { from: s, to: n };
  if (k === "week") return { from: new Date(s.getTime() - 6 * 864e5), to: n };
  if (k === "month") return { from: new Date(n.getFullYear(), n.getMonth(), 1), to: n };
  return { from: new Date(0), to: n };
}
const inR = (iso, r) => { const d = new Date(iso); return d >= r.from && d <= r.to; };

function fixedShare(r) {
  if (!S.fixed.length) return 0;
  const earliest = S.fixed.map(f => f.start).sort()[0];
  let d = new Date(Math.max(r.from.getTime(), new Date(earliest + "T00:00:00").getTime()));
  d = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const end = new Date(Math.min(r.to.getTime(), Date.now()));
  let n = 0;
  for (let g = 0; d <= end && g < 4000; g++, d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    const k = ymd(d), m = daysIn(d.getFullYear(), d.getMonth());
    for (const f of S.fixed) if (f.start <= k && (!f.end || k <= f.end)) n += f.amount / m;
  }
  return r2(n);
}
function fixedShareByBox(box, untilIso = new Date()) {
  if (!S.fixed.length) return 0;
  const boxFixed = S.fixed.filter(f => f.box === box);
  if (!boxFixed.length) return 0;
  const earliest = boxFixed.map(f => f.start).sort()[0];
  let d = new Date(earliest + "T00:00:00");
  d = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const end = new Date(untilIso);
  let n = 0;
  for (let g = 0; d <= end && g < 4000; g++, d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    const k = ymd(d), m = daysIn(d.getFullYear(), d.getMonth());
    for (const f of boxFixed) if (f.start <= k && (!f.end || k <= f.end)) n += f.amount / m;
  }
  return r2(n);
}

function stats(k) {
  const r = range(k);
  const sales = S.sales.filter(s => s.status === "closed" && inR(s.closedAt, r));
  const rets = S.sales.filter(s => s.status === "returned" && inR(s.returnedAt || s.closedAt, r));
  const rev = sum(sales, s => s.total), cogs = sum(sales, s => s.cogs), gross = r2(rev - cogs);
  const exp = sum(S.expenses.filter(e => inR(e.date, r)), e => e.amount);
  const fixed = fixedShare(r);
  const cats = {};
  for (const s of sales) for (const i of s.items) {
    const c = i.cat || "other";
    cats[c] = cats[c] || { rev: 0, cogs: 0 };
    cats[c].rev += i.total; cats[c].cogs += i.cogs;
  }
  const n = sales.length;
  return {
    rev: r2(rev), cogs: r2(cogs), gross, exp: r2(exp), fixed, net: r2(gross - exp - fixed),
    count: n, avg: n ? r2(rev / n) : 0, retCount: rets.length, retAmt: r2(sum(rets, s => s.total)),
    margin: rev ? r2(gross / rev * 100) : 0, cats
  };
}

/* ================= الصناديق والديون ================= */
function boxBal(b, untilIso = new Date()) {
  let v = 0;
  for (const s of S.sales) {
    if (s.status !== "closed" || s.payType !== "cash") continue;
    for (const i of s.items) if (i.box === b) v += i.total;
  }
  for (const s of S.sales) {
    if (s.status !== "returned" || s.payType !== "cash") continue;
    for (const i of s.items) if (i.box === b) v -= i.total;
  }
  for (const pm of S.payments) {
    const custSales = S.sales.filter(s => s.status === "closed" && s.payType === "credit" && s.customerId === pm.customerId);
    const totalDebt = sum(custSales, s => s.total);
    if (totalDebt <= 0) continue;
    const payRatio = pm.amount / totalDebt;
    for (const s of custSales) {
      for (const i of s.items) {
        if (i.box === b) v += i.total * payRatio;
      }
    }
  }
  for (const e of S.expenses) if (e.box === b) v -= e.amount;
  v -= fixedShareByBox(b, untilIso);
  for (const p of S.purchases) if (p.box === b) v -= p.total;
  for (const f of S.flexyBuys) if (f.box === b && f.type === "cash") v -= f.paid;
  if (b === "box_flexy") v -= sum(S.supPays, x => x.amount);
  return r2(v);
}

const custDebt = id => r2(
  sum(S.sales.filter(s => s.status === "closed" && s.customerId === id), s => s.total) -
  sum(S.payments.filter(p => p.customerId === id), p => p.amount)
);

function flexyStock(pv) {
  const b = S.flexyBuys.filter(x => x.provider === pv);
  const face = sum(b, x => x.face), paid = sum(b, x => x.paid);
  let sold = 0;
  for (const s of S.sales) if (s.status === "closed")
    for (const i of s.items) if (i.type === "flexy" && i.provider === pv) sold += i.face;
  return { rem: r2(face - sold), face, ratio: face ? paid / face : 0 };
}
function feeOf(pv, amt) {
  const t = [...S.comm[pv]].sort((a, b) => a.min - b.min);
  if (!t.length || amt < t[0].min) return null;
  let f = null;
  for (const x of t) if (amt >= x.min) f = x.fee;
  return f;
}
function supDebt(pv) {
  const c = sum(S.flexyBuys.filter(b => b.provider === pv && b.type === "credit"), b => b.paid);
  const p = sum(S.supPays.filter(x => x.provider === pv), x => x.amount);
  return r2(c - p);
}

/* ================= الماسح ================= */
let scanner = null, scanBusy = false, scanInto = null;

async function openScanner(target) {
  scanInto = target; scanBusy = false;
  $("camBox").innerHTML = '<div id="camReader"></div>';
  $("cam").classList.add("show");
  if (typeof Html5Qrcode === "undefined") { toast("⚠️ مكتبة الباركود غير متاحة"); closeScanner(); return; }
  try {
    scanner = new Html5Qrcode("camReader");
    await scanner.start({ facingMode: "environment" }, { fps: 12, qrbox: (w, h) => ({ width: Math.floor(Math.min(w, 500) * 0.9), height: Math.floor(Math.min(h, 500) * 0.35) }) }, onScan, () => {});
  } catch (e) { toast("⚠️ تعذر فتح الكاميرا"); closeScanner(); }
}
async function closeScanner() {
  $("cam").classList.remove("show");
  const sc = scanner; scanner = null;
  if (sc) { try { await sc.stop(); } catch (e) {} try { sc.clear(); } catch (e) {} }
}
async function onScan(text) {
  if (scanBusy) return;
  scanBusy = true;
  try {
    const code = String(text || "").trim(), target = scanInto;
    await closeScanner();
    if (!code) return;

    if (target === "sell") {
      const p = findByBarcode(code);
      go("cart");
      if (p) {
        if (p.units.length > 1) openUnits(p);
        else addProduct(p.id, 0);
      } else if (isOwner()) {
        showLink(code);
      } else {
        toast("❓ باركود غير مسجل");
      }
    } else if (target) {
      const existing = findByBarcode(code);
      if (existing) { toast("⚠️ الباركود مسجل: " + existing.name); return; }
      $(target).value = code;
      toast("📷 " + code);
    }
  } finally { scanBusy = false; }
}
function showLink(code) {
  const lb = $("linkBox");
  lb.classList.remove("hide");
  lb.innerHTML = `<h3>🔗 باركود غير مسجل: <span dir="ltr">${esc(code)}</span></h3>
    <div class="muted" style="margin-bottom:8px">اختر المنتج لربط هذا الباركود به</div>
    <select id="linkSel">${S.products.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select>
    <div class="row" style="margin-top:10px">
      <button class="primary" data-act="link" data-code="${esc(code)}">🔗 ربط</button>
      <button data-act="hideLink">إغلاق</button>
    </div>`;
}
function doLink(code) {
  if (!isOwner()) return;
  const pid = $("linkSel").value;
  const p = P(pid);
  if (!p) return;
  if (barcodeTaken(code, pid)) return toast("الباركود مسجل لمنتج آخر");
  p.barcode = code;
  audit("ربط باركود بـ " + p.name);
  $("linkBox").classList.add("hide");
  save(); renderAll(); toast("✅ تم الربط");
}
function openBar(pid) {
  const p = P(pid);
  sheet("🔢 باركود " + p.name, `
    <div class="field"><label>الباركود الحالي</label><input id="bcIn" dir="ltr" value="${esc(p.barcode || "")}" placeholder="امسح أو أدخل أو ولّد"></div>
    <div class="row"><button data-act="scan" data-target="bcIn">📷 مسح</button><button data-act="genBarcode" data-target="bcIn">🎲 توليد</button></div>
    <button class="wide primary" style="margin-top:10px" data-act="saveBar" data-pid="${pid}">حفظ</button>`);
}
function saveBar(pid) {
  const p = P(pid), c = $("bcIn").value.trim();
  if (!c) return toast("أدخل باركوداً");
  if (c === p.barcode) return toast("نفس الباركود");
  const taken = barcodeTaken(c, pid);
  if (taken) return toast("الباركود مستخدم: " + taken.name);
  p.barcode = c;
  audit("عدّل باركود " + p.name);
  closeSheet(); save(); renderAll(); toast("✅ تم");
}

/* ================= الورقة السفلية ================= */
function sheet(title, html) { $("shTitle").textContent = title; $("shBody").innerHTML = html; $("sheet").classList.add("show"); }
function closeSheet() { $("sheet").classList.remove("show"); }
function openUnits(p) {
  sheet(p.name, p.units.map((u, i) => `<button class="pill" data-act="unit" data-pid="${p.id}" data-idx="${i}">${esc(u.name)} — ${fmt(u.price)} <small>(متاح ${Math.floor(p.stock / u.factor)})</small></button>`).join(""));
}
function openPrice(pid) {
  const p = P(pid);
  sheet("✏️ أسعار " + p.name, p.units.map((u, i) => `<label class="lbl">${esc(u.name)} (دج)</label><input id="sp_${i}" type="number" value="${u.price}">`).join("") + `<button class="wide primary" style="margin-top:12px" data-act="savePrice" data-pid="${pid}">حفظ</button>`);
}
function savePrice(pid) {
  const p = P(pid);
  const np = p.units.map((u, i) => +($("sp_" + i).value || 0));
  if (np.some(x => !(x > 0))) return toast("سعر غير صالح");
  p.units.forEach((u, i) => u.price = np[i]);
  audit("عدّل أسعار " + p.name);
  closeSheet(); save(); renderAll(); toast("✅ تم");
  }
/* ================= الكاشير ================= */
function addProduct(pid, idx) {
  const p = P(pid);
  if (!p) return;
  if (idx == null && p.units.length > 1) return openUnits(p);
  const u = p.units[idx ?? 0];
  const e = cart.findIndex(i => i.type === "product" && i.pid === pid && i.unit === u.name);
  const have = e >= 0 ? cart[e].qty : 0;
  if (p.stock < inCartBase(pid, e) + (have + 1) * u.factor) return toast("مخزون غير كافٍ");
  if (e >= 0) cart[e].qty++;
  else cart.push({ type: "product", pid, name: p.name, unit: u.name, factor: u.factor, qty: 1, price: u.price, cost: p.avgCost, cat: p.category, box: catBox(p.category) });
  toast("🛒 " + p.name);
  renderAll();
}
function inCartBase(pid, skip) {
  return sum(cart.filter((i, j) => j !== skip && i.type === "product" && i.pid === pid), i => i.qty * i.factor);
}
function changeQty(i, d) {
  const it = cart[i];
  if (!it || it.type === "flexy") return;
  const n = it.qty + d;
  if (n <= 0) { cart.splice(i, 1); return renderAll(); }
  const p = P(it.pid);
  if (d > 0 && p && p.stock < inCartBase(it.pid, i) + n * it.factor) return toast("مخزون غير كافٍ");
  it.qty = n;
  renderAll();
}
function addFlexy() {
  const pv = $("fxProv").value, amt = Math.floor(num("fxAmt"));
  if (!(amt > 0)) return toast("أدخل المبلغ");
  const fee = feeOf(pv, amt);
  if (fee === null) return toast("المبلغ أقل من الحد الأدنى");
  const st = flexyStock(pv);
  if (!st.face) return toast("لا رصيد مشترى لهذا المزود");
  const inc = sum(cart.filter(i => i.type === "flexy" && i.provider === pv), i => i.face);
  if (st.rem - inc < amt) return toast("رصيد المزود غير كافٍ");
  cart.push({ type: "flexy", provider: pv, face: amt, name: "شحن " + PROV[pv] + " " + amt + " دج", unit: "شحن", factor: 1, qty: 1, price: amt + fee, cost: st.ratio * amt, cat: "flexy", box: "box_flexy" });
  $("fxAmt").value = "";
  toast("➕ شحن " + amt + " دج");
  renderAll();
}
function cartTotals() {
  const bx = {};
  let t = 0;
  for (const i of cart) { const lt = i.qty * i.price; t += lt; bx[i.box] = (bx[i.box] || 0) + lt; }
  return { t: r2(t), bx };
}
function checkout() {
  if (!cart.length) return toast("السلة فارغة");
  const u = me(), pt = $("payType").value, cid = $("saleCust").value;
  if (pt === "credit") {
    if (!(u.role === "owner" || u.credit)) return toast("غير مسموح بالدين");
    if (cart.some(i => i.type === "flexy")) return toast("الفليكسي نقداً فقط");
    if (!cid) return toast("اختر الزبون");
  }
  const need = {}, fneed = {};
  for (const i of cart) {
    if (i.type === "product") need[i.pid] = (need[i.pid] || 0) + i.qty * i.factor;
    else fneed[i.provider] = (fneed[i.provider] || 0) + i.face;
  }
  for (const pid in need) {
    const p = P(pid);
    if (!p || p.stock < need[pid]) return toast("مخزون غير كافٍ: " + (p ? p.name : ""));
    if (!p.barcode) p.barcode = genInternalBarcode();
  }
  for (const pv in fneed) if (flexyStock(pv).rem < fneed[pv]) return toast("رصيد " + PROV[pv] + " غير كافٍ");

  const items = cart.map(i => ({
    ...i, total: r2(i.qty * i.price),
    cogs: i.type === "flexy" ? r2(i.cost) : r2(i.qty * i.factor * i.cost),
    qtyBase: i.type === "flexy" ? 0 : i.qty * i.factor
  }));
  for (const i of items) if (i.type === "product") { const p = P(i.pid); p.stock = r2(p.stock - i.qtyBase); }

  const now = new Date().toISOString(), total = r2(sum(items, i => i.total));
  S.sales.unshift({
    id: uid("s"), date: now, closedAt: now, status: "closed", payType: pt,
    customerId: pt === "credit" ? cid : null, seller: u.name, sellerId: u.id,
    items, total, cogs: r2(sum(items, i => i.cogs))
  });
  audit("بيع بقيمة " + fmt(total));
  cart = [];
  $("payType").value = "cash";
  save(); renderAll(); toast("✅ تم البيع");
}
function hold() {
  if (!cart.length) return toast("السلة فارغة");
  S.sales.unshift({
    id: uid("s"), date: new Date().toISOString(), status: "open", payType: $("payType").value,
    customerId: $("saleCust").value || null, seller: me().name, sellerId: me().id,
    items: clone(cart), total: r2(sum(cart, i => i.qty * i.price))
  });
  cart = [];
  save(); renderAll(); toast("⏸ عُلّقت الفاتورة");
}
function resume(id) {
  const s = S.sales.find(x => x.id === id);
  if (!s) return;
  cart = clone(s.items);
  S.sales = S.sales.filter(x => x.id !== id);
  $("payType").value = s.payType || "cash";
  save(); go("cart"); toast("▶️ تم استئناف الفاتورة");
}
function voidSess(id) {
  const s = S.sales.find(x => x.id === id);
  if (!s || s.status !== "open") return;
  if (!isOwner() && s.sellerId !== me().id) return toast("غير مسموح");
  s.status = "voided";
  audit("ألغى فاتورة معلقة");
  save(); renderAll(); toast("تم الإلغاء");
}
function giveBack(id) {
  if (!isOwner()) return toast("للمالك فقط");
  const s = S.sales.find(x => x.id === id);
  if (!s || s.status !== "closed") return;
  if (!confirm("إرجاع هذه الفاتورة كاملة؟")) return;
  for (const i of s.items) if (i.type === "product") { const p = P(i.pid); if (p) p.stock = r2(p.stock + i.qtyBase); }
  s.status = "returned"; s.returnedAt = new Date().toISOString();
  audit("أرجع فاتورة " + fmt(s.total));
  save(); renderAll(); toast("↩️ تم الإرجاع");
}

/* ================= العرض ================= */
function renderCart() {
  if (!$("cartCount")) return;
  $("cartCount").textContent = cart.length ? "(" + cart.length + ")" : "";
  const t = cartTotals();
  $("cartTotal").textContent = fmt(t.t);
  $("cartList").innerHTML = cart.length ? cart.map((i, idx) => `
    <div class="line">
      <div><b>${esc(i.name)}</b><small>${esc(i.unit)} × ${fmt(i.price)} = ${fmt(i.qty * i.price)}</small></div>
      <div class="qty">
        ${i.type === "flexy" ? "" : `<button class="small" data-act="qty" data-i="${idx}" data-d="-1">−</button><span>${i.qty}</span><button class="small" data-act="qty" data-i="${idx}" data-d="1">+</button>`}
        <button class="small danger" data-act="rm" data-i="${idx}">✕</button>
      </div>
    </div>`).join("") : '<div class="empty">السلة فارغة</div>';
  $("boxPrev").innerHTML = Object.keys(BOXES).map(b => `<div class="bx"><small>${BOXES[b]}</small><b>${fmt(t.bx[b] || 0)}</b></div>`).join("");
}
function fxPrev() {
  if (!$("fxProv") || !$("fxAmt")) return;
  const pv = $("fxProv").value, a = Math.floor(num("fxAmt")), st = flexyStock(pv);
  if (!a) { $("fxPrev").textContent = "المتاح لدى المزود: " + fmt(st.rem); return; }
  const f = feeOf(pv, a);
  $("fxPrev").innerHTML = f === null ? "⚠️ أقل من الحد الأدنى" : `العمولة <b>${f} دج</b> — يدفع الزبون <b>${fmt(a + f)}</b> — المتاح: ${fmt(st.rem)}`;
}
function renderCartAll() {
  renderCart();
  const cs = $("saleCust"), cur = cs.value;
  cs.innerHTML = '<option value="">-- اختر زبوناً --</option>' + S.customers.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (دين: ${fmt(custDebt(c.id))})</option>`).join("");
  cs.value = cur;
  const canCredit = isOwner() || (me() && me().credit);
  const credOpt = $("payType").querySelector('[value="credit"]');
  if (credOpt) credOpt.disabled = !canCredit;
  if (!canCredit) $("payType").value = "cash";
  $("custBox").classList.toggle("hide", $("payType").value !== "credit");
  fxPrev();
}
function renderProducts() {
  if (!$("search")) return;
  const q = $("search").value.trim().toLowerCase(), qc = normCode(q);
  let h = "";
  if (filter !== "flexy") for (const p of S.products) {
    if (filter !== "all" && p.category !== filter) continue;
    const bcMatch = qc && p.barcode && normCode(p.barcode).includes(qc);
    if (q && !p.name.toLowerCase().includes(q) && !bcMatch) continue;
    const low = p.stock <= (p.minStock || 10), exp = p.expiry && p.expiry < today();
    h += `<div class="pcard ${low ? "low" : ""} ${exp ? "expired" : ""}" data-act="add" data-pid="${p.id}">
      <div class="ptag">${CATS[p.category] || ""}</div><b>${esc(p.name)}</b>
      <small>${p.units.map(u => esc(u.name) + ": " + fmt(u.price)).join(" · ")}</small>
      <span class="stk">📦 ${esc(stockText(p))}</span>
      ${p.barcode ? `<span class="badge" dir="ltr">🔢 ${esc(p.barcode)}</span>` : '<span class="badge warn">بلا باركود</span>'}
      ${exp ? '<span class="badge bad">منتهي</span>' : ""}${low ? '<span class="badge warn">منخفض</span>' : ""}
    </div>`;
  }
  if (filter === "all" || filter === "flexy") for (const pv of Object.keys(PROV)) {
    if (q && !PROV[pv].includes(q) && !pv.toLowerCase().includes(q)) continue;
    h += `<div class="pcard flexy" data-act="flexy" data-prov="${pv}">
      <div class="ptag">📱 فليكسي</div><b>${PROV[pv]}</b>
      <small>شحن حسب المبلغ — عمولة حسب الشريحة</small>
      <span class="stk">المتاح: ${fmt(flexyStock(pv).rem)}</span></div>`;
  }
  $("grid").innerHTML = h || '<div class="empty">لا منتجات</div>';
}
function renderSessions() {
  if (!$("sessList")) return;
  const o = isOwner(), u = me();
  const LBL = { open: "⏸ معلقة", closed: "✅ مغلقة", voided: "❌ ملغاة", returned: "↩️ مرتجعة" };
  const list = S.sales.filter(s => (o || s.sellerId === u.id) && (sessFilter === "all" || s.status === sessFilter));
  $("sessList").innerHTML = list.slice(0, 100).map(s => {
    const tot = s.total ?? r2(sum(s.items, i => i.qty * i.price));
    const names = s.items.map(i => esc(i.name) + " ×" + i.qty).join("، ");
    let acts = "";
    if (s.status === "open") {
      acts = `<button class="small primary" data-act="resume" data-id="${s.id}">استئناف</button>`;
      if (o || s.sellerId === u.id) acts += ` <button class="small danger" data-act="voidS" data-id="${s.id}">إلغاء</button>`;
    }
    if (s.status === "closed" && o) acts = `<button class="small danger" data-act="giveBack" data-id="${s.id}">↩️ إرجاع</button>`;
    return `<div class="line"><div><b>${fmt(tot)}</b> <span class="badge">${LBL[s.status]}</span> <span class="badge">${s.payType === "credit" ? "📝 دين" : "💵 نقداً"}</span>
        <small>${names}</small><small>${new Date(s.date).toLocaleString("ar-DZ", { dateStyle: "short", timeStyle: "short" })} — ${esc(s.seller)}</small></div>
      <div class="qty">${acts}</div></div>`;
  }).join("") || '<div class="empty">لا جلسات</div>';
}
function renderHome() {
  if (!$("kpis")) return;
  const st = stats($("homePeriod").value);
  const k = (l, v, c = "") => `<div class="kpi"><small>${l}</small><b class="${c}">${v}</b></div>`;
  $("kpis").innerHTML = k("🧾 المبيعات", fmt(st.rev), "info") + k("💹 الربح الإجمالي", fmt(st.gross), "pos") + k("💸 المصاريف", fmt(st.exp + st.fixed), "neg") + k("📈 صافي الربح", fmt(st.net), st.net >= 0 ? "pos" : "neg") + k("🧮 عدد الفواتير", st.count) + k("🧾 متوسط الفاتورة", fmt(st.avg)) + k("📊 هامش الربح", st.margin + " %") + k("↩️ المرتجعات", st.retCount + " · " + fmt(st.retAmt), "warn");
  const max = Math.max(1, ...Object.values(st.cats).map(c => c.rev));
  $("catBars").innerHTML = Object.keys(CATS).filter(c => st.cats[c]).map(c => {
    const x = st.cats[c];
    return `<div class="bar"><div class="bl"><span>${CATS[c]}</span><span>${fmt(x.rev)} · ربح ${fmt(x.rev - x.cogs)}</span></div><div class="bt"><i style="width:${(x.rev / max * 100).toFixed(0)}%"></i></div></div>`;
  }).join("") || '<div class="empty">لا مبيعات في هذه الفترة</div>';
  $("boxBal").innerHTML = Object.keys(BOXES).map(b => `<div class="line"><b>${BOXES[b]}</b><b class="${boxBal(b) >= 0 ? "pos" : "neg"}">${fmt(boxBal(b))}</b></div>`).join("");
}

/* ================= الشراء ================= */
function isTobaccoSelected() {
  const pid = $("pProd").value;
  if (pid === "__new") return $("pCat").value === "tobacco";
  const p = P(pid); return p && p.category === "tobacco";
}
function syncPurchase() {
  if (!$("pProd")) return;
  const pid = $("pProd").value;
  const isNew = pid === "__new";
  $("pNew").classList.toggle("hide", !isNew);
  const tob = isTobaccoSelected();
  $("pTobFields").classList.toggle("hide", !tob); $("pSimpleFields").classList.toggle("hide", tob);
  $("pTobPrices").classList.toggle("hide", !tob); $("pSimplePrices").classList.toggle("hide", tob);
  purPrev();
}
function purPrev() {
  if (!$("pUnitName")) return;
  const tob = isTobaccoSelected();
  const unitName = $("pUnitName").value.trim() || (tob ? "غرطوشة" : "وحدة");
  const units = Math.floor(num("pUnits")), unitCost = r2(num("pUnitCost"));
  if (tob) {
    const boxes = Math.floor(num("pTobBoxes")) || 10, cigsPerBox = Math.floor(num("pTobCigs")) || 20;
    const cigsPerCart = boxes * cigsPerBox;
    if (!units || !(unitCost > 0)) { $("pPurPrev").textContent = "أدخل عدد الوحدات وسعر الوحدة"; return; }
    const totalCigs = units * cigsPerCart, totalCost = r2(units * unitCost), costCig = r4(unitCost / cigsPerCart), costBox = r2(costCig * cigsPerBox);
    $("pPurPrev").innerHTML = `💡 <b>${units} ${esc(unitName)}</b> = <b>${units * boxes} علبة</b> = <b>${totalCigs} سيجارة</b><br>تكلفة إجمالية: <b>${fmt(totalCost)}</b> — تكلفة السيجارة: <b>${fmt(costCig)}</b> — تكلفة العلبة: <b>${fmt(costBox)}</b>`;
  } else {
    const upp = Math.floor(num("pUpp"));
    if (!units || !upp || !(unitCost > 0)) { $("pPurPrev").textContent = "أدخل عدد الوحدات والقطع"; return; }
    const totalPieces = units * upp, totalCost = r2(units * unitCost), costPerPiece = r2(unitCost / upp);
    $("pPurPrev").innerHTML = `💡 <b>${units} ${esc(unitName)}</b> = <b>${totalPieces} قطعة</b> — تكلفة إجمالية <b>${fmt(totalCost)}</b><br>تكلفة القطعة: <b>${fmt(costPerPiece)}</b>`;
  }
}
function renderPurchaseForm() {
  if (!isOwner() || !$("pProd")) return;
  const curPid = $("pProd").value;
  $("pProd").innerHTML = '<option value="__new">➕ منتج جديد</option>' + S.products.map(p => `<option value="${esc(p.id)}"${p.id === curPid ? " selected" : ""}>${esc(p.name)}</option>`).join("");
  syncPurchase();
}
function savePurchase() {
  if (!isOwner()) return;
  const pid = $("pProd").value, isNew = pid === "__new", tob = isTobaccoSelected();
  const unitName = $("pUnitName").value.trim(), units = Math.floor(num("pUnits")), unitCost = r2(num("pUnitCost"));
  const min = Math.max(0, Math.floor(num("pMin") || 10)), exp = $("pExp").value || null, box = $("pBox").value;
  let barcode = $("pBarcode").value.trim();
  if (!(units > 0) || !(unitCost > 0) || !unitName) return toast("أكمل البيانات");
  let totalPieces, costPerPiece, boxes = 0, cigsPerBox = 0, cigsPerCart = 0;
  let priceCig = 0, priceBox = 0, priceCart = 0, priceBase = 0, priceUnit = 0;
  if (tob) {
    boxes = Math.floor(num("pTobBoxes")) || 10; cigsPerBox = Math.floor(num("pTobCigs")) || 20; cigsPerCart = boxes * cigsPerBox;
    priceCig = r2(num("pPriceCig")); priceBox = r2(num("pPriceBox")); priceCart = r2(num("pPriceCart"));
    totalPieces = units * cigsPerCart; costPerPiece = r4(unitCost / cigsPerCart);
  } else {
    const upp = Math.floor(num("pUpp")); priceBase = r2(num("pPriceBase")); priceUnit = r2(num("pPriceUnit"));
    totalPieces = units * upp; costPerPiece = r4(unitCost / upp);
  }
  const totalCost = r2(units * unitCost);
  let p;
  if (isNew) {
    const name = $("pName").value.trim(), base = $("pBase").value.trim();
    if (!name || !base) return toast("أدخل اسم المنتج");
    p = { id: uid("p"), name, category: $("pCat").value, barcode: barcode || genInternalBarcode(), base, stock: 0, avgCost: 0, minStock: min, expiry: null, units: [] };
    S.products.push(p);
  } else {
    p = P(pid);
    if (barcode) p.barcode = barcode;
  }
  p.avgCost = r4((p.stock * p.avgCost + totalCost) / (p.stock + totalPieces));
  p.stock = r2(p.stock + totalPieces); p.minStock = min; if (exp) p.expiry = exp;
  if (tob) {
    setU(p, "Cigarette", 1, priceCig); setU(p, "Boîte", cigsPerBox, priceBox); setU(p, unitName, cigsPerCart, priceCart > 0 ? priceCart : r2(priceBox * boxes));
  } else {
    setU(p, p.base, 1, priceBase); if (p.base !== unitName) setU(p, unitName, Math.floor(num("pUpp")), priceUnit > 0 ? priceUnit : r2(priceBase * Math.floor(num("pUpp"))));
  }
  S.purchases.unshift({ id: uid("b"), date: new Date().toISOString(), pid: p.id, name: p.name, unitName, units, qty: totalPieces, upp: tob ? cigsPerCart : Math.floor(num("pUpp")), tob: !!tob, boxes: tob ? boxes : 0, cigsPerBox: tob ? cigsPerBox : 0, unitCost, total: totalCost, box, by: me().name });
  audit(`شراء ${units} ${unitName} من ${p.name}`);
  save(); renderAll(); toast(`✅ أُضيف ${totalPieces} ${p.base}`);
}
function saveFlexyBuy() {
  if (!isOwner()) return;
  const pv = $("fbProv").value, face = Math.floor(num("fbFace")), paid = r2(num("fbPaid")), type = $("fbType").value;
  if (!(face > 0) || !(paid > 0)) return toast("أدخل القيم");
  S.flexyBuys.unshift({ id: uid("fb"), provider: pv, face, paid, type, box: "box_flexy", date: new Date().toISOString() });
  save(); renderAll(); toast("✅ تم");
}
function paySup(pv) {
  if (!isOwner()) return;
  const amt = r2(+($("sp_" + pv)?.value || 0)), d = supDebt(pv);
  if (!(amt > 0) || amt > d + 0.001) return toast("مبلغ غير صالح");
  S.supPays.unshift({ id: uid("sp"), provider: pv, amount: amt, date: new Date().toISOString() });
  save(); renderAll(); toast("✅ تم السداد");
}
function renderCommRows() {
  if (!$("cmProv")) return;
  const pv = $("cmProv").value, t = [...S.comm[pv]].sort((a, b) => a.min - b.min);
  $("cmRows").innerHTML = t.map((x, i) => `<div class="grid2"><div class="field"><label>من (دج)</label><input class="cmMin" type="number" value="${x.min}"></div><div class="field"><label>العمولة (دج)</label><input class="cmFee" type="number" value="${x.fee}"></div></div>`).join("");
}
function saveComm() {
  if (!isOwner()) return;
  const pv = $("cmProv").value;
  const mins = [...document.querySelectorAll(".cmMin")].map(i => +i.value), fees = [...document.querySelectorAll(".cmFee")].map(i => +i.value);
  const tiers = [];
  for (let i = 0; i < mins.length; i++) tiers.push({ min: Math.floor(mins[i]), fee: r2(fees[i]) });
  S.comm[pv] = tiers.sort((a, b) => a.min - b.min);
  save(); renderAll(); toast("✅ تم");
}
function renderStock() {
  if (!isOwner() || !$("stockList")) return;
  renderPurchaseForm();
  $("stockList").innerHTML = S.products.map(p => `<div class="line"><div><b>${esc(p.name)}</b> <span class="badge">${CATS[p.category] || ""}</span><small>${p.units.map(u => esc(u.name) + ": " + fmt(u.price)).join(" · ")}</small><small>📦 ${esc(stockText(p))} — تكلفة: ${fmt(p.avgCost)}</small></div><div class="qty"><button class="small" data-act="editPrice" data-pid="${p.id}">✏️ السعر</button><button class="small" data-act="editBar" data-pid="${p.id}">🔢</button></div></div>`).join("") || '<div class="empty">لا منتجات</div>';
  $("supList").innerHTML = Object.keys(PROV).map(pv => { const st = flexyStock(pv), d = supDebt(pv); return `<div class="line"><div><b>${PROV[pv]}</b><small>المتاح: ${fmt(st.rem)}</small><small>دين: <b class="${d > 0 ? "warn" : "pos"}">${fmt(d)}</b></small></div>${d > 0 ? `<div class="qty"><input id="sp_${pv}" type="number" placeholder="مبلغ" style="width:80px"><button class="small primary" data-act="supPay" data-p="${pv}">سداد</button></div>` : ""}</div>`; }).join("");
  $("purList").innerHTML = S.purchases.slice(0, 15).map(p => `<div class="line"><div><b>${esc(p.name)}</b><small>${p.units} ${esc(p.unitName)} = ${p.qty} ${esc(p.base||"")}</small></div><b class="neg">${fmt(p.total)}</b></div>`).join("") || '<div class="empty">لا مشتريات</div>';
}
function renderSettings() {
  if (!isOwner() || !$("usersList")) return;
  $("usersList").innerHTML = (S.users||[]).map(u => `<div class="line"><div><b>${esc(u.name)}</b> <span class="badge">${u.role === "owner" ? "مالك" : "عامل"}</span>${u.code ? `<small style="color:var(--g)">كود الدعوة: ${u.code}</small>` : ''}</div></div>`).join("");
  $("custList").innerHTML = S.customers.map(c => { const d = custDebt(c.id); return `<div class="line"><div><b>${esc(c.name)}</b><small>الدين: <b class="${d > 0 ? "warn" : "pos"}">${fmt(d)}</b></small></div>${d > 0 ? `<div class="qty"><input id="pay_${c.id}" type="number" placeholder="مبلغ" style="width:80px"><button class="small primary" data-act="pay" data-id="${c.id}">سداد</button></div>` : ""}</div>`; }).join("") || '<div class="empty">لا زبائن</div>';
  $("fixList").innerHTML = S.fixed.map(f => `<div class="line"><div><b>${esc(f.title)}</b><small>${fmt(f.amount)} شهرياً</small></div><div class="qty"><button class="small danger" data-act="fixStop" data-id="${f.id}">⛔ إيقاف</button></div></div>`).join("") || '<div class="empty">لا مصاريف</div>';
  $("exList").innerHTML = S.expenses.slice(0, 15).map(e => `<div class="line"><div><b>${esc(e.title)}</b></div><b class="neg">${fmt(e.amount)}</b></div>`).join("") || '<div class="empty">لا مصاريف</div>';
  $("auditList").innerHTML = S.audit.slice(0, 20).map(a => `<div class="line"><div><b>${esc(a.by)}</b><small>${esc(a.a)}</small></div></div>`).join("") || '<div class="empty">فارغ</div>';
}
function addCust() { const name = $("cName").value.trim(); if (!name) return toast("أدخل الاسم"); S.customers.push({ id: uid("c"), name, phone: $("cPhone").value.trim() }); save(); renderAll(); toast("✅ تم"); }
function payCust(id) { const amt = r2(+($("pay_" + id)?.value || 0)), d = custDebt(id); if (!(amt > 0) || amt > d + 0.001) return toast("مبلغ غير صالح"); S.payments.unshift({ id: uid("pm"), customerId: id, amount: amt, date: new Date().toISOString() }); save(); renderAll(); toast("✅ تم"); }
function addFixed() { const t = $("fixTitle").value.trim(), a = r2(num("fixAmt")); if (!t || !(a > 0)) return toast("أدخل البند والمبلغ"); S.fixed.push({ id: uid("f"), title: t, amount: a, box: $("fixBox").value, start: $("fixStart").value || today(), end: null }); save(); renderAll(); toast("✅ تم"); }
function stopFixed(id) { const f = S.fixed.find(x => x.id === id); if (f && !f.end) { f.end = today(); save(); renderAll(); toast("⛔ تم"); } }
function addExp() { const a = r2(num("exAmt")); if (!(a > 0)) return toast("أدخل المبلغ"); S.expenses.unshift({ id: uid("e"), date: new Date().toISOString(), title: $("exTitle").value, amount: a, box: $("exBox").value, note: $("exNote").value.trim() }); save(); renderAll(); toast("✅ تم"); }

// إضافة العامل (توليد كود)
async function addUser() {
  if (!isOwner()) return;
  const n = $("uName").value.trim();
  if (!n) return toast("أدخل الاسم");
  
  const code = "W-" + Math.random().toString(36).substring(2, 7).toUpperCase();
  const newStaff = { id: uid("w"), name: n, role: "staff", code: code, active: true, credit: $("uCredit").value === "true" };
  
  S.users = S.users || [];
  S.users.push(newStaff);
  
  await setDoc(doc(db, "shops", S.shopId), { staff: S.users }, { merge: true });
  
  audit("أضاف عاملاً: " + n);
  $("uName").value = "";
  renderAll();
  alert(`✅ تم إضافة العامل: ${n}\n\nكود الدعوة الخاص به هو:\n${code}\n\nأعطِ هذا الكود للعامل ليسجل به.`);
}

// تسجيل دخول العمال
$("goToStaffLogin")?.addEventListener("click", () => {
  $("loginScreen").classList.add("hide");
  $("staffAuthScreen").classList.remove("hide");
});
$("backToOwnerLoginBtn")?.addEventListener("click", () => {
  $("staffAuthScreen").classList.add("hide");
  $("loginScreen").classList.remove("hide");
});
$("showStaffRegisterBtn")?.addEventListener("click", () => {
  $("staffLoginForm").classList.add("hide");
  $("staffRegisterForm").classList.remove("hide");
});
$("backToStaffLoginBtn")?.addEventListener("click", () => {
  $("staffRegisterForm").classList.add("hide");
  $("staffLoginForm").classList.remove("hide");
});

// دالة الدخول للعامل
$("staffLoginBtn")?.addEventListener("click", async () => {
  const username = $("staffUsername").value.trim().toLowerCase();
  const password = $("staffPassword").value;
  if (!username || !password) return toast("أدخل البيانات");
  
  try {
    const fakeEmail = `${username}@madhal.app`;
    const cred = await signInWithEmailAndPassword(auth, fakeEmail, password);
    
    const userSnap = await getDoc(doc(db, "users", cred.user.uid));
    if (!userSnap.exists() || userSnap.data().role !== 'staff') {
      await signOut(auth);
      throw new Error("هذا الحساب ليس حساب عامل");
    }
    
    S.shopId = userSnap.data().shopId;
    S.role = 'staff';
    S.userName = userSnap.data().name;
    S.userId = cred.user.uid;
    
    await loadFromFirebase(S.shopId);
    $("staffAuthScreen").classList.add("hide");
    $("appScreen").classList.remove("hide");
    initSelects(); renderAll();
    toast("✅ مرحباً بك");
  } catch (e) {
    $("staffAuthError").textContent = e.message;
  }
});

// دالة تسجيل عامل جديد
$("staffRegisterBtn")?.addEventListener("click", async () => {
  const username = $("regStaffUsername").value.trim().toLowerCase();
  const password = $("regStaffPassword").value;
  const code = $("regStaffCode").value.trim().toUpperCase();
  
  if (!username || !password || !code) return toast("أدخل جميع البيانات");
  if (password.length < 6) return toast("كلمة السر 6 أحرف على الأقل");
  
  try {
    const shopsSnap = await getDocs(collection(db, "shops"));
    let targetShop = null;
    
    for (const shopDoc of shopsSnap.docs) {
      const shopData = shopDoc.data();
      if (shopData.staff && shopData.staff.some(s => s.code === code && s.active)) {
        targetShop = { id: shopDoc.id, staff: shopData.staff.find(s => s.code === code) };
        break;
      }
    }
    
    if (!targetShop) throw new Error("كود الدعوة غير صحيح أو مستخدم");
    
    const fakeEmail = `${username}@madhal.app`;
    const userCred = await createUserWithEmailAndPassword(auth, fakeEmail, password);
    
    await setDoc(doc(db, "users", userCred.user.uid), {
      shopId: targetShop.id,
      role: "staff",
      name: targetShop.staff.name,
      active: true
    });
    
    const updatedStaff = targetShop.staff.map(s => s.code === code ? { ...s, code: null } : s);
    await setDoc(doc(db, "shops", targetShop.id), { staff: updatedStaff }, { merge: true });
    
    toast("✅ تم إنشاء الحساب! جاري الدخول...");
    setTimeout(() => { location.reload(); }, 1500);
    
  } catch (e) {
    $("staffAuthError").textContent = e.message;
  }
});

/* ================= التنقل ================= */
function go(sec) {
  if (!isOwner() && OWNER_ONLY.includes(sec)) sec = "products";
  document.querySelectorAll(".sec").forEach(s => s.classList.toggle("active", s.id === "sec-" + sec));
  document.querySelectorAll("[data-nav]").forEach(t => t.classList.toggle("on", t.dataset.nav === sec));
  renderAll(); window.scrollTo(0, 0);
}
function renderAll() {
  if (!$("roleTxt")) return;
  const o = isOwner(), u = me();
  $("roleTxt").textContent = (o ? "👑 " : "👷 ") + u.name + " — " + (o ? "مالك" : "عامل");
  document.querySelectorAll(".owner-only").forEach(x => x.classList.toggle("hide", !o));
  const cur = (document.querySelector(".sec.active") || { id: "sec-products" }).id.slice(4);
  if (!o && OWNER_ONLY.includes(cur)) return go("products");
  const R = { home: renderHome, products: renderProducts, cart: renderCartAll, sessions: renderSessions, stock: renderStock, settings: renderSettings };
  try { if (R[cur]) R[cur](); } catch (err) { console.error(err); }
}
function initSelects() {
  if ($("fxProv")) $("fxProv").innerHTML = Object.keys(PROV).map(p => `<option value="${p}">${PROV[p]}</option>`).join("");
  if ($("fbProv")) $("fbProv").innerHTML = Object.keys(PROV).map(p => `<option value="${p}">${PROV[p]}</option>`).join("");
  if ($("cmProv")) $("cmProv").innerHTML = Object.keys(PROV).map(p => `<option value="${p}">${PROV[p]}</option>`).join("");
  renderCommRows();
}

/* ================= الأحداث ================= */
document.addEventListener("click", e => {
  const nav = e.target.closest("[data-nav]");
  if (nav) { go(nav.dataset.nav); return; }
  const chip = e.target.closest("[data-chip]");
  if (chip) { filter = chip.dataset.chip; document.querySelectorAll("[data-chip]").forEach(c => c.classList.toggle("on", c === chip)); renderProducts(); return; }
  const sf = e.target.closest("[data-sf]");
  if (sf) { sessFilter = sf.dataset.sf; document.querySelectorAll("[data-sf]").forEach(c => c.classList.toggle("on", c === sf)); renderSessions(); return; }
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const d = b.dataset;
  if (d.act === "genBarcode") { const t = $(d.target); if (!t) return; t.value = genInternalBarcode(); toast("🎲 مولّد"); return; }
  const A = {
    add: () => addProduct(d.pid), unit: () => { closeSheet(); addProduct(d.pid, +d.idx); }, flexy: () => { $("fxProv").value = d.prov; fxPrev(); go("cart"); },
    qty: () => changeQty(+d.i, +d.d), rm: () => { cart.splice(+d.i, 1); renderAll(); }, clearCart: () => { cart = []; renderAll(); },
    scan: () => openScanner(d.target), closeCam: () => closeScanner(), closeSheet: () => closeSheet(), addFlexy, hold, checkout, resume: () => resume(d.id),
    voidS: () => voidSess(d.id), giveBack: () => giveBack(d.id), savePurchase, saveFlexyBuy, supPay: () => paySup(d.p), saveComm,
    editPrice: () => openPrice(d.pid), savePrice: () => savePrice(d.pid), editBar: () => openBar(d.pid), saveBar: () => saveBar(d.pid),
    link: () => doLink(d.code), hideLink: () => $("linkBox").classList.add("hide"), addCust, pay: () => payCust(d.id),
    addFixed, fixStop: () => stopFixed(d.id), addExp, addUser
  };
  if (A[d.act]) A[d.act]();
});
document.addEventListener("input", e => {
  const k = e.target.dataset.prev;
  if (k === "pur") purPrev(); else if (k === "fx") fxPrev();
  if (e.target.id === "search") renderProducts();
});
document.addEventListener("change", e => {
  const id = e.target.id;
  if (id === "homePeriod") renderHome(); else if (id === "payType") renderCartAll();
  else if (id === "pProd" || id === "pCat") syncPurchase(); else if (id === "cmProv") renderCommRows();
  else if (id === "fxProv") fxPrev(); else if (id === "bkFile") importBk(e.target.files[0]);
});

/* ================= Auth & Init ================= */
$("loginBtn").onclick = async () => {
  $("loginError").textContent = "";
  try {
    const cred = await signInWithEmailAndPassword(auth, $("loginEmail").value, $("loginPassword").value);
    S.shopId = "shop_" + cred.user.uid.substring(0, 8);
    S.userId = cred.user.uid;
    S.role = "owner";
    S.userName = "المالك";
    await loadFromFirebase(S.shopId);
    $("loginScreen").classList.add("hide");
    $("appScreen").classList.remove("hide");
    initSelects(); renderAll(); toast("✅ تم الاتصال بالسحابة");
  } catch (e) { $("loginError").textContent = e.message; }
};
onAuthStateChanged(auth, async (user) => {
  if (user) {
    // تحقق مما إذا كان عاملاً أو مالكاً
    const userSnap = await getDoc(doc(db, "users", user.uid));
    if (userSnap.exists()) {
      const data = userSnap.data();
      S.shopId = data.shopId;
      S.role = data.role;
      S.userName = data.name || "مستخدم";
      S.userId = user.uid;
      await loadFromFirebase(S.shopId);
      $("loginScreen").classList.add("hide");
      $("staffAuthScreen").classList.add("hide");
      $("appScreen").classList.remove("hide");
      initSelects(); renderAll();
      return;
    }
    // إذا لم يوجد في users، فهو مالك جديد
    S.shopId = "shop_" + user.uid.substring(0, 8);
    S.userId = user.uid;
    S.role = "owner";
    S.userName = "المالك";
    await loadFromFirebase(S.shopId);
    $("loginScreen").classList.add("hide");
    $("staffAuthScreen").classList.add("hide");
    $("appScreen").classList.remove("hide");
    initSelects(); renderAll();
  } else {
    $("loginScreen").classList.remove("hide");
    $("staffAuthScreen").classList.add("hide");
    $("appScreen").classList.add("hide");
    $("blockScreen").classList.add("hide");
  }
});
$("blockLogout").onclick = () => signOut(auth);
