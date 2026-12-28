// اسم الكاش - ثابت عمدًا (متغيّرش لـ v4) عشان مكتبات قارئ الباركود المتخزنة عند العملاء ماتتمسحش
const CACHE_NAME = 'elnokhba-cache-v3';

// بادئة أسماء كاشات البرنامج ده بس. التنضيف وقت التفعيل بيمسح الإصدارات القديمة اللي بتبدأ بالبادئة دي،
// ومبيلمسش أي كاش لتطبيق تاني على نفس الدومين (زي برنامج الكتاكيت) لأن الكاش مشترك على مستوى الدومين
const CACHE_PREFIX = 'elnokhba-cache-';

// مهلة انتظار النت للصفحة الرئيسية: لو النت بطيء أو إشارته ضعيفة وفي نسخة محفوظة،
// نفتح من النسخة المحفوظة بعد المدة دي بدل ما العميل يشوف شاشة بيضا، والتحديث يكمل في الخلفية
const NAV_TIMEOUT_MS = 4000;

// الملفات الأساسية اللي بتتخزن وقت التثبيت، عشان التطبيق يفتح أوفلاين حتى لو العميل
// قطع النت بعد أول زيارة مباشرة. أي ملف ناقص أو فشل تحميله بيتخطى بهدوء ومبيوقفش التثبيت
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png'
];

// مكتبات الفاير بيز والمصادقة بتاعة جوجل (اتشالت من التطبيق) - بنمسحها من الكاش بس
const OLD_FIREBASE_RE = /gstatic\.com\/firebasejs|firebaseio\.com|firebaseapp\.com|identitytoolkit\.googleapis\.com|firestore\.googleapis\.com|apis\.google\.com/;

// نخزّن بس الردود السليمة. الردود الـ opaque (زي مكتبات الباركود من jsdelivr) لازم تتخزن برضه،
// لأن أي سكريبت من دومين تاني بيرجع بالشكل ده ولو منخزنهوش مش هيشتغل أوفلاين.
// بس الرد الـ opaque مبيتقراش: صفحة بوابة واي فاي أو خطأ 500 شكله زي المكتبة السليمة بالظبط،
// فممنوع يكتب فوق نسخة متخزنة أصلًا (روابط المكتبات مثبّتة بالإصدار، فالنسخة الأولى السليمة هي الصح).
// التحديث بيحصل بس برد مقروء ومتأكد منه (CORS) لما يتوفر.
function isCacheable(res) {
  if (!res) return false;
  if (res.type === 'opaque') return true;
  return res.ok && !res.redirected;
}
function isVerified(res) {
  return !!res && res.type !== 'opaque' && res.ok && !res.redirected;
}

// روابط الصفحة الرئيسية البديلة (./ و ./index.html وأي ?diag=1) لازم تفضل نسخة واحدة:
// أي تحديث بيكتب فيهم كلهم، وإلا الفتح أوفلاين من رابط غير المعتاد يخدم نسخة قديمة
function navAliases(req) {
  try {
    const scope = new URL(self.registration.scope);
    const url = new URL(req.url);
    if (url.origin !== scope.origin) return null;
    if (url.pathname !== scope.pathname && url.pathname !== scope.pathname + 'index.html') return null;
    return [new URL('./', scope).href, new URL('./index.html', scope).href];
  } catch (e) { return null; }
}
async function putNavAliases(cache, req, res) {
  const aliases = navAliases(req);
  if (!aliases) { await cache.put(req, res); return; }
  const targets = Array.from(new Set([req.url, ...aliases]));
  for (const t of targets) {
    try { await cache.put(t, res.clone()); } catch (e) { /* نسخة واحدة تكفي لو الباقي فشل */ }
  }
}

// أول ما نسخة جديدة من الملف ده تتحمل، تتفعل على طول من غير ما تستنى
// المستخدم يقفل كل التابات المفتوحة
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.all(PRECACHE_URLS.map(url =>
        new Promise(resolve => resolve(fetch(new Request(url, { cache: 'reload' }))))
          .then(async res => {
            if (!isCacheable(res) || res.type === 'opaque') return null;
            // الصفحة الرئيسية تتخزن نسخة واحدة لكل روابطها من أول مرة
            const abs = new URL(url, self.registration.scope).href;
            if (abs.endsWith('/') || abs.endsWith('/index.html')) {
              await putNavAliases(cache, new Request(abs), res);
              return null;
            }
            return cache.put(url, res);
          })
          .catch(() => null)
      )))
      .catch(() => null)   // التخزين المسبق مجرد تحسين: مهما حصل مايفشلش التثبيت
  );
});

// وقت التفعيل: امسح إصدارات الكاش القديمة بتاعة البرنامج ده بس، وامسح بس بقايا مكتبات الفاير بيز من الكاش الحالي،
// وخد تحكم في الصفحات المفتوحة فورًا من غير ما يحتاج المستخدم يعمل reload يدوي
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(
        names.filter(n => n.startsWith(CACHE_PREFIX) && n !== CACHE_NAME).map(n => caches.delete(n))
      ))
      .then(() => caches.open(CACHE_NAME))
      .then(cache => cache.keys().then(reqs => Promise.all(
        reqs.filter(r => OLD_FIREBASE_RE.test(r.url)).map(r => cache.delete(r))
      )))
      .catch(() => null)   // التنضيف مايوقفش التفعيل أبدًا
      .then(() => self.clients.claim())
  );
});

