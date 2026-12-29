/* =====================================================================
   app.js — مدير المحل
   Firebase Compat SDK (UMD) — يعمل من file:// مباشرة
   ===================================================================== */

(function () {
  "use strict";

  /* ================= Firebase Init ================= */
  const firebaseConfig = {
    apiKey: "AIzaSyBdbWoef9gVStJk6qA3QTgPOPKZxX05NDU",
    authDomain: "aziz-a85e3.firebaseapp.com",
    projectId: "aziz-a85e3",
    storageBucket: "aziz-a85e3.firebasestorage.app",
    messagingSenderId: "858056047517",
    appId: "1:858056047517:web:b86ac308db5fdfc2590d74"
  };

  if (typeof firebase === "undefined") {
    document.body.innerHTML =
      '<div style="padding:40px;text-align:center;font-family:Cairo,sans-serif">' +
      '<h2 style="color:#c0392b">⚠️ تعذر تحميل Firebase</h2>' +
      '<p>تحقق من اتصالك بالإنترنت ثم أعد تحميل الصفحة.</p></div>';
    return;
  }

  firebase.initializeApp(firebaseConfig);
  const auth = firebase.auth();
  const db = firebase.firestore();

  // ثبات الجلسة
  auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(() => {});

  // نسخة ثانية لإنشاء حسابات العمال
  let creatorAuthInstance = null;
  function creatorAuth() {
    if (!creatorAuthInstance) {
      let capp;
      try { capp = firebase.app("staffCreator"); }
      catch (e) { capp = firebase.initializeApp(firebaseConfig, "staffCreator"); }
      creatorAuthInstance = capp.auth();
      creatorAuthInstance.setPersistence(firebase.auth.Auth.Persistence.NONE).catch(() => {});
    }
    return creatorAuthInstance;
  }

  /* ================= ثوابت ================= */
  const PROV = { Djezzy: "جيزي", Ooredoo: "أوريدو", Mobilis: "موبيليس" };
  const CATS = {
    tobacco: "🚬 تبغ",
    cosmetics: "💄 كوسميتيك",
    other: "🛒 أخرى",
    flexy: "📱 فليكسي"
  };
  const OWNER_ONLY = ["home", "stock", "settings"];
  const DEF_TIERS = [
    { from: 100, to: 499, fee: 10 },
    { from: 500, to: 999, fee: 20 },
    { from: 1000, to: null, fee: 50 }
  ];
  const COLLECTIONS = [
    "products", "sales", "customers", "expenses", "fixed",
    "purchases", "flexyBuys", "supPays", "payments"
  ];
  const TRIAL_DAYS = 7;

  // صناديق افتراضية إن لم ينشئ المالك شيئاً
  const DEFAULT_BOXES = [
    { id: "box_general", name: "الصندوق العام", icon: "🏦" },
    { id: "box_tobacco", name: "صندوق التبغ", icon: "🚬" },
    { id: "box_flexy", name: "صندوق الفليكسي", icon: "📱" }
  ];

  /* ================= أدوات ================= */
  const $ = id => document.getElementById(id);
  const clone = o => JSON.parse(JSON.stringify(o));
  const uid = p => p + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const r2 = n => Math.round((+n || 0) * 100) / 100;
  const r4 = n => Math.round((+n || 0) * 10000) / 10000;
  const num = id => +($(id)?.value || 0);
  const sum = (arr, f) => arr.reduce((s, x) => s + (+f(x) || 0), 0);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
  const fmt = n => (+n || 0).toLocaleString("ar-DZ", { maximumFractionDigits: 2 }) + " دج";
  const pad = n => String(n).padStart(2, "0");
  const ymd = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const today = () => ymd(new Date());
  const daysIn = (y, m) => new Date(y, m + 1, 0).getDate();
  const normCode = s => String(s ?? "").trim().replace(/[\s-]/g, "").replace(/^0+(?=\d)/, "");

  function toast(m) {
    const t = $("toast");
    if (!t) return;
    t.textContent = m;
    t.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.remove("show"), 3000);
  }

  /* ================= الحالة ================= */
  let S = {
    shopId: null, name: "محل", role: "owner", userId: null, userName: "",
    userCredit: false, userCreditLimit: 0,
    products: [], sales: [], customers: [], payments: [], purchases: [], expenses: [],
    fixed: [], supPays: [], flexyBuys: [], staff: [], audit: [], expiresAt: null,
    boxes: clone(DEFAULT_BOXES),
    comm: { Djezzy: clone(DEF_TIERS), Ooredoo: clone(DEF_TIERS), Mobilis: clone(DEF_TIERS) }
  };
  let cart = [], cartHoldId = null, filter = "all", sessFilter = "all";

  // خريطة الصناديق: id → {id, name, icon}
  const boxMap = () => {
    const m = {};
    for (const b of S.boxes) m[b.id] = b;
    return m;
  };
  const boxLabel = (id) => {
    const m = boxMap();
    const b = m[id];
    if (!b) return "صندوق غير معروف (" + id + ")";
    return (b.icon ? b.icon + " " : "") + b.name;
  };

  /* ================= الحفظ المُجزّأ ================= */
  const dirty = new Map();
  let commitChain = Promise.resolve();

  function markRef(ref, data) { dirty.set(ref.path, { ref, data, fails: 0 }); }
  function mark(col, obj) {
    markRef(db.collection("shops").doc(S.shopId).collection(col).doc(obj.id), obj);
  }

  function commit() {
    commitChain = commitChain.then(flush).catch(e => console.error("Commit chain:", e));
    return commitChain;
  }

  async function flush() {
    const entries = [...dirty.entries()];
    if (!entries.length) return;

    for (let i = 0; i < entries.length; i += 400) {
      const part = entries.slice(i, i + 400);
      const batch = db.batch();
      for (const [, v] of part) batch.set(v.ref, clone(v.data), { merge: true });
      try {
        await batch.commit();
        for (const [k, v] of part) if (dirty.get(k) === v) dirty.delete(k);
      } catch (e) {
        console.error("Batch error:", e);
        let gaveUp = false, retry = false;
        for (const [k, v] of part) {
          v.fails++;
          if (v.fails >= 3) { dirty.delete(k); gaveUp = true; }
          else retry = true;
        }
        if (gaveUp) toast("⚠️ تعذر حفظ بعض التغييرات، تحقق من الاتصال");
        if (retry) setTimeout(() => commit(), 5000);
        return;
      }
    }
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

  /* ================= الجلسة ================= */
  const me = () => ({
    role: S.role, name: S.userName, id: S.userId,
    credit: S.userCredit, creditLimit: S.userCreditLimit
  });
  const isOwner = () => S.role === "owner";
  const shopCode = () => (S.shopId || "").slice(5).toLowerCase();
  const staffEmail = (login, code) => login + "." + code + "@madhal.app";

  function authError(msg) {
    if ($("loginError")) $("loginError").textContent = msg;
    if ($("staffAuthError")) $("staffAuthError").textContent = msg;
  }

  function showLogin() {
    $("loginScreen").classList.remove("hide");
    $("staffAuthScreen").classList.add("hide");
    $("signupScreen")?.classList.add("hide");
    $("appScreen").classList.add("hide");
    $("blockScreen").classList.add("hide");
    dirty.clear();
    cart = []; cartHoldId = null;
    stopListeners();
  }

  function showBlock() {
    $("blockScreen").classList.remove("hide");
    $("loginScreen").classList.add("hide");
    $("staffAuthScreen").classList.add("hide");
    $("signupScreen")?.classList.add("hide");
    $("appScreen").classList.add("hide");
    $("blockMsg").textContent =
      `انتهى اشتراك ${S.name} في ${new Date(S.expiresAt).toLocaleDateString("ar-DZ")}`;
    stopListeners();
  }

  function showApp() {
    $("loginScreen").classList.add("hide");
    $("staffAuthScreen").classList.add("hide");
    $("signupScreen")?.classList.add("hide");
    $("blockScreen").classList.add("hide");
    $("appScreen").classList.remove("hide");
    initSelects();
    renderAll();
    startListeners();
  }

  /* ================= المستمعون ================= */
  const unsubs = [];
  let listenersActive = false;

  function stopListeners() {
    while (unsubs.length) { try { unsubs.pop()(); } catch (e) {} }
    listenersActive = false;
  }

  function startListeners() {
    if (listenersActive || !S.shopId) return;
    listenersActive = true;

    const shopRef = db.collection("shops").doc(S.shopId);

    const renderCurrent = () => {
      const cur = (document.querySelector(".sec.active") || { id: "sec-products" }).id.slice(4);
      const R = {
        home: renderHome, products: renderProducts, cart: renderCartAll,
        sessions: renderSessions, stock: renderStock, settings: renderSettings
      };
      try { if (R[cur]) R[cur](); } catch (e) { console.error(e); }
    };

    for (const c of COLLECTIONS) {
      unsubs.push(
        shopRef.collection(c).onSnapshot(
          snap => { S[c] = snap.docs.map(d => d.data()); renderCurrent(); },
          err => console.warn("snapshot " + c + ":", err)
        )
      );
    }

    // إعدادات (عمولات + صناديق)
    unsubs.push(
      shopRef.collection("settings").doc("comm").onSnapshot(
        snap => {
          if (snap.exists) {
            const d = snap.data();
            for (const pv of Object.keys(PROV))
              if (Array.isArray(d[pv])) S.comm[pv] = d[pv];
            try { renderProducts(); fxPrev(); renderCommRows(); } catch (e) {}
          }
        }, () => {}
      )
    );
    unsubs.push(
      shopRef.collection("settings").doc("boxes").onSnapshot(
        snap => {
          if (snap.exists && Array.isArray(snap.data().items)) {
            S.boxes = snap.data().items;
          } else {
            S.boxes = clone(DEFAULT_BOXES);
          }
          try {
            fillBoxSelects();
            renderProducts();
            renderStock();
            renderHome();
          } catch (e) {}
        }, () => {}
      )
    );

    if (S.userId) {
      unsubs.push(
        db.collection("users").doc(S.userId).onSnapshot(
          snap => {
            if (!snap.exists || snap.data().active === false) {
              toast("⛔ تم إيقاف حسابك");
              auth.signOut();
            }
          }, () => {}
        )
      );
    }

    if (isOwner()) {
      unsubs.push(
        shopRef.collection("staff").onSnapshot(
          snap => {
            S.staff = snap.docs.map(d => d.data());
            try { renderSettings(); } catch (e) {}
          }, () => {}
        )
      );
      unsubs.push(
        shopRef.collection("audit").orderBy("date", "desc").limit(50).onSnapshot(
          snap => {
            S.audit = snap.docs.map(d => d.data());
            try { renderSettings(); } catch (e) {}
          }, () => {}
        )
      );
    }
  }

  /* ================= التحميل الأولي ================= */
  async function loadShop() {
    try {
      const shopRef = db.collection("shops").doc(S.shopId);
      const shopSnap = await shopRef.get();
      if (!shopSnap.exists) {
        await auth.signOut();
        authError("هذا المحل غير موجود");
        return false;
      }
      const sd = shopSnap.data();
      S.name = sd.name || "محل";
      S.expiresAt = sd.expiresAt || null;
      if (S.expiresAt && S.expiresAt < Date.now()) { showBlock(); return false; }

      const col = async c => (await shopRef.collection(c).get()).docs.map(d => d.data());
      const results = await Promise.all(COLLECTIONS.map(c => col(c)));
      COLLECTIONS.forEach((c, i) => { S[c] = results[i]; });

      // إعدادات العمولات
      const cs = await shopRef.collection("settings").doc("comm").get();
      if (cs.exists) {
        const d = cs.data();
        for (const pv of Object.keys(PROV))
          if (Array.isArray(d[pv])) S.comm[pv] = d[pv];
      }

      // إعدادات الصناديق
      const bs = await shopRef.collection("settings").doc("boxes").get();
      if (bs.exists && Array.isArray(bs.data().items)) {
        S.boxes = bs.data().items;
      } else {
        S.boxes = clone(DEFAULT_BOXES);
      }

      if (isOwner()) {
        S.staff = await col("staff");
        const auditSnap = await shopRef.collection("audit")
          .orderBy("date", "desc").limit(50).get();
        S.audit = auditSnap.docs.map(d => d.data());
      } else {
        S.staff = []; S.audit = [];
      }
      return true;
    } catch (e) {
      console.error("loadShop:", e);
      return false;
    }
  }

  async function enterSession(user) {
    try {
      const us = await db.collection("users").doc(user.uid).get();
      if (!us.exists) {
        await auth.signOut();
        authError("هذا الحساب غير مكتمل أو تم إيقافه");
        return;
      }
      const d = us.data();
      if (!d.shopId || !d.name || d.active === false) {
        await auth.signOut();
        authError("هذا الحساب غير مكتمل أو تم إيقافه");
        return;
      }
      Object.assign(S, {
        shopId: d.shopId,
        role: d.role === "owner" ? "owner" : "staff",
        userName: d.name,
        userId: user.uid,
        userCredit: !!d.credit,
        userCreditLimit: Number(d.creditLimit) || 0
      });
      if (await loadShop()) showApp();
      else { await auth.signOut(); authError("تعذر تحميل بيانات المحل"); }
    } catch (e) {
      console.error("enterSession:", e);
      await auth.signOut();
      authError("تعذر تحميل البيانات");
    }
  }

  let signupInProgress = false;

  auth.onAuthStateChanged(async user => {
    if (signupInProgress) return;
    if (user) await enterSession(user);
    else showLogin();
  });

  async function signIn(email, password) {
    if (!email || !password) return authError("أدخل البيانات");
    authError("");
    try { await auth.signInWithEmailAndPassword(email, password); }
    catch (e) {
      const msgs = {
        "auth/wrong-password": "كلمة السر خاطئة",
        "auth/user-not-found": "الحساب غير موجود",
        "auth/invalid-email": "بريد غير صالح",
        "auth/too-many-requests": "محاولات كثيرة، جرب لاحقاً"
      };
      authError(msgs[e.code] || "تعذر تسجيل الدخول");
    }
  }

  /* ================= إنشاء حساب تاجر جديد ================= */
  function showSignup() {
    $("loginScreen").classList.add("hide");
    $("staffAuthScreen").classList.add("hide");
    $("signupScreen")?.classList.remove("hide");
  }

  async function signupOwner() {
    const shopName = $("suShopName").value.trim();
    const email = $("suEmail").value.trim();
    const pass = $("suPassword").value;
    const pass2 = $("suPassword2").value;
    const errEl = $("suError");
    errEl.textContent = "";

    if (!shopName || shopName.length > 100) return errEl.textContent = "أدخل اسم المحل (100 حرف كحد أقصى)";
    if (!/^\S+@\S+\.\S+$/.test(email)) return errEl.textContent = "بريد إلكتروني غير صالح";
    if (pass.length < 6) return errEl.textContent = "كلمة السر 6 أحرف على الأقل";
    if (pass !== pass2) return errEl.textContent = "كلمتا السر غير متطابقتين";

    const btn = $("suBtn");
    btn.disabled = true;
    btn.textContent = "جاري الإنشاء...";
    signupInProgress = true;

    let cred;
    try {
      cred = await auth.createUserWithEmailAndPassword(email, pass);
    } catch (e) {
      console.error("signup auth error:", e);
      signupInProgress = false;
      btn.disabled = false;
      btn.textContent = "إنشاء الحساب";
      const msgs = {
        "auth/email-already-in-use": "هذا البريد مستخدم بالفعل",
        "auth/invalid-email": "بريد إلكتروني غير صالح",
        "auth/weak-password": "كلمة السر ضعيفة جداً",
        "auth/operation-not-allowed": "تسجيل البريد غير مفعّل في Firebase Console"
      };
      return errEl.textContent = msgs[e.code] || ("تعذر إنشاء الحساب: " + (e.code || ""));
    }

    const uidNew = cred.user.uid;
    const shopId = "shop_" + Math.random().toString(36).slice(2, 10);
    const expiresAt = Date.now() + TRIAL_DAYS * 864e5;

    try {
      await db.collection("shops").doc(shopId).set({ name: shopName, expiresAt });
      await db.collection("shops").doc(shopId).collection("settings").doc("boxes")
        .set({ items: clone(DEFAULT_BOXES) });
      await db.collection("users").doc(uidNew).set({
        shopId, role: "owner", name: shopName,
        credit: true, creditLimit: 0, active: true
      });
    } catch (e) {
      console.error("signup firestore error:", e.code, e.message);
      try { await cred.user.delete(); } catch (_) {}
      await auth.signOut().catch(() => {});
      signupInProgress = false;
      btn.disabled = false;
      btn.textContent = "إنشاء الحساب";
      return errEl.textContent = "تعذر حفظ البيانات: " + (e.code || "خطأ غير معروف");
    }

    signupInProgress = false;
    btn.disabled = false;
    btn.textContent = "إنشاء الحساب";
    await enterSession(cred.user);
  }

  /* ================= ربط أحداث الدخول ================= */
  $("loginBtn").onclick = () => signIn($("loginEmail").value.trim(), $("loginPassword").value);

  $("staffLoginBtn")?.addEventListener("click", () => {
    const u = $("staffUsername").value.trim().toLowerCase();
    const code = $("staffShop").value.trim().toLowerCase();
    if (!u || !code) return authError("أدخل اسم الدخول وكود المحل");
    if (!/^[a-z0-9_]{2,20}$/.test(u)) return authError("اسم الدخول غير صالح");
    signIn(staffEmail(u, code), $("staffPassword").value);
  });
  $("goToStaffLogin")?.addEventListener("click", () => {
    $("loginScreen").classList.add("hide");
    $("staffAuthScreen").classList.remove("hide");
  });
  $("backToOwnerLoginBtn")?.addEventListener("click", () => {
    $("staffAuthScreen").classList.add("hide");
    $("loginScreen").classList.remove("hide");
  });
  $("blockLogout").onclick = () => auth.signOut();

  $("goToSignup")?.addEventListener("click", showSignup);
  $("backToLoginBtn")?.addEventListener("click", () => {
    $("signupScreen")?.classList.add("hide");
    $("loginScreen").classList.remove("hide");
  });
  $("suBtn")?.addEventListener("click", signupOwner);

  /* ================= الوحدات والمخزون ================= */
  function setU(p, name, factor, price) {
    if (!(factor > 0) || !(price >= 0)) return false;
    const u = p.units.find(x => x.name === name);
    if (u) { u.factor = factor; u.price = price; }
    else p.units.push({ name, factor, price });
    p.units.sort((a, b) => a.factor - b.factor);
    return true;
  }
  const P = id => S.products.find(p => p.id === id);

  function stockText(p) {
    let rem = p.stock; const parts = [];
    for (const u of [...(p.units || [])].filter(u => u.factor > 1).sort((a, b) => b.factor - a.factor)) {
      const n = Math.floor(rem / u.factor);
      if (n > 0) { parts.push(n + " " + u.name); rem = r2(rem - n * u.factor); }
    }
    if (rem > 0 || !parts.length) parts.push(r2(rem) + " " + p.base);
    return parts.join(" + ");
  }

  function audit(a) {
    const e = { id: uid("a"), date: new Date().toISOString(), by: me().name, byId: me().id, a };
    S.audit.unshift(e);
    mark("audit", e);
  }

  /* ================= الصناديق ================= */
  function fillBoxSelects() {
    const opts = S.boxes.map(b =>
      `<option value="${esc(b.id)}">${esc((b.icon || "") + " " + b.name)}</option>`).join("");
    for (const id of ["pBox", "fixBox", "exBox"]) {
      const el = $(id);
      if (!el) continue;
      const cur = el.value;
      el.innerHTML = opts;
      if (cur && [...el.options].some(o => o.value === cur)) el.value = cur;
    }
  }

  function addBox() {
    if (!isOwner()) return;
    const name = $("newBoxName").value.trim();
    const icon = $("newBoxIcon").value.trim();
    if (!name || name.length > 40) return toast("أدخل اسم الصندوق (40 حرفاً كحد أقصى)");
    if (S.boxes.some(b => b.name === name)) return toast("هذا الصندوق موجود");
    const id = "box_" + uid("").slice(1, 8).toLowerCase();
    S.boxes.push({ id, name, icon });
    $("newBoxName").value = ""; $("newBoxIcon").value = "";
    markBoxes();
    audit("أضاف صندوقاً: " + name);
    commit(); fillBoxSelects(); renderStock(); renderHome();
    toast("✅ تم إضافة الصندوق");
  }

  function deleteBox(id) {
    if (!isOwner()) return;
    if (S.products.some(p => p.boxId === id)) {
      return toast("⚠️ يوجد منتجات مرتبطة بهذا الصندوق");
    }
    if (!confirm("حذف هذا الصندوق؟")) return;
    S.boxes = S.boxes.filter(b => b.id !== id);
    markBoxes();
    audit("حذف صندوقاً: " + id);
    commit(); fillBoxSelects(); renderStock(); renderHome();
    toast("🗑️ تم الحذف");
  }

  function markBoxes() {
    markRef(db.collection("shops").doc(S.shopId).collection("settings").doc("boxes"),
      { items: clone(S.boxes) });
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

  function fixedShareAll(untilIso = new Date()) {
    const out = {};
    for (const b of S.boxes) out[b.id] = 0;
    if (!S.fixed.length) return out;
    const earliest = S.fixed.map(f => f.start).sort()[0];
    let d = new Date(earliest + "T00:00:00");
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const end = new Date(untilIso);
    for (let g = 0; d <= end && g < 4000; g++, d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      const k = ymd(d), m = daysIn(d.getFullYear(), d.getMonth());
      for (const f of S.fixed) if (f.start <= k && (!f.end || k <= f.end)) {
        if (f.box in out) out[f.box] += f.amount / m;
      }
    }
    for (const b of Object.keys(out)) out[b] = r2(out[b]);
    return out;
  }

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

  /* ================= الديون والصناديق ================= */
  function paidBySale() {
    const out = new Map();
    const byCust = new Map();
    for (const s of S.sales) {
      if (s.status === "closed" && s.payType === "credit" && s.customerId) {
        if (!byCust.has(s.customerId)) byCust.set(s.customerId, []);
        byCust.get(s.customerId).push(s);
      }
    }
    for (const [cid, list] of byCust) {
      list.sort((a, b) => String(a.closedAt || a.date).localeCompare(String(b.closedAt || b.date)));
      let pool = sum(S.payments.filter(p => p.customerId === cid), p => p.amount);
      for (const s of list) {
        const pay = Math.min(Math.max(pool, 0), s.total);
        out.set(s.id, r2(pay));
        pool -= pay;
      }
    }
    return out;
  }

  function boxBalances(untilIso = new Date()) {
    const bal = {};
    for (const b of S.boxes) bal[b.id] = 0;
    const add = (box, v) => { if (box in bal) bal[box] += v; };

    for (const s of S.sales) {
      if (s.status !== "closed") continue;
      if (s.payType === "cash") for (const i of s.items) add(i.box, i.total);
    }

    const paid = paidBySale();
    for (const s of S.sales) {
      if (s.status !== "closed" || s.payType !== "credit") continue;
      const p = paid.get(s.id) || 0;
      if (!(s.total > 0) || p <= 0) continue;
      for (const i of s.items) add(i.box, i.total * p / s.total);
    }

    for (const s of S.sales) {
      if (s.status === "returned" && s.payType === "cash") {
        for (const i of s.items) add(i.box, -i.total);
      }
    }

    for (const e of S.expenses) add(e.box, -e.amount);
    const fAll = fixedShareAll(untilIso);
    for (const b of Object.keys(bal)) bal[b] -= (fAll[b] || 0);
    for (const p of S.purchases) add(p.box, -p.total);
    for (const f of S.flexyBuys) if (f.type === "cash") add(f.box, -f.paid);
    if ("box_flexy" in bal) bal.box_flexy -= sum(S.supPays, x => x.amount);

    for (const b of Object.keys(bal)) bal[b] = r2(bal[b]);
    return bal;
  }

  const custDebt = id => r2(
    sum(S.sales.filter(s => s.status === "closed" && s.customerId === id), s => s.total) -
    sum(S.payments.filter(p => p.customerId === id), p => p.amount)
  );

  function flexyStock(pv) {
    const b = S.flexyBuys.filter(x => x.provider === pv);
    const face = sum(b, x => x.face);
    let sold = 0;
    for (const s of S.sales) if (s.status === "closed")
      for (const i of s.items) if (i.type === "flexy" && i.provider === pv) sold += i.face;
    return { rem: r2(face - sold), face, ratio: face ? sum(b, x => x.paid) / face : 0 };
  }

  // شرائح العمولة: {from, to, fee}
  function feeOf(pv, amt) {
    const t = [...S.comm[pv]].sort((a, b) => a.from - b.from);
    for (const x of t) {
      const from = x.from;
      const to = (x.to == null || x.to === "") ? Infinity : x.to;
      if (amt >= from && amt <= to) return x.fee;
    }
    return null;
  }

  function tiersText(pv) {
    const t = [...S.comm[pv]].sort((a, b) => a.from - b.from);
    if (!t.length) return "لا توجد شرائح";
    return t.map(x => {
      const to = (x.to == null || x.to === "") ? "∞" : x.to;
      return `من ${x.from} إلى ${to} — العمولة ${x.fee} دج`;
    }).join("<br>");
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
      toast("⚠️ مكتبة الباركود غير متاحة"); closeScanner(); return;
    }
    try {
      scanner = new Html5Qrcode("camReader");
      await scanner.start(
        { facingMode: "environment" },
        { fps: 12, qrbox: (w, h) => ({ width: Math.floor(Math.min(w, 500) * 0.9), height: Math.floor(Math.min(h, 500) * 0.35) }) },
        onScan, () => {}
      );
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
        } else if (isOwner()) showLink(code);
        else toast("❓ باركود غير مسجل");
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
        <button class="primary" data-act="link" data-code="${esc(code)}" type="button">🔗 ربط</button>
        <button data-act="hideLink" type="button">إغلاق</button>
      </div>`;
  }
  function doLink(code) {
    if (!isOwner()) return;
    const pid = $("linkSel").value;
    const p = P(pid);
    if (!p) return;
    if (barcodeTaken(code, pid)) return toast("الباركود مسجل لمنتج آخر");
    p.barcode = code;
    mark("products", p);
    audit("ربط باركود بـ " + p.name);
    $("linkBox").classList.add("hide");
    commit(); renderAll(); toast("✅ تم الربط");
  }

  function openBar(pid) {
    const p = P(pid);
    sheet("🔢 باركود " + p.name, `
      <div class="field"><label for="bcIn">الباركود الحالي</label>
        <input id="bcIn" dir="ltr" value="${esc(p.barcode || "")}" placeholder="امسح أو أدخل أو ولّد" maxlength="30"></div>
      <div class="row">
        <button data-act="scan" data-target="bcIn" type="button">📷 مسح</button>
        <button data-act="genBarcode" data-target="bcIn" type="button">🎲 توليد</button>
      </div>
      <button class="wide primary" style="margin-top:10px" data-act="saveBar" data-pid="${pid}" type="button">حفظ</button>`);
  }
  function saveBar(pid) {
    const p = P(pid), c = $("bcIn").value.trim();
    if (!c) return toast("أدخل باركوداً");
    if (c === p.barcode) return toast("نفس الباركود");
    const taken = barcodeTaken(c, pid);
    if (taken) return toast("الباركود مستخدم: " + taken.name);
    p.barcode = c;
    mark("products", p);
    audit("عدّل باركود " + p.name);
    closeSheet(); commit(); renderAll(); toast("✅ تم");
  }

  /* ================= الورقة السفلية ================= */
  function sheet(title, html) {
    $("shTitle").textContent = title;
    $("shBody").innerHTML = html;
    $("sheet").classList.add("show");
  }
  function closeSheet() { $("sheet").classList.remove("show"); }

  function openUnits(p) {
    sheet(p.name, p.units.map((u, i) => {
      const n = Math.floor(p.stock / u.factor);
      const avail = n > 0 ? `متاح ${n}` : "غير متاح بهذه الوحدة";
      return `<button class="pill" data-act="unit" data-pid="${p.id}" data-idx="${i}" type="button">${esc(u.name)} — ${fmt(u.price)} <small>(${avail})</small></button>`;
    }).join(""));
  }

  function openPrice(pid) {
    const p = P(pid);
    sheet("✏️ أسعار " + p.name, p.units.map((u, i) =>
      `<label class="lbl" for="sp_${i}">${esc(u.name)} (دج)</label>
       <input id="sp_${i}" type="number" inputmode="decimal" min="0" step="0.01" value="${u.price}">`).join("") +
      `<button class="wide primary" style="margin-top:12px" data-act="savePrice" data-pid="${pid}" type="button">حفظ</button>`);
  }
  function savePrice(pid) {
    const p = P(pid);
    const np = p.units.map((u, i) => +($("sp_" + i).value || 0));
    if (np.some(x => !(x > 0))) return toast("سعر غير صالح");
    p.units.forEach((u, i) => u.price = np[i]);
    mark("products", p);
    audit("عدّل أسعار " + p.name);
    closeSheet(); commit(); renderAll(); toast("✅ تم");
  }

  /* ================= الكاشير ================= */
  function inCartBase(pid, skip) {
    return sum(cart.filter((i, j) => j !== skip && i.type === "product" && i.pid === pid), i => i.qty * i.factor);
  }

  function addProduct(pid, idx) {
    const p = P(pid);
    if (!p) return;
    if (idx == null && p.units.length > 1) return openUnits(p);
    const u = p.units[idx ?? 0];
    const e = cart.findIndex(i => i.type === "product" && i.pid === pid && i.unit === u.name);
    const have = e >= 0 ? cart[e].qty : 0;
    const neededBase = inCartBase(pid, e) + (have + 1) * u.factor;
    if (p.stock < neededBase) return toast("مخزون غير كافٍ");
    if (e >= 0) cart[e].qty++;
    else cart.push({
      type: "product", pid, name: p.name, unit: u.name, factor: u.factor,
      qty: 1, price: u.price, cost: p.avgCost, cat: p.category,
      box: p.boxId || "box_general"
    });
    toast("🛒 " + p.name);
    renderAll();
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
    if (fee === null) return toast("المبلغ ليس ضمن أي شريحة");
    const st = flexyStock(pv);
    if (!st.face) return toast("لا رصيد مشترى لهذا المزود");
    const inc = sum(cart.filter(i => i.type === "flexy" && i.provider === pv), i => i.face);
    if (st.rem - inc < amt) return toast("رصيد المزود غير كافٍ");
    cart.push({
      type: "flexy", provider: pv, face: amt,
      name: "شحن " + PROV[pv] + " " + amt + " دج", unit: "شحن",
      factor: 1, qty: 1, price: amt + fee, cost: st.ratio * amt,
      cat: "flexy", box: "box_flexy"
    });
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

  function cartCogs() {
    return r2(sum(cart, i => i.type === "flexy" ? i.cost : i.qty * i.factor * i.cost));
  }

  function checkout() {
    if (!cart.length) return toast("السلة فارغة");
    const u = me(), pt = $("payType").value, cid = $("saleCust").value;
    const total = r2(sum(cart, i => i.qty * i.price));

    if (pt === "credit") {
      if (!(u.role === "owner" || u.credit)) return toast("غير مسموح بالدين");
      if (cart.some(i => i.type === "flexy")) return toast("الفليكسي نقداً فقط");
      if (!cid || !S.customers.some(c => c.id === cid)) return toast("اختر الزبون");
      if (!isOwner() && u.creditLimit > 0 && total > u.creditLimit)
        return toast(`الحد الأقصى للبيع بالدين ${fmt(u.creditLimit)}`);
    }

    const need = {}, fneed = {};
    for (const i of cart) {
      if (i.type === "product") need[i.pid] = (need[i.pid] || 0) + i.qty * i.factor;
      else fneed[i.provider] = (fneed[i.provider] || 0) + i.face;
    }
    for (const pid in need) {
      const p = P(pid);
      if (!p || p.stock < need[pid]) return toast("مخزون غير كافٍ: " + (p ? p.name : ""));
    }
    for (const pv in fneed) if (flexyStock(pv).rem < fneed[pv]) return toast("رصيد " + PROV[pv] + " غير كافٍ");

    for (const pid in need) {
      const p = P(pid);
      if (!p.barcode) p.barcode = genInternalBarcode();
      p.stock = r2(p.stock - need[pid]);
      mark("products", p);
    }

    const items = cart.map(i => ({
      ...i, total: r2(i.qty * i.price),
      cogs: i.type === "flexy" ? r2(i.cost) : r2(i.qty * i.factor * i.cost),
      qtyBase: i.type === "flexy" ? 0 : i.qty * i.factor
    }));

    const now = new Date().toISOString();
    const itemsTotal = r2(sum(items, i => i.total));
    const fields = {
      date: now, closedAt: now, status: "closed", payType: pt,
      customerId: pt === "credit" ? cid : null, seller: u.name, sellerId: u.id,
      items, total: itemsTotal, cogs: r2(sum(items, i => i.cogs))
    };

    let sale;
    if (cartHoldId && (sale = S.sales.find(x => x.id === cartHoldId))) {
      Object.assign(sale, fields);
    } else {
      sale = { id: uid("s"), ...fields };
      S.sales.unshift(sale);
    }
    mark("sales", sale);
    audit("بيع بقيمة " + fmt(itemsTotal));

    cart = []; cartHoldId = null;
    $("payType").value = "cash";
    commit(); renderAll(); toast("✅ تم البيع");
  }

  function hold() {
    if (!cart.length) return toast("السلة فارغة");
    const pt = $("payType").value, cid = $("saleCust").value || null;
    if (pt === "credit") {
      if (!cid) return toast("اختر الزبون قبل تعليق فاتورة الدين");
      if (cart.some(i => i.type === "flexy")) return toast("الفليكسي نقداً فقط");
    }
    const items = clone(cart), total = r2(sum(cart, i => i.qty * i.price));
    let sale = cartHoldId ? S.sales.find(x => x.id === cartHoldId) : null;
    if (sale) {
      Object.assign(sale, { items, total, payType: pt, customerId: cid });
    } else {
      sale = {
        id: uid("s"), date: new Date().toISOString(), status: "open", payType: pt,
        customerId: cid, seller: me().name, sellerId: me().id, items, total
      };
      S.sales.unshift(sale);
    }
    mark("sales", sale);
    cart = []; cartHoldId = null;
    commit(); renderAll(); toast("⏸ عُلّقت الفاتورة");
  }

  function resume(id) {
    const s = S.sales.find(x => x.id === id && x.status === "open");
    if (!s) return;
    cart = clone(s.items);
    cartHoldId = s.id;
    go("cart");
    $("payType").value = s.payType || "cash";
    renderCartAll();
    $("saleCust").value = s.customerId || "";
    toast("▶️ تم استئناف الفاتورة");
  }

  function voidSess(id) {
    const s = S.sales.find(x => x.id === id);
    if (!s || s.status !== "open") return;
    if (!isOwner() && s.sellerId !== me().id) return toast("غير مسموح");
    s.status = "voided";
    if (cartHoldId === id) cartHoldId = null;
    mark("sales", s);
    audit("ألغى فاتورة معلقة");
    commit(); renderAll(); toast("تم الإلغاء");
  }

  function giveBack(id) {
    if (!isOwner()) return toast("للمالك فقط");
    const s = S.sales.find(x => x.id === id);
    if (!s || s.status !== "closed") return;
    if (s.payType === "credit") {
      const paid = paidBySale().get(s.id) || 0;
      if (paid > 0) return toast("⚠️ لا يمكن إرجاع فاتورة دين مسدّدة جزئياً");
    }
    if (!confirm("إرجاع هذه الفاتورة كاملة؟")) return;
    for (const i of s.items) if (i.type === "product") {
      const p = P(i.pid);
      if (p) { p.stock = r2(p.stock + i.qtyBase); mark("products", p); }
    }
    s.status = "returned"; s.returnedAt = new Date().toISOString();
    mark("sales", s);
    audit("أرجع فاتورة " + fmt(s.total));
    commit(); renderAll(); toast("↩️ تم الإرجاع");
  }

  /* ================= العرض ================= */
  function renderCart() {
    if (!$("cartCount")) return;
    $("cartCount").textContent = cart.length ? "(" + cart.length + ")" : "";
    const t = cartTotals();
    $("cartTotal").textContent = fmt(t.t);

    const pe = $("cartProfit");
    if (pe) {
      const profit = r2(t.t - cartCogs());
      pe.innerHTML = cart.length && isOwner()
        ? `الربح المتوقع: <b class="${profit >= 0 ? "pos" : "neg"}">${fmt(profit)}</b>`
        : "";
    }

    $("cartList").innerHTML = cart.length ? cart.map((i, idx) => `
      <div class="line">
        <div><b>${esc(i.name)}</b><small>${esc(i.unit)} × ${fmt(i.price)} = ${fmt(i.qty * i.price)} · ${esc(boxLabel(i.box))}</small></div>
        <div class="qty">
          ${i.type === "flexy" ? "" : `<button class="small" data-act="qty" data-i="${idx}" data-d="-1" type="button">−</button><span>${i.qty}</span><button class="small" data-act="qty" data-i="${idx}" data-d="1" type="button">+</button>`}
          <button class="small danger" data-act="rm" data-i="${idx}" type="button">✕</button>
        </div>
      </div>`).join("") : '<div class="empty">السلة فارغة</div>';

    $("boxPrev").innerHTML = S.boxes.map(b =>
      `<div class="bx"><small>${esc(boxLabel(b.id))}</small><b>${fmt(t.bx[b.id] || 0)}</b></div>`).join("");
  }

  function fxPrev() {
    if (!$("fxProv") || !$("fxAmt")) return;
    const pv = $("fxProv").value, a = Math.floor(num("fxAmt"));
    if ($("feeTable")) $("feeTable").innerHTML = tiersText(pv);
    if (!a) { $("fxPrev").textContent = ""; return; }
    const f = feeOf(pv, a);
    $("fxPrev").innerHTML = f === null
      ? "⚠️ المبلغ ليس ضمن أي شريحة"
      : `العمولة <b>${f} دج</b> — يدفع الزبون <b>${fmt(a + f)}</b>`;
  }

  function fbPrev() {
    if (!$("fbFace")) return;
    const face = Math.floor(num("fbFace")), paid = r2(num("fbPaid"));
    if (!face || !paid) { $("fbPrev").textContent = ""; return; }
    const diff = r2(face - paid);
    $("fbPrev").innerHTML = diff > 0
      ? `الخصم: <b class="pos">${fmt(diff)}</b> — نسبة الدفع: <b>${(paid / face * 100).toFixed(1)}%</b>`
      : diff < 0 ? `⚠️ المدفوع أكثر من القيمة الاسمية` : `دفع كامل`;
  }

  function renderCartAll() {
    renderCart();
    const cs = $("saleCust"), cur = cs.value;
    cs.innerHTML = '<option value="">-- اختر زبوناً --</option>' +
      S.customers.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (دين: ${fmt(custDebt(c.id))})</option>`).join("");
    cs.value = cur;
    const canCredit = isOwner() || me().credit;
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
        <small>${tiersText(pv)}</small></div>`;
    }
    $("grid").innerHTML = h || '<div class="empty">لا منتجات</div>';
  }

  function renderSessions() {
    if (!$("sessList")) return;
    const o = isOwner(), u = me();
    const LBL = { open: "⏸ معلقة", closed: "✅ مغلقة", voided: "❌ ملغاة", returned: "↩️ مرتجعة" };
    const list = S.sales.filter(s =>
      LBL[s.status] && (o || s.sellerId === u.id) &&
      (sessFilter === "all" || s.status === sessFilter));
    $("sessList").innerHTML = list.slice(0, 100).map(s => {
      const tot = s.total ?? r2(sum(s.items, i => i.qty * i.price));
      const names = s.items.map(i => esc(i.name) + " ×" + i.qty).join("، ");
      let acts = "";
      if (s.status === "open") {
        acts = `<button class="small primary" data-act="resume" data-id="${s.id}" type="button">استئناف</button>`;
        if (o || s.sellerId === u.id) acts += ` <button class="small danger" data-act="voidS" data-id="${s.id}" type="button">إلغاء</button>`;
      }
      if (s.status === "closed" && o) acts = `<button class="small danger" data-act="giveBack" data-id="${s.id}" type="button">↩️ إرجاع</button>`;
      return `<div class="line"><div><b>${fmt(tot)}</b> <span class="badge">${LBL[s.status]}</span> <span class="badge">${s.payType === "credit" ? "📝 دين" : "💵 نقداً"}</span>
          <small>${names}</small><small>${new Date(s.date).toLocaleString("ar-DZ", { dateStyle: "short", timeStyle: "short" })} — ${esc(s.seller)}</small></div>
        <div class="qty">${acts}</div></div>`;
    }).join("") || '<div class="empty">لا جلسات</div>';
  }

  /* ================= التقرير: الأكثر مبيعاً + الأكثر ربحاً ================= */
  function reportRange() {
    const mode = $("repMode").value;
    if (mode === "today") {
      return range("today");
    } else if (mode === "month") {
      return range("month");
    } else {
      const f = $("repFrom").value, t = $("repTo").value;
      if (!f || !t) return null;
      const from = new Date(f + "T00:00:00");
      const to = new Date(t + "T23:59:59");
      if (isNaN(from) || isNaN(to) || from > to) return null;
      return { from, to };
    }
  }

  function renderReport() {
    if (!$("repSummary")) return;
    const r = reportRange();
    if (!r) {
      $("repSummary").textContent = "اختر الفترة الصحيحة";
      $("repTopQty").innerHTML = ""; $("repTopProfit").innerHTML = "";
      return;
    }
    const sales = S.sales.filter(s => s.status === "closed" && inR(s.closedAt, r));
    const totalRev = r2(sum(sales, s => s.total));
    const totalCogs = r2(sum(sales, s => s.cogs));
    const totalProfit = r2(totalRev - totalCogs);

    // تجميع حسب المنتج (pid) — مع تجاهل الفليكسي (له تقرير منفصل)
    const agg = new Map();
    for (const s of sales) {
      for (const i of s.items) {
        if (i.type === "flexy") continue;
        const key = i.pid;
        if (!agg.has(key)) {
          agg.set(key, { pid: key, name: i.name, qty: 0, rev: 0, profit: 0 });
        }
        const a = agg.get(key);
        a.qty += i.qty;
        a.rev += i.total;
        a.profit += (i.total - i.cogs);
      }
    }

    const items = [...agg.values()].map(a => ({
      ...a, qty: r2(a.qty), rev: r2(a.rev), profit: r2(a.profit)
    }));

    $("repSummary").innerHTML = `🧾 مبيعات الفترة: <b>${fmt(totalRev)}</b> · الربح الإجمالي: <b class="pos">${fmt(totalProfit)}</b> · عدد الفواتير: <b>${sales.length}</b>`;

    const topQty = [...items].sort((a, b) => b.qty - a.qty).slice(0, 10);
    $("repTopQty").innerHTML = topQty.length ? topQty.map(a =>
      `<div class="line"><div><b>${esc(a.name)}</b><small>الكمية: ${a.qty} · الربح: ${fmt(a.profit)}</small></div><span class="badge">${fmt(a.rev)}</span></div>`
    ).join("") : '<div class="empty">لا مبيعات</div>';

    const topProfit = [...items].sort((a, b) => b.profit - a.profit).slice(0, 10);
    $("repTopProfit").innerHTML = topProfit.length ? topProfit.map(a =>
      `<div class="line"><div><b>${esc(a.name)}</b><small>الكمية: ${a.qty} · المبيعات: ${fmt(a.rev)}</small></div><span class="badge pos">ربح ${fmt(a.profit)}</span></div>`
    ).join("") : '<div class="empty">لا مبيعات</div>';
  }

  function renderHome() {
    if (!$("kpis")) return;
    const st = stats($("homePeriod").value);
    const k = (l, v, c = "") => `<div class="kpi"><small>${l}</small><b class="${c}">${v}</b></div>`;
    $("kpis").innerHTML =
      k("🧾 المبيعات", fmt(st.rev), "info") +
      k("💹 الربح الإجمالي", fmt(st.gross), "pos") +
      k("💸 المصاريف", fmt(st.exp + st.fixed), "neg") +
      k("📈 صافي الربح", fmt(st.net), st.net >= 0 ? "pos" : "neg") +
      k("🧮 عدد الفواتير", st.count) +
      k("🧾 متوسط الفاتورة", fmt(st.avg)) +
      k("📊 هامش الربح", st.margin + " %") +
      k("↩️ المرتجعات", st.retCount + " · " + fmt(st.retAmt), "warn");

    const max = Math.max(1, ...Object.values(st.cats).map(c => c.rev));
    $("catBars").innerHTML = Object.keys(CATS).filter(c => st.cats[c]).map(c => {
      const x = st.cats[c];
      return `<div class="bar"><div class="bl"><span>${CATS[c]}</span><span>${fmt(x.rev)} · ربح ${fmt(x.rev - x.cogs)}</span></div><div class="bt"><i style="width:${(x.rev / max * 100).toFixed(0)}%"></i></div></div>`;
    }).join("") || '<div class="empty">لا مبيعات في هذه الفترة</div>';

    const bb = boxBalances();
    $("boxBal").innerHTML = S.boxes.map(b =>
      `<div class="line"><b>${esc(boxLabel(b.id))}</b><b class="${bb[b.id] >= 0 ? "pos" : "neg"}">${fmt(bb[b.id] || 0)}</b></div>`).join("") || '<div class="empty">لا صناديق</div>';

    renderReport();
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
    $("pNew").classList.toggle("hide", pid !== "__new");
    const tob = isTobaccoSelected();
    $("pTobFields").classList.toggle("hide", !tob);
    $("pSimpleFields").classList.toggle("hide", tob);
    $("pTobPrices").classList.toggle("hide", !tob);
    $("pSimplePrices").classList.toggle("hide", tob);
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
      const totalCigs = units * cigsPerCart, totalCost = r2(units * unitCost);
      const costCig = r4(unitCost / cigsPerCart), costBox = r2(costCig * cigsPerBox);
      $("pPurPrev").innerHTML = `💡 <b>${units} ${esc(unitName)}</b> = <b>${units * boxes} علبة</b> = <b>${totalCigs} سيجارة</b><br>تكلفة إجمالية: <b>${fmt(totalCost)}</b> — تكلفة السيجارة: <b>${fmt(costCig)}</b>`;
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
    $("pProd").innerHTML = '<option value="__new">➕ منتج جديد</option>' +
      S.products.map(p => `<option value="${esc(p.id)}"${p.id === curPid ? " selected" : ""}>${esc(p.name)}</option>`).join("");
    syncPurchase();
    fillBoxSelects();
  }

  function savePurchase() {
    if (!isOwner()) return;
    const pid = $("pProd").value, isNew = pid === "__new", tob = isTobaccoSelected();
    const unitName = $("pUnitName").value.trim(), units = Math.floor(num("pUnits")), unitCost = r2(num("pUnitCost"));
    const min = Math.max(0, Math.floor(num("pMin") || 10)), exp = $("pExp").value || null;
    const barcode = $("pBarcode").value.trim();
    const boxId = $("pBox").value;
    if (!(units > 0) || !(unitCost > 0) || !unitName) return toast("أكمل البيانات");
    if (!boxId) return toast("اختر الصندوق");

    let totalPieces, boxes = 0, cigsPerBox = 0, cigsPerCart = 0, upp = 0;
    let priceCig = 0, priceBox = 0, priceCart = 0, priceBase = 0, priceUnit = 0;

    if (tob) {
      boxes = Math.floor(num("pTobBoxes")) || 10;
      cigsPerBox = Math.floor(num("pTobCigs")) || 20;
      cigsPerCart = boxes * cigsPerBox;
      priceCig = r2(num("pPriceCig"));
      priceBox = r2(num("pPriceBox"));
      priceCart = r2(num("pPriceCart"));
      if (!(priceCig > 0) || !(priceBox > 0)) return toast("أدخل سعر بيع السيجارة والعلبة");
      totalPieces = units * cigsPerCart;
    } else {
      upp = Math.floor(num("pUpp"));
      priceBase = r2(num("pPriceBase"));
      priceUnit = r2(num("pPriceUnit"));
      if (!(upp > 0)) return toast("أدخل عدد القطع في الوحدة");
      if (!(priceBase > 0)) return toast("أدخل سعر بيع القطعة");
      totalPieces = units * upp;
    }
    const totalCost = r2(units * unitCost);

    let p;
    if (isNew) {
      const name = $("pName").value.trim(), base = $("pBase").value.trim();
      if (!name || !base) return toast("أدخل اسم المنتج");
      p = {
        id: uid("p"), name, category: $("pCat").value,
        barcode: barcode || genInternalBarcode(), base, stock: 0,
        avgCost: 0, minStock: min, expiry: null, units: [],
        boxId
      };
      S.products.push(p);
    } else {
      p = P(pid);
      if (!p) return toast("المنتج غير موجود");
      if (barcode) p.barcode = barcode;
      p.boxId = boxId; // تحديث الصندوق
    }

    p.avgCost = r4((p.stock * p.avgCost + totalCost) / (p.stock + totalPieces));
    p.stock = r2(p.stock + totalPieces);
    p.minStock = min;
    if (exp) p.expiry = exp;

    let setOk = true;
    if (tob) {
      setOk = setU(p, "Cigarette", 1, priceCig) && setOk;
      setOk = setU(p, "Boîte", cigsPerBox, priceBox) && setOk;
      setOk = setU(p, unitName, cigsPerCart, priceCart > 0 ? priceCart : r2(priceBox * boxes)) && setOk;
    } else {
      setOk = setU(p, p.base, 1, priceBase) && setOk;
      if (p.base !== unitName) setOk = setU(p, unitName, upp, priceUnit > 0 ? priceUnit : r2(priceBase * upp)) && setOk;
    }
    if (!setOk) return toast("⚠️ تعذر ضبط بعض الوحدات");
    mark("products", p);

    const pur = {
      id: uid("b"), date: new Date().toISOString(), pid: p.id, name: p.name,
      unitName, units, qty: totalPieces,
      upp: tob ? cigsPerCart : upp, tob: !!tob,
      boxes: tob ? boxes : 0, cigsPerBox: tob ? cigsPerBox : 0,
      unitCost, total: totalCost, box: boxId, by: me().name, base: p.base
    };
    S.purchases.unshift(pur);
    mark("purchases", pur);
    audit(`شراء ${units} ${unitName} من ${p.name}`);
    commit(); renderAll(); toast(`✅ أُضيف ${totalPieces} ${p.base}`);
  }

  function saveFlexyBuy() {
    if (!isOwner()) return;
    const pv = $("fbProv").value, face = Math.floor(num("fbFace")), paid = r2(num("fbPaid"));
    const type = $("fbType").value;
    if (!(face > 0) || !(paid > 0)) return toast("أدخل القيم");
    const fb = {
      id: uid("fb"), provider: pv, face, paid, type,
      box: "box_flexy", date: new Date().toISOString()
    };
    S.flexyBuys.unshift(fb);
    mark("flexyBuys", fb);
    audit(`شراء رصيد ${PROV[pv]} بقيمة ${fmt(face)}`);
    commit(); renderAll(); toast("✅ تم");
  }

  function paySup(pv) {
    if (!isOwner()) return;
    const amt = r2(+($("sp_" + pv)?.value || 0)), d = supDebt(pv);
    if (!(amt > 0) || amt > d + 0.001) return toast("مبلغ غير صالح");
    const sp = { id: uid("sp"), provider: pv, amount: amt, date: new Date().toISOString() };
    S.supPays.unshift(sp);
    mark("supPays", sp);
    audit(`سداد ${fmt(amt)} لمزود ${PROV[pv]}`);
    commit(); renderAll(); toast("✅ تم السداد");
  }

  /* ================= العمولات: من X إلى Y ================= */
  function renderCommRows() {
    if (!$("cmProv")) return;
    const pv = $("cmProv").value, t = [...S.comm[pv]].sort((a, b) => a.from - b.from);
    $("cmRows").innerHTML = t.map((x, idx) =>
      `<div class="grid3" style="margin-bottom:8px">
        <div class="field"><label>من (دج)</label><input class="cmFrom" type="number" value="${x.from}" min="0" step="1"></div>
        <div class="field"><label>إلى (دج)</label><input class="cmTo" type="number" value="${x.to == null ? "" : x.to}" min="0" step="1" placeholder="∞"></div>
        <div class="field"><label>العمولة</label><input class="cmFee" type="number" value="${x.fee}" min="0" step="0.01"></div>
      </div>`).join("") || '<div class="empty">لا شرائح</div>';
  }

  function addCommRow() {
    if (!isOwner()) return;
    const pv = $("cmProv").value;
    if (!Array.isArray(S.comm[pv])) S.comm[pv] = [];
    // إضافة شريحة جديدة (قيم افتراضية)
    S.comm[pv].push({ from: 0, to: null, fee: 0 });
    renderCommRows();
  }

  function saveComm() {
    if (!isOwner()) return;
    const pv = $("cmProv").value;
    const froms = [...document.querySelectorAll(".cmFrom")].map(i => +i.value);
    const tos = [...document.querySelectorAll(".cmTo")].map(i => i.value === "" ? null : +i.value);
    const fees = [...document.querySelectorAll(".cmFee")].map(i => +i.value);
    const tiers = [];
    for (let i = 0; i < froms.length; i++) {
      if (!(froms[i] >= 0) || !(fees[i] >= 0)) return toast("قيم غير صالحة");
      if (tos[i] !== null && tos[i] < froms[i]) return toast("قيمة 'إلى' أقل من 'من'");
      tiers.push({ from: Math.floor(froms[i]), to: tos[i] === null ? null : Math.floor(tos[i]), fee: r2(fees[i]) });
    }
    // التحقق من عدم تداخل الشرائح
    tiers.sort((a, b) => a.from - b.from);
    for (let i = 0; i < tiers.length - 1; i++) {
      const cur = tiers[i], nxt = tiers[i + 1];
      if (cur.to === null) return toast("شريحة مفتوحة ('إلى' فارغ) يجب أن تكون الأخيرة");
      if (cur.to >= nxt.from) return toast("الشرائح متداخلة");
    }
    S.comm[pv] = tiers;
    mark("settings", { id: "comm", ...S.comm });
    commit(); renderAll(); toast("✅ تم الحفظ");
  }

  function renderStock() {
    if (!isOwner() || !$("stockList")) return;
    renderPurchaseForm();
    $("stockList").innerHTML = S.products.map(p =>
      `<div class="line"><div><b>${esc(p.name)}</b> <span class="badge">${CATS[p.category] || ""}</span><span class="badge">${esc(boxLabel(p.boxId))}</span><small>${p.units.map(u => esc(u.name) + ": " + fmt(u.price)).join(" · ")}</small><small>📦 ${esc(stockText(p))} — تكلفة: ${fmt(p.avgCost)}</small></div><div class="qty"><button class="small" data-act="editPrice" data-pid="${p.id}" type="button">✏️ السعر</button><button class="small" data-act="editBar" data-pid="${p.id}" type="button">🔢</button></div></div>`).join("") || '<div class="empty">لا منتجات</div>';
    $("supList").innerHTML = Object.keys(PROV).map(pv => {
      const d = supDebt(pv);
      return `<div class="line"><div><b>${PROV[pv]}</b><small>دين: <b class="${d > 0 ? "warn" : "pos"}">${fmt(d)}</b></small></div>${d > 0 ? `<div class="qty"><input id="sp_${pv}" type="number" placeholder="مبلغ" style="width:80px" inputmode="decimal" min="0" step="0.01"><button class="small primary" data-act="supPay" data-p="${pv}" type="button">سداد</button></div>` : ""}</div>`;
    }).join("");
    $("purList").innerHTML = S.purchases.slice(0, 15).map(p =>
      `<div class="line"><div><b>${esc(p.name)}</b><small>${p.units} ${esc(p.unitName)} = ${p.qty} ${esc(p.base || "")}</small></div><b class="neg">${fmt(p.total)}</b></div>`).join("") || '<div class="empty">لا مشتريات</div>';

    // عرض قائمة الصناديق
    if ($("boxesList")) {
      $("boxesList").innerHTML = S.boxes.map(b => {
        const count = S.products.filter(p => p.boxId === b.id).length;
        return `<div class="line"><div><b>${esc((b.icon || "") + " " + b.name)}</b><small>${count} منتج · <code dir="ltr">${esc(b.id)}</code></small></div>
          <div class="qty"><button class="small danger" data-act="delBox" data-id="${esc(b.id)}" type="button">🗑️</button></div></div>`;
      }).join("") || '<div class="empty">لا صناديق</div>';
    }
  }

  /* ================= العمال ================= */
  async function addUser() {
    if (!isOwner()) return;
    const name = $("uName").value.trim();
    const login = $("uLogin").value.trim().toLowerCase();
    const pass = $("uPass").value;
    const credit = $("uCredit").value === "true";
    const limit = credit ? r2($("uLimit")?.value || 0) : 0;
    const code = shopCode();

    if (!name || name.length > 60) return toast("أدخل اسم العامل");
    if (!/^[a-z0-9_]{2,20}$/.test(login)) return toast("اسم الدخول: أحرف إنجليزية وأرقام فقط (2-20)");
    if (pass.length < 6 || pass.length > 128) return toast("كلمة السر 6 أحرف على الأقل");
    if (!(limit >= 0)) return toast("حد الدين غير صالح");
    if (!code) return toast("تعذر تحديد كود المحل");

    const email = staffEmail(login, code);
    const ca = creatorAuth();

    // 1. تحقق من عدم استخدام البريد
    try {
      const methods = await ca.fetchSignInMethodsForEmail(email);
      if (methods && methods.length > 0) {
        return toast("اسم الدخول مستخدم بالفعل، اختر اسماً آخر");
      }
    } catch (e) {
      // بعض الحالات ترجع خطأ إذا البريد غير موجود — نتجاهل ونكمل
      console.warn("fetchSignInMethods:", e);
    }

    // 2. إنشاء الحساب
    let cred;
    try {
      cred = await ca.createUserWithEmailAndPassword(email, pass);
    } catch (e) {
      console.error("create staff auth:", e);
      await ca.signOut().catch(() => {});
      const msgs = {
        "auth/email-already-in-use": "اسم الدخول مستخدم بالفعل",
        "auth/invalid-email": "البريد غير صالح",
        "auth/weak-password": "كلمة السر ضعيفة جداً",
        "auth/operation-not-allowed": "تسجيل البريد غير مفعّل في Firebase Console"
      };
      return toast(msgs[e.code] || ("تعذر إنشاء الحساب: " + (e.code || "")));
    }

    const newUid = cred.user.uid;

    // 3. حفظ وثيقة المستخدم
    try {
      await db.collection("users").doc(newUid).set({
        shopId: S.shopId, role: "staff", name, credit,
        creditLimit: limit, active: true
      });
    } catch (e) {
      console.error("save staff user:", e.code, e.message);
      try { await cred.user.delete(); }
      catch (delErr) {
        audit(`⚠️ فشل حذف حساب يتيم: ${login}.${code}`);
        console.error("delete failed:", delErr);
      }
      await ca.signOut().catch(() => {});
      return toast("⚠️ تعذر حفظ بيانات العامل: " + (e.code || "خطأ"));
    }

    // 4. حفظ في staff
    const member = { id: newUid, name, credit, creditLimit: limit, active: true };
    S.staff.push(member);
    mark("staff", member);
    audit("أضاف عاملاً: " + name);
    await commit();
    await ca.signOut().catch(() => {});

    $("uName").value = ""; $("uLogin").value = ""; $("uPass").value = "";
    if ($("uLimit")) $("uLimit").value = "";
    renderAll();
    sheet("✅ تم إنشاء حساب العامل", `
      <p class="muted">أعطِ العامل هذه البيانات الثلاثة:</p>
      <div class="field"><label for="showCode">كود المحل</label><input id="showCode" dir="ltr" readonly value="${esc(code)}"></div>
      <div class="field"><label for="showLogin">اسم الدخول</label><input id="showLogin" dir="ltr" readonly value="${esc(login)}"></div>
      <div class="muted">كلمة السر: التي حددتها أنت</div>
      <button class="wide primary" style="margin-top:12px" data-act="closeSheet" type="button">تم</button>`);
  }

  async function toggleStaff(id) {
    if (!isOwner()) return;
    const s = S.staff.find(x => x.id === id);
    if (!s) return;
    s.active = !s.active;
    mark("staff", s);
    markRef(db.collection("users").doc(id), { active: s.active });
    audit((s.active ? "فعّل" : "أوقف") + " العامل " + s.name);
    await commit(); renderAll(); toast(s.active ? "✅ تم التفعيل" : "⛔ تم الإيقاف");
  }

  /* ================= الزبائن والمصاريف ================= */
  function addCust() {
    const name = $("cName").value.trim();
    if (!name) return toast("أدخل الاسم");
    const c = { id: uid("c"), name, phone: $("cPhone").value.trim() };
    S.customers.push(c);
    mark("customers", c);
    commit(); renderAll(); toast("✅ تم");
  }

  function payCust(id) {
    const amt = r2(+($("pay_" + id)?.value || 0)), d = custDebt(id);
    if (!(amt > 0) || amt > d + 0.001) return toast("مبلغ غير صالح");
    const pm = { id: uid("pm"), customerId: id, amount: amt, date: new Date().toISOString() };
    S.payments.unshift(pm);
    mark("payments", pm);
    const c = S.customers.find(x => x.id === id);
    audit(`سدّد ${c ? c.name : "زبون"} ${fmt(amt)}`);
    commit(); renderAll(); toast("✅ تم");
  }

  function addFixed() {
    const t = $("fixTitle").value.trim(), a = r2(num("fixAmt"));
    const start = $("fixStart").value || today();
    const box = $("fixBox").value;
    if (!t || !(a > 0)) return toast("أدخل البند والمبلغ");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return toast("تاريخ البداية غير صالح");
    if (!box) return toast("اختر الصندوق");
    const f = { id: uid("f"), title: t, amount: a, box, start, end: null };
    S.fixed.push(f);
    mark("fixed", f);
    audit("أضاف مصروفاً ثابتاً: " + t);
    commit(); renderAll(); toast("✅ تم");
  }

  function stopFixed(id) {
    const f = S.fixed.find(x => x.id === id);
    if (f && !f.end) {
      f.end = today();
      mark("fixed", f);
      audit("أوقف مصروفاً ثابتاً: " + f.title);
      commit(); renderAll(); toast("⛔ تم");
    }
  }

  function addExp() {
    const a = r2(num("exAmt"));
    if (!(a > 0)) return toast("أدخل المبلغ");
    const title = $("exTitle").value;
    const box = $("exBox").value;
    if (!box) return toast("اختر الصندوق");
    const e = {
      id: uid("e"), date: new Date().toISOString(), title,
      amount: a, box, note: $("exNote").value.trim()
    };
    S.expenses.unshift(e);
    mark("expenses", e);
    audit(`مصروف ${title} ${fmt(a)}`);
    commit(); renderAll(); toast("✅ تم");
  }

  /* ================= النسخ الاحتياطي ================= */
  function exportBk() {
    const data = {
      name: S.name, exportedAt: new Date().toISOString(),
      boxes: S.boxes, comm: S.comm,
      products: S.products, sales: S.sales, customers: S.customers, payments: S.payments,
      purchases: S.purchases, expenses: S.expenses, fixed: S.fixed,
      flexyBuys: S.flexyBuys, supPays: S.supPays,
      staff: S.staff.map(s => ({
        id: s.id, name: s.name, credit: s.credit, creditLimit: s.creditLimit, active: s.active
      })),
      audit: S.audit
    };
    const a = document.createElement("a");
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    a.href = url;
    a.download = "backup-" + today() + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ================= الإعدادات ================= */
  function renderSettings() {
    if (!isOwner() || !$("usersList")) return;

    $("usersList").innerHTML = `<div class="muted">كود المحل: <b dir="ltr">${esc(shopCode())}</b></div>` +
      (S.staff.map(u => {
        const creditTxt = u.credit
          ? "📝 دين" + (u.creditLimit > 0 ? ` (حد ${fmt(u.creditLimit)})` : " (بلا حد)")
          : "💵 نقداً";
        return `<div class="line"><div><b>${esc(u.name)}</b> <span class="badge">${creditTxt}</span> ${u.active ? "" : '<span class="badge bad">موقوف</span>'}</div>
        <div class="qty"><button class="small ${u.active ? "danger" : "primary"}" data-act="toggleStaff" data-id="${u.id}" type="button">${u.active ? "إيقاف" : "تفعيل"}</button></div></div>`;
      }).join("") || '<div class="empty">لا عمال</div>');

    $("custList").innerHTML = S.customers.map(c => {
      const d = custDebt(c.id);
      return `<div class="line"><div><b>${esc(c.name)}</b><small>الدين: <b class="${d > 0 ? "warn" : "pos"}">${fmt(d)}</b></small></div>${d > 0 ? `<div class="qty"><input id="pay_${c.id}" type="number" placeholder="مبلغ" style="width:80px" inputmode="decimal" min="0" step="0.01"><button class="small primary" data-act="pay" data-id="${c.id}" type="button">سداد</button></div>` : ""}</div>`;
    }).join("") || '<div class="empty">لا زبائن</div>';

    $("fixList").innerHTML = S.fixed.filter(f => !f.end).map(f =>
      `<div class="line"><div><b>${esc(f.title)}</b><small>${fmt(f.amount)} شهرياً · ${esc(boxLabel(f.box))}</small></div><div class="qty"><button class="small danger" data-act="fixStop" data-id="${f.id}" type="button">⛔ إيقاف</button></div></div>`).join("") || '<div class="empty">لا مصاريف</div>';

    $("exList").innerHTML = S.expenses.slice(0, 15).map(e =>
      `<div class="line"><div><b>${esc(e.title)}</b><small>${esc(boxLabel(e.box))}</small></div><b class="neg">${fmt(e.amount)}</b></div>`).join("") || '<div class="empty">لا مصاريف</div>';

    $("auditList").innerHTML = S.audit.slice(0, 20).map(a =>
      `<div class="line"><div><b>${esc(a.by)}</b><small>${esc(a.a)}</small></div></div>`).join("") || '<div class="empty">فارغ</div>';
  }

  /* ================= التنقل ================= */
  function go(sec) {
    if (!isOwner() && OWNER_ONLY.includes(sec)) sec = "products";
    document.querySelectorAll(".sec").forEach(s => s.classList.toggle("active", s.id === "sec-" + sec));
    document.querySelectorAll("[data-nav]").forEach(t => t.classList.toggle("on", t.dataset.nav === sec));
    renderAll();
    window.scrollTo(0, 0);
  }

  function renderAll() {
    if (!$("roleTxt")) return;
    const o = isOwner(), u = me();
    $("roleTxt").textContent =
      (o ? "👑 " : "👷 ") + u.name + " — " + (o ? "مالك" : "عامل") + " — " + shopCode();
    document.querySelectorAll(".owner-only").forEach(x => x.classList.toggle("hide", !o));
    const cur = (document.querySelector(".sec.active") || { id: "sec-products" }).id.slice(4);
    if (!o && OWNER_ONLY.includes(cur)) return go("products");
    const R = {
      home: renderHome, products: renderProducts, cart: renderCartAll,
      sessions: renderSessions, stock: renderStock, settings: renderSettings
    };
    try { if (R[cur]) R[cur](); } catch (err) { console.error(err); }
  }

  function initSelects() {
    if ($("fxProv")) $("fxProv").innerHTML =
      Object.keys(PROV).map(p => `<option value="${p}">${PROV[p]}</option>`).join("");
    if ($("fbProv")) $("fbProv").innerHTML =
      Object.keys(PROV).map(p => `<option value="${p}">${PROV[p]}</option>`).join("");
    if ($("cmProv")) $("cmProv").innerHTML =
      Object.keys(PROV).map(p => `<option value="${p}">${PROV[p]}</option>`).join("");
    fillBoxSelects();
    renderCommRows();
  }

  /* ================= الأحداث ================= */
  document.addEventListener("click", e => {
    const nav = e.target.closest("[data-nav]");
    if (nav) { go(nav.dataset.nav); return; }
    const chip = e.target.closest("[data-chip]");
    if (chip) {
      filter = chip.dataset.chip;
      document.querySelectorAll("[data-chip]").forEach(c => c.classList.toggle("on", c === chip));
      renderProducts();
      return;
    }
    const sf = e.target.closest("[data-sf]");
    if (sf) {
      sessFilter = sf.dataset.sf;
      document.querySelectorAll("[data-sf]").forEach(c => c.classList.toggle("on", c === sf));
      renderSessions();
      return;
    }
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const d = b.dataset;
    if (d.act === "genBarcode") {
      const t = $(d.target);
      if (!t) return;
      t.value = genInternalBarcode();
      toast("🎲 مولّد");
      return;
    }
    const A = {
      add: () => addProduct(d.pid),
      unit: () => { closeSheet(); addProduct(d.pid, +d.idx); },
      flexy: () => { $("fxProv").value = d.prov; fxPrev(); go("cart"); },
      qty: () => changeQty(+d.i, +d.d),
      rm: () => { cart.splice(+d.i, 1); renderAll(); },
      clearCart: () => { cart = []; cartHoldId = null; renderAll(); },
      scan: () => openScanner(d.target),
      closeCam: () => closeScanner(),
      closeSheet: () => closeSheet(),
      addFlexy, hold, checkout,
      resume: () => resume(d.id),
      voidS: () => voidSess(d.id),
      giveBack: () => giveBack(d.id),
      savePurchase, saveFlexyBuy,
      supPay: () => paySup(d.p),
      saveComm, addCommRow,
      editPrice: () => openPrice(d.pid),
      savePrice: () => savePrice(d.pid),
      editBar: () => openBar(d.pid),
      saveBar: () => saveBar(d.pid),
      link: () => doLink(d.code),
      hideLink: () => $("linkBox").classList.add("hide"),
      addCust,
      pay: () => payCust(d.id),
      addFixed,
      fixStop: () => stopFixed(d.id),
      addExp,
      addUser,
      toggleStaff: () => toggleStaff(d.id),
      addBox,
      delBox: () => deleteBox(d.id),
      exportBk,
      logout: () => auth.signOut()
    };
    if (A[d.act]) A[d.act]();
  });

  document.addEventListener("input", e => {
    const k = e.target.dataset.prev;
    if (k === "pur") purPrev();
    else if (k === "fx") fxPrev();
    else if (k === "fb") fbPrev();
    if (e.target.id === "search") renderProducts();
  });

  document.addEventListener("change", e => {
    const id = e.target.id;
    if (id === "homePeriod") renderHome();
    else if (id === "payType") renderCartAll();
    else if (id === "pProd" || id === "pCat") syncPurchase();
    else if (id === "cmProv") renderCommRows();
    else if (id === "fxProv") fxPrev();
    else if (id === "repMode") {
      const isCustom = e.target.value === "custom";
      $("repCustomFromBox")?.classList.toggle("hide", !isCustom);
      $("repCustomToBox")?.classList.toggle("hide", !isCustom);
      renderReport();
    }
    else if (id === "repFrom" || id === "repTo") renderReport();
  });

  /* ================= بدء التشغيل ================= */
  console.log("APP.JS LOADED ✓");
})();
