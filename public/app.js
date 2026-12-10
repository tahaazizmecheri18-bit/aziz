import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, updateDoc, collection, query, where, getDocs, addDoc, serverTimestamp, limit } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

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
const SCHEMA_VERSION = 4;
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
function ensureAllHaveBarcode() {
  let n = 0;
  for (const p of S.products) {
    if (!p.barcode || !normCode(p.barcode)) {
      p.barcode = genInternalBarcode();
      n++;
    }
  }
  return n;
}

/* ================= الحالة ================= */
let S = {
  shopId: "shop_001", // قيمة افتراضية مؤقتة
  name: "محل التجربة",
  expiresAt: null,
  role: "owner", // سيتم جلبها من Firebase لاحقاً
  userId: "u_owner",
  userName: "المالك",
  products: [], sales: [], customers: [], payments: [], purchases: [], expenses: [],
  fixed: [], supPays: [], flexyBuys: [],
  comm: { Djezzy: clone(DEF_TIERS), Ooredoo: clone(DEF_TIERS), Mobilis: clone(DEF_TIERS) },
  audit: []
};

let cart = [], filter = "all", sessFilter = "all";

// دوال مساعدة للحفظ في Firebase (سنطورها لاحقاً)
async function saveShop() {
  if (!S.shopId) return;
  try {
    await setDoc(doc(db, "shops", S.shopId), { name: S.name }, { merge: true });
  } catch(e) { console.error(e); }
}

async function loadShopData(shopId) {
  try {
    const shopSnap = await getDoc(doc(db, "shops", shopId));
    if (shopSnap.exists()) {
      S.name = shopSnap.data().name || S.name;
      // هنا سنقوم بتحميل المنتجات والمبيعات لاحقاً
    }
  } catch(e) { console.error(e); }
}

function save() {
  console.log("Saving data locally (waiting for Firebase implementation)");
  return true;
}

const me = () => S.users?.find(u => u.id === S.user) || { role: S.role, name: S.userName };
const isOwner = () => S.role === "owner";
function audit(a) {
  S.audit.unshift({ date: new Date().toISOString(), by: me().name, a });
  S.audit.length = Math.min(S.audit.length, 300);
}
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
  if (typeof Html5Qrcode === "undefined") {
    toast("⚠️ مكتبة الباركود غير متاحة (تحقق من الإنترنت)");
    closeScanner(); return;
  }
  try {
    scanner = new Html5Qrcode("camReader");
    await scanner.start(
      { facingMode: "environment" },
      { fps: 12, qrbox: (w, h) => ({ width: Math.floor(Math.min(w, 500) * 0.9), height: Math.floor(Math.min(h, 500) * 0.35) }) },
      onScan, () => {}
    );
  } catch (e) {
    toast("⚠️ تعذر فتح الكاميرا — تحقق من الصلاحية وHTTPS");
    closeScanner();
  }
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
        toast("❓ باركود غير مسجل — أبلغ المالك");
      }
    } else if (target) {
      const existing = findByBarcode(code);
      if (existing) {
        toast("⚠️ الباركود مسجل مسبقاً: " + existing.name);
        return;
      }
      $(target).value = code;
      toast("📷 " + code);
    }
  } finally {
    scanBusy = false;
  }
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
    <div class="field"><label>الباركود الحالي</label>
      <input id="bcIn" dir="ltr" value="${esc(p.barcode || "")}" placeholder="امسح أو أدخل أو ولّد">
    </div>
    <div class="row">
      <button data-act="scan" data-target="bcIn">📷 مسح</button>
      <button data-act="genBarcode" data-target="bcIn">🎲 توليد</button>
    </div>
    <button class="wide primary" style="margin-top:10px" data-act="saveBar" data-pid="${pid}">حفظ</button>`);
}
function saveBar(pid) {
  const p = P(pid), c = $("bcIn").value.trim();
  if (!c) return toast("أدخل باركوداً أو ولّد واحداً");
  if (c === p.barcode) return toast("نفس الباركود الحالي");
  const taken = barcodeTaken(c, pid);
  if (taken) return toast("الباركود مستخدم: " + taken.name);
  const soldCount = S.sales.filter(s => s.status === "closed" && s.items.some(i => i.pid === pid)).length;
  if (p.barcode && soldCount > 0) {
    if (!confirm(`⚠️ هذا المنتج له ${soldCount} فاتورة سابقة.\nتغيير الباركود لن يحدّث الفواتير القديمة.\n\nمتابعة؟`)) return;
  }
  p.barcode = c;
  audit("عدّل باركود " + p.name);
  closeSheet(); save(); renderAll(); toast("✅ تم");
}

/* ================= الورقة السفلية ================= */
function sheet(title, html) {
  $("shTitle").textContent = title;
  $("shBody").innerHTML = html;
  $("sheet").classList.add("show");
}
function closeSheet() { $("sheet").classList.remove("show"); }

function openUnits(p) {
  sheet(p.name, p.units.map((u, i) =>
    `<button class="pill" data-act="unit" data-pid="${p.id}" data-idx="${i}">${esc(u.name)} — ${fmt(u.price)}
     <small>(متاح ${Math.floor(p.stock / u.factor)})</small></button>`).join(""));
}
function openPrice(pid) {
  const p = P(pid);
  sheet("✏️ أسعار " + p.name, p.units.map((u, i) =>
    `<label class="lbl">${esc(u.name)} (دج)</label><input id="sp_${i}" type="number" value="${u.price}">`).join("") +
    `<button class="wide primary" style="margin-top:12px" data-act="savePrice" data-pid="${pid}">حفظ</button>`);
}
function savePrice(pid) {
  const p = P(pid);
  const np = p.units.map((u, i) => +($("sp_" + i).value || 0));
  if (np.some(x => !(x > 0))) return toast("سعر غير صالح");
  for (let i = 0; i < np.length; i++)
    if (np[i] < p.avgCost * p.units[i].factor) return toast("⚠️ أقل من التكلفة: " + p.units[i].name);
  p.units.forEach((u, i) => u.price = np[i]);
  audit("عدّل أسعار " + p.name);
  closeSheet(); save(); renderAll(); toast("✅ تم تحديث الأسعار");
}

/* ================= الكاشير ================= */
function addProduct(pid, idx) {
  const p = P(pid);
  if (!p) return;
  if (p.expiry && p.expiry < today()) return toast("⛔ منتهي الصلاحية");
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
    if (p.expiry && p.expiry < today()) return toast("منتج منتهي الصلاحية: " + p.name);
    if (!p.barcode) p.barcode = genInternalBarcode();
  }
  for (const pv in fneed) if (flexyStock(pv).rem < fneed[pv]) return toast("رصيد " + PROV[pv] + " غير كافٍ");

  const items = cart.map(i => ({
    ...i,
    total: r2(i.qty * i.price),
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
  if (!confirm("إرجاع هذه الفاتورة كاملة؟ يُعاد المخزون ويُسترجع المبلغ إن كان نقداً.")) return;
  for (const i of s.items) if (i.type === "product") { const p = P(i.pid); if (p) p.stock = r2(p.stock + i.qtyBase); }
  s.status = "returned";
  s.returnedAt = new Date().toISOString();
  audit("أرجع فاتورة " + fmt(s.total));
  save(); renderAll(); toast("↩️ تم الإرجاع");
  }