// الصفحة الرئيسية (index.html): نحاول ناخد أحدث نسخة من الإنترنت، بشرط:
//  - لو النت مقطوع أو الرد 404/5xx أو أبطأ من المهلة، نفتح من النسخة المحفوظة
//  - مبنخزنش غير الردود السليمة (عشان صفحة خطأ من جيت هب ماتتخزنش بدل التطبيق)
//  - التحديث بيكتب في كل روابط الصفحة البديلة مرة واحدة عشان مفيش نسخة قديمة تفضل عايشة
//  - لو مفيش نسخة محفوظة أصلًا، بنستنى النت زي الأول
function handleNavigate(event) {
  const req = event.request;
  let finishBg;
  event.waitUntil(new Promise(r => { finishBg = r; }));   // نخلّي الـ worker صاحي لحد ما التحديث يتخزن
  return (async () => {
    try {
      const cache = await caches.open(CACHE_NAME);
      const fromCache = async () =>
        (await cache.match('./index.html')) || (await cache.match('./')) || (await cache.match(req, { ignoreSearch: true }));

      let putDone = Promise.resolve();
      const network = new Promise(resolve => resolve(fetch(req, { cache: 'no-store' }))).then(res => {
        if (isCacheable(res) && res.type !== 'opaque') putDone = putNavAliases(cache, req, res.clone()).catch(() => null);
        return res;
      });
      network.then(() => putDone, () => null).then(finishBg, finishBg);

      let timer;
      const timeout = new Promise(r => { timer = setTimeout(() => r(null), NAV_TIMEOUT_MS); });

      let res = null;
      try {
        const first = await Promise.race([network, timeout]);
        clearTimeout(timer);
        if (first !== null) {
          res = first;
        } else {
          const c = await fromCache();      // بطيء: افتح المحفوظ لو موجود
          if (c) return c;
          res = await network;              // مفيش محفوظ: استنى النت
        }
      } catch (e) {
        clearTimeout(timer);                // النت مقطوع
      }

      if (res && res.status < 500 && res.status !== 404) return res;
      const c = await fromCache();
      if (c) return c;
      return res || Response.error();
    } catch (e) {
      // مشكلة في التخزين نفسه (مساحة ممتلئة مثلًا): نرجع للسلوك البسيط ونفتح من النت مباشرة
      finishBg();
      try { return await fetch(req, { cache: 'no-store' }); } catch (e2) { return Response.error(); }
    }
  })();
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (!/^https?:/i.test(req.url)) return;

  if (req.mode === 'navigate') {
    event.respondWith(handleNavigate(event));
    return;
  }

  // باقي الملفات (أيقونات، manifest.json، مكتبات الباركود...): ياخدها من كاش البرنامج ده بس
  // (مش أي كاش على الدومين، عشان نسخة تطبيق تاني لنفس الرابط متتخدمش للأبد) لو موجودة،
  // وفي نفس الوقت يحدّثها من النت في الخلفية برد متأكد منه بس
  let finishBg;
  event.waitUntil(new Promise(r => { finishBg = r; }));   // الـ worker يفضل صاحي لحد ما التحديث يتخزن فعلًا
  event.respondWith((async () => {
    let cache = null, cached = null;
    try {
      cache = await caches.open(CACHE_NAME);
      cached = await cache.match(req);
    } catch (e) { cached = null; }
    const store = async (res) => {
      if (!cache || !res) return;
      try {
        if (navAliases(req) && isVerified(res)) { await putNavAliases(cache, req, res); return; }
        await cache.put(req, res);
      } catch (e) { /* مساحة ممتلئة: الخدمة من النت/الكاش تفضل شغالة */ }
    };
    const update = (async () => {
      const crossOrigin = new URL(req.url).origin !== self.location.origin;
      // مكتبات من دومين تاني: نحاول نجيبها برد مقروء (CORS) عشان نتأكد إنه سليم قبل ما نخزّنه.
      // jsdelivr بيدعم CORS، فده بيمنع تسميم الكاش بصفحة بوابة/خطأ وبيسمح بتحديث سليم.
      if (crossOrigin && (req.destination === 'script' || req.destination === 'worker' || /cdn\.jsdelivr\.net/.test(req.url))) {
        try {
          const res = await fetch(new Request(req.url, { mode: 'cors', credentials: 'omit' }));
          if (isVerified(res)) { await store(res.clone()); return res; }
          // رد مقروء بس خطأ (404/500): منخزّنش ومنكتبش فوق السليم، ونرجّع المحفوظ لو موجود
          return cached || res;
        } catch (e) {
          // CORS مش متاح أو النت مقطوع: لو فيه نسخة محفوظة نفضل عليها، ولو مفيش نجرب الطلب الأصلي
          if (cached) return cached;
        }
      }
      const res = await fetch(req);
      if (isVerified(res)) await store(res.clone());
      else if (res && res.type === 'opaque' && !cached) await store(res.clone()); // أول مرة بس: مفيش سليم نخاف عليه
      // رد opaque وفيه نسخة محفوظة: منكتبش فوقها أبدًا (ممكن يكون صفحة خطأ متنكرة)
      return res;
    })();
    update.then(finishBg, finishBg);
    if (cached) return cached;
    try { return await update; }
    catch (e) { return Response.error(); }
  })());
});
