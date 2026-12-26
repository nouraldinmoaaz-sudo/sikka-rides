// سِكَّة (SIKKA) - محرك مشترك بين الأبليكيشن (/) والويبسايت (/web) على نفس قاعدة البيانات SQLite
// يدعم: Light Mode افتراضي + Dark Mode + التحقق بالـ OTP لاستعادة الباسورد + Limits صارمة (11 رقم موبايل / 14 رقم قومي / @gmail.com)

const VEHICLE_META = {
  car: { emoji: '🚘', label: 'عربية', maxSeats: 4 },
  moto: { emoji: '🏍️', label: 'موتوسيكل', maxSeats: 1 },
  scooter: { emoji: '🛵', label: 'سكوتر', maxSeats: 1 },
  bike: { emoji: '🚲', label: 'عجلة', maxSeats: 1 }
};

const PAYMENT_LABELS = {
  cash_instapay: '💵⚡ كاش/إنستاباي',
  instapay: '⚡ إنستاباي',
  wallet: '📱 محفظة',
  cash: '💵 كاش'
};

const PHONE_RE = /^01[0125]\d{8}$/;
const NID_RE = /^[23]\d{13}$/;
const GMAIL_RE = /^[a-zA-Z0-9._%+-]{2,64}@gmail\.com$/i;

const isWebMode = () => document.body.dataset.ui === 'web';

const state = {
  user: null,
  token: '',
  theme: 'light',
  activeTab: 'map',
  sheetCollapsed: false,
  webChatOpen: false,
  role: 'rider',
  part: 'paid',
  vehicleFilter: 'all',
  chosenVehicle: 'car',
  seats: 1,
  distanceKm: 14.2,
  hasAC: true,
  noSmoking: true,
  womenOnly: false,
  filterWomenOnlyMap: false,
  pickup: null,
  dropoff: null,
  mapPickMode: null,
  rides: [],
  activeTrip: null,
  chatPartner: null,
  negTargetRide: null,
  negTargetUserId: null,
  negUberEstimate: 200,
  idCardBase64: '',
  forgotIdentifier: '',
  latestOtpBannerCode: '',
  reviewStars: 5,
  reviewTargetUserId: null,
  reviewRideId: null
};

let map = null;
let startMarker = null;
let endMarker = null;
let routeLine = null;
let entityMarkers = [];
let activeCarMarker = null;
let activeTimer = null;
let syncTimer = null;
let routeCoordsCache = [];
let deferredInstallPrompt = null;

// ================= PWA & THEME ENGINE (LIGHT MODE DEFAULT) =================
if ('serviceWorker' in navigator && !isWebMode()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
});

function applyTheme(theme) {
  state.theme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', state.theme);
  localStorage.setItem('sikka_theme', state.theme);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', state.theme === 'dark' ? '#080c15' : '#f8fafc');

  const btnText = state.theme === 'dark' ? '☀️ فاتح' : '🌙 داكن';
  const authBtn = document.getElementById('authThemeBtn');
  const mainBtn = document.getElementById('mainThemeBtn');
  const profLbl = document.getElementById('profThemeLabel');
  if (authBtn) authBtn.textContent = btnText;
  if (mainBtn) mainBtn.textContent = isWebMode() ? btnText : (state.theme === 'dark' ? '☀️' : '🌙');
  if (profLbl) profLbl.textContent = state.theme === 'dark' ? 'داكن 🌙' : 'فاتح ☀️';
}

function toggleTheme() {
  applyTheme(state.theme === 'light' ? 'dark' : 'light');
}

async function triggerInstallApp() {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    if (choice.outcome === 'accepted') toast('🎉 جاري تثبيت تطبيق سِكَّة على شاشة جهازك!');
    deferredInstallPrompt = null;
  } else {
    const m = document.getElementById('iosInstallModal');
    if (m) m.classList.remove('hidden');
  }
}

function toggleDesktopFrame() {
  const f = document.getElementById('mobileAppFrame');
  if (!f) return;
  f.classList.toggle('expanded-full');
  setTimeout(() => { if (map) map.invalidateSize(); }, 250);
}

// ================= INITIALIZE =================
document.addEventListener('DOMContentLoaded', async () => {
  // Default to Light Mode unless user explicitly switched to dark
  const savedTheme = localStorage.getItem('sikka_theme') || 'light';
  applyTheme(savedTheme);

  const sp = document.getElementById('appSplash');
  if (sp) {
    setTimeout(() => {
      sp.classList.add('fade-out');
      setTimeout(() => sp.classList.add('hidden'), 350);
    }, 550);
  }

  if (!isWebMode() && (window.matchMedia('(display-mode: standalone)').matches || location.search.includes('mode=standalone'))) {
    const f = document.getElementById('mobileAppFrame');
    if (f) f.classList.add('expanded-full');
    const fb = document.getElementById('frameToggleBtn');
    if (fb) fb.style.display = 'none';
  }

  initRouteDropdowns();
  initMap();
  updateUberComparator();

  const savedUid = localStorage.getItem('sikka_uid');
  const savedTok = localStorage.getItem('sikka_tok') || '';
  if (savedUid) {
    try {
      const res = await fetch(`/api/me?user_id=${savedUid}&token=${encodeURIComponent(savedTok)}`);
      if (res.ok) {
        const data = await res.json();
        data.user.token = savedTok;
        loginSuccess(data.user, true);
        return;
      } else {
        localStorage.removeItem('sikka_uid');
        localStorage.removeItem('sikka_tok');
      }
    } catch (_) {}
  }
});

// ================= LIVE INPUT LIMITS VALIDATION =================
function validateLiveField(kind) {
  if (kind === 'phone') {
    const inp = document.getElementById('regPhone');
    const badge = document.getElementById('limPhone');
    inp.value = inp.value.replace(/\D/g, '').slice(0, 11);
    const ok = PHONE_RE.test(inp.value);
    badge.textContent = ok ? '11/11 ✅' : `${inp.value.length}/11`;
    badge.className = `limit-badge ${inp.value.length === 0 ? '' : ok ? 'valid' : 'invalid'}`;
    inp.className = inp.value.length === 0 ? '' : ok ? 'input-valid' : 'input-invalid';
  } else if (kind === 'nid') {
    const inp = document.getElementById('regNationalId');
    const badge = document.getElementById('limNid');
    inp.value = inp.value.replace(/\D/g, '').slice(0, 14);
    const ok = NID_RE.test(inp.value);
    badge.textContent = ok ? '14/14 ✅' : `${inp.value.length}/14`;
    badge.className = `limit-badge ${inp.value.length === 0 ? '' : ok ? 'valid' : 'invalid'}`;
    inp.className = inp.value.length === 0 ? '' : ok ? 'input-valid' : 'input-invalid';
  } else if (kind === 'email') {
    const inp = document.getElementById('regEmail');
    const badge = document.getElementById('limEmail');
    const val = inp.value.trim();
    const ok = GMAIL_RE.test(val);
    badge.textContent = ok ? '@gmail.com ✅' : 'لازم @gmail.com';
    badge.className = `limit-badge ${val.length === 0 ? '' : ok ? 'valid' : 'invalid'}`;
    inp.className = val.length === 0 ? '' : ok ? 'input-valid' : 'input-invalid';
  } else if (kind === 'name') {
    const inp = document.getElementById('regName');
    const badge = document.getElementById('limName');
    inp.value = inp.value.replace(/[0-9٠-٩]/g, '');
    const words = inp.value.trim().split(/\s+/).filter((w) => w.length >= 2);
    const ok = words.length >= 3 && inp.value.trim().length >= 6;
    badge.textContent = ok ? 'ثلاثي ✅' : `${words.length}/3 أسماء`;
    badge.className = `limit-badge ${inp.value.length === 0 ? '' : ok ? 'valid' : 'invalid'}`;
    inp.className = inp.value.length === 0 ? '' : ok ? 'input-valid' : 'input-invalid';
  } else if (kind === 'pass') {
    const inp = document.getElementById('regPassword');
    const badge = document.getElementById('limPass');
    const ok = inp.value.length >= 6;
    badge.textContent = ok ? 'قوية ✅' : `${inp.value.length}/6`;
    badge.className = `limit-badge ${inp.value.length === 0 ? '' : ok ? 'valid' : 'invalid'}`;
    inp.className = inp.value.length === 0 ? '' : ok ? 'input-valid' : 'input-invalid';
  }
}

// ================= AUTH TABS & FORGOT PASSWORD OTP FLOW =================
function switchAuthTab(mode) {
  const isReg = mode === 'register';
  const isLogin = mode === 'login';
  const isForgot = mode === 'forgot';

  document.getElementById('tabRegisterMode').classList.toggle('active', isReg);
  document.getElementById('tabLoginMode').classList.toggle('active', isLogin || isForgot);
  document.getElementById('registerForm').classList.toggle('hidden', !isReg);
  document.getElementById('loginForm').classList.toggle('hidden', !isLogin);
  document.getElementById('forgotFormWrap').classList.toggle('hidden', !isForgot);

  if (isForgot) {
    document.getElementById('forgotStep1').classList.remove('hidden');
    document.getElementById('forgotStep2').classList.add('hidden');
    document.getElementById('forgotErr1').classList.add('hidden');
    document.getElementById('forgotErr2').classList.add('hidden');
  }
}

async function handleForgotRequest(e) {
  e.preventDefault();
  const errEl = document.getElementById('forgotErr1');
  errEl.classList.add('hidden');

  const identifier = document.getElementById('forgotIdentifier').value.trim();
  try {
    const res = await fetch('/api/forgot-password/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier })
    });
    const data = await res.json();
    if (!res.ok) {
      errEl.textContent = data.error || 'تأكد من صحة البيان المدخل';
      errEl.classList.remove('hidden');
      return;
    }

    state.forgotIdentifier = identifier;
    document.getElementById('forgotStep1').classList.add('hidden');
    document.getElementById('forgotStep2').classList.remove('hidden');
    document.getElementById('forgotSentInfo').textContent =
      `✅ تم إرسال كود التحقق (6 أرقام) إلى ${data.masked_phone} و ${data.masked_email} (صالح لمدة 10 دقائق).`;

    // Show incoming OTP notification banner at top of screen
    if (data.otp_notification) {
      state.latestOtpBannerCode = data.otp_notification;
      document.getElementById('otpBannerCode').textContent = data.otp_notification;
      document.getElementById('otpNotificationBanner').classList.remove('hidden');
    }
  } catch (_) {
    errEl.textContent = 'تعذر الاتصال بالسيرفر';
    errEl.classList.remove('hidden');
  }
}

function autoFillOtpFromBanner() {
  const inp = document.getElementById('forgotOtpInput');
  if (inp && state.latestOtpBannerCode) {
    inp.value = state.latestOtpBannerCode;
    document.getElementById('otpNotificationBanner').classList.add('hidden');
    document.getElementById('forgotNewPass').focus();
  }
}

async function handleForgotConfirm(e) {
  e.preventDefault();
  const errEl = document.getElementById('forgotErr2');
  errEl.classList.add('hidden');

  const otp_code = document.getElementById('forgotOtpInput').value.trim();
  const new_password = document.getElementById('forgotNewPass').value.trim();
  const confirm_password = document.getElementById('forgotConfirmPass').value.trim();

  if (new_password !== confirm_password) {
    errEl.textContent = 'كلمتا المرور غير متطابقتين.';
    errEl.classList.remove('hidden');
    return;
  }

  try {
    const res = await fetch('/api/forgot-password/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: state.forgotIdentifier,
        otp_code,
        new_password
      })
    });
    const data = await res.json();
    if (!res.ok) {
      errEl.textContent = data.error || 'الكود غير صحيح';
      errEl.classList.remove('hidden');
      return;
    }

    document.getElementById('otpNotificationBanner').classList.add('hidden');
    switchAuthTab('login');
    document.getElementById('loginIdentifier').value = state.forgotIdentifier;
    document.getElementById('loginPassword').value = '';
    const succ = document.getElementById('loginSuccessMsg');
    succ.textContent = '✅ تم تغيير كلمة المرور بنجاح! سجل دخولك بكلمة المرور الجديدة الآن.';
    succ.classList.remove('hidden');
    toast('✅ تم إعادة تعيين كلمة المرور بنجاح!');
  } catch (_) {
    errEl.textContent = 'تعذر الاتصال بالسيرفر';
    errEl.classList.remove('hidden');
  }
}

function toggleVehicleFields() {
  const isDriver = document.getElementById('regRole').value === 'driver';
  document.getElementById('driverExtraRow').classList.toggle('hidden', !isDriver);
}

function onIdFileChange(input) {
  if (!input.files || !input.files[0]) return;
  const file = input.files[0];
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 640 / img.width);
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      state.idCardBase64 = canvas.toDataURL('image/jpeg', 0.72);
      document.getElementById('idCardFileText').textContent = `✅ تم إرفاق صورة البطاقة`;
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
}

async function handleRegister(e) {
  e.preventDefault();
  const errBox = document.getElementById('regError');
  errBox.classList.add('hidden');

  const phone = document.getElementById('regPhone').value.trim();
  const nid = document.getElementById('regNationalId').value.trim();
  const email = document.getElementById('regEmail').value.trim().toLowerCase();

  if (!PHONE_RE.test(phone)) {
    errBox.textContent = 'رقم التليفون يجب أن يكون 11 رقم بالظبط ويبدأ بـ 010 أو 011 أو 012 أو 015.';
    errBox.classList.remove('hidden');
    return;
  }
  if (!NID_RE.test(nid)) {
    errBox.textContent = 'الرقم القومي يجب أن يكون 14 رقم بالظبط ويبدأ بـ 2 أو 3.';
    errBox.classList.remove('hidden');
    return;
  }
  if (!GMAIL_RE.test(email)) {
    errBox.textContent = 'الإيميل يجب أن ينتهي بـ @gmail.com فقط.';
    errBox.classList.remove('hidden');
    return;
  }

  const vType = document.getElementById('regVehicleType').value || 'car';
  const payload = {
    full_name: document.getElementById('regName').value.trim(),
    phone,
    email,
    national_id: nid,
    password: document.getElementById('regPassword').value.trim(),
    address: document.getElementById('regAddress').value.trim(),
    job_title: document.getElementById('regJob').value.trim(),
    role: document.getElementById('regRole').value,
    vehicle_type: vType,
    car_model: document.getElementById('regCar').value.trim() || `${VEHICLE_META[vType].label} موثقة`,
    id_card_image: state.idCardBase64
  };

  try {
    const res = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) {
      errBox.textContent = data.error || 'تأكد من صحة البيانات';
      errBox.classList.remove('hidden');
      return;
    }
    loginSuccess(data.user);
  } catch (_) {
    errBox.textContent = 'تعذر الاتصال بالسيرفر';
    errBox.classList.remove('hidden');
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const errBox = document.getElementById('loginError');
  const succBox = document.getElementById('loginSuccessMsg');
  errBox.classList.add('hidden');
  if (succBox) succBox.classList.add('hidden');

  const identifier = document.getElementById('loginIdentifier').value.trim();
  const password = document.getElementById('loginPassword').value.trim();
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password })
    });
    const data = await res.json();
    if (!res.ok) {
      errBox.textContent = data.error || 'بيانات الدخول غير صحيحة';
      errBox.classList.remove('hidden');
      return;
    }
    loginSuccess(data.user);
  } catch (_) {
    errBox.textContent = 'تعذر الاتصال بالسيرفر';
    errBox.classList.remove('hidden');
  }
}

function loginSuccess(user, silent = false) {
  state.user = user;
  state.token = user.token || state.token;
  state.role = user.role || 'rider';
  if (user.vehicle_type && VEHICLE_META[user.vehicle_type]) state.chosenVehicle = user.vehicle_type;

  localStorage.setItem('sikka_uid', user.id);
  if (state.token) localStorage.setItem('sikka_tok', state.token);

  document.getElementById('authScreen').classList.add('hidden');

  const sub = document.getElementById('currentUserSub');
  if (sub) sub.textContent = `${user.full_name} • ${user.job_title} • بطاقة (${user.masked_national_id}) • ⭐ ${user.rating || 5}`;

  if (document.getElementById('profName')) {
    document.getElementById('profName').textContent = user.full_name;
    document.getElementById('profJob').textContent = `💼 ${user.job_title} • ${user.address}`;
    document.getElementById('profNid').textContent = `الرقم القومي الموثق: ${user.masked_national_id}`;
    document.getElementById('profRating').textContent = `⭐ ${user.rating || 5.0}`;
  }

  syncRoleUI();
  syncPartUI();
  syncVehicleSeatsUI();
  loadRidesFromDB();

  if (syncTimer) clearInterval(syncTimer);
  syncTimer = setInterval(() => {
    if (!state.user) return;
    loadRidesFromDB(true);
    if ((state.activeTab === 'chat' || state.webChatOpen) && state.chatPartner) fetchChatMessages();
  }, 4500);

  setTimeout(() => {
    if (map) map.invalidateSize();
    fitMapRoute();
  }, 200);

  if (!silent) toast(`✅ أهلاً يا ${user.full_name} في سِكَّة`);
}

function logoutUser() {
  if (syncTimer) clearInterval(syncTimer);
  localStorage.removeItem('sikka_uid');
  localStorage.removeItem('sikka_tok');
  state.user = null;
  if (!isWebMode()) switchAppTab('map');
  document.getElementById('authScreen').classList.remove('hidden');
}

function copyShareLink() {
  const url = window.location.origin;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(url);
    toast(`🔗 تم نسخ الرابط (${url})`);
  }
}

// ================= NAVIGATION (MOBILE TABS & WEB DRAWER) =================
function switchAppTab(tab) {
  if (isWebMode()) return;
  state.activeTab = tab;
  const views = { map: 'viewMap', offers: 'viewOffers', chat: 'viewChat', profile: 'viewProfile' };
  const navs = { map: 'navMap', offers: 'navOffers', chat: 'navChat', profile: 'navProfile' };

  Object.keys(views).forEach((k) => {
    document.getElementById(views[k]).classList.toggle('hidden', k !== tab);
    document.getElementById(navs[k]).classList.toggle('active', k === tab);
  });

  if (tab === 'map' && map) setTimeout(() => map.invalidateSize(), 120);
  if (tab === 'chat') {
    ensureDefaultChatPartner();
    fetchChatMessages();
  }
}

function toggleWebChat(force) {
  const drawer = document.getElementById('webChatDrawer');
  if (!drawer) return;
  state.webChatOpen = typeof force === 'boolean' ? force : !state.webChatOpen;
  drawer.classList.toggle('open', state.webChatOpen);
  if (state.webChatOpen) {
    ensureDefaultChatPartner();
    fetchChatMessages();
  }
}

function ensureDefaultChatPartner() {
  if (!state.chatPartner && state.rides.length) {
    const other = state.rides.find((r) => !r.is_mine);
    if (other) {
      state.chatPartner = { id: other.user_id, name: other.full_name, job: other.job_title };
      document.getElementById('chatTitle').textContent = other.full_name;
      document.getElementById('chatSub').textContent = `🛡️ موثق بالبطاقة • ${other.job_title}`;
    }
  }
}

function toggleBottomSheet(forceCollapse) {
  const sh = document.getElementById('rideBottomSheet');
  if (!sh) return;
  state.sheetCollapsed = typeof forceCollapse === 'boolean' ? forceCollapse : !state.sheetCollapsed;
  sh.classList.toggle('collapsed', state.sheetCollapsed);
  document.getElementById('sheetToggleHint').textContent = state.sheetCollapsed ? '▲ فتح طلب المشوار' : '▼ تصغير الخريطة';
}

// ================= UBER COMPARATOR & CONTROLS =================
function estimateUberPrice(distanceKm, vehType) {
  const km = Math.max(1.5, Number(distanceKm) || 12);
  let raw = 32 + km * 13.5;
  if (vehType === 'moto') raw = 18 + km * 6.8;
  else if (vehType === 'scooter') raw = 16 + km * 6.2;
  else if (vehType === 'bike') raw = 14 + km * 4.8;
  return Math.max(30, Math.round(raw / 5) * 5);
}

function updateUberComparator() {
  const box = document.getElementById('uberComparatorBox');
  if (!box) return;
  const uberEst = estimateUberPrice(state.distanceKm, state.chosenVehicle);
  const vehName = VEHICLE_META[state.chosenVehicle].label;
  const userPrice = state.part === 'free' ? 0 : Math.max(0, Number(document.getElementById('customPriceInput').value) || 0);
  const diff = uberEst - userPrice;
  const pct = Math.round((Math.max(0, diff) / uberEst) * 100);

  if (state.part === 'free' || userPrice === 0) {
    box.innerHTML = `
      <div class="uber-compare-row"><span>أوبر (${vehName}): <span class="uber-strike">${uberEst} ج.م</span></span><strong style="color:var(--emerald);">توفير 100%</strong></div>
      <div class="sikka-saving-highlight">💚 مشوارك بـ 0 ج.م مع حد في طريقه!</div>`;
  } else if (diff > 0) {
    box.innerHTML = `
      <div class="uber-compare-row"><span>سعر أوبر (${vehName}):</span><span class="uber-strike">${uberEst} ج.م</span></div>
      <div class="sikka-saving-highlight">🔥 أوفر من أوبر بـ ${diff} ج.م (${pct}%) لأنه رايح نفس السكة!</div>`;
  } else {
    box.innerHTML = `<div style="color:var(--amber-light); font-weight:800;">💡 سعر أوبر ${uberEst} ج.م — اقترح حوالي ${Math.round((uberEst * 0.35) / 5) * 5} ج.م لمشاركة الطريق!</div>`;
  }
}

function selectVehicleFilter(v) {
  state.vehicleFilter = v;
  if (v !== 'all') {
    state.chosenVehicle = v;
    if (state.part === 'paid') {
      const uberEst = estimateUberPrice(state.distanceKm, v);
      document.getElementById('customPriceInput').value = Math.max(15, Math.round((uberEst * 0.35) / 5) * 5);
    }
  }
  document.querySelectorAll('.veh-chip').forEach((el) => el.classList.toggle('active', el.dataset.v === v));
  syncVehicleSeatsUI();
  updateUberComparator();
  renderFeed();
  renderMapPins();
}

function syncVehicleSeatsUI() {
  const meta = VEHICLE_META[state.chosenVehicle] || VEHICLE_META.car;
  document.getElementById('lblChosenVeh').textContent = `${meta.emoji} ${meta.label}`;
  if (meta.maxSeats === 1 && state.seats > 1) state.seats = 1;
  document.querySelectorAll('.seat-pill').forEach((btn) => {
    const s = Number(btn.dataset.s);
    btn.disabled = s > meta.maxSeats;
    btn.classList.toggle('active', s === state.seats);
  });
  document.getElementById('togAC').classList.toggle('hidden', state.chosenVehicle !== 'car');
}

function toggleGuarantee(kind) {
  if (kind === 'ac') { state.hasAC = !state.hasAC; document.getElementById('togAC').classList.toggle('active', state.hasAC); }
  else if (kind === 'nosmoke') { state.noSmoking = !state.noSmoking; document.getElementById('togNoSmoke').classList.toggle('active', state.noSmoking); }
  else if (kind === 'women') { state.womenOnly = !state.womenOnly; document.getElementById('togWomen').classList.toggle('active', state.womenOnly); }
}

function toggleWomenFilterOnly() {
  state.filterWomenOnlyMap = !state.filterWomenOnlyMap;
  const btn = document.getElementById('btnWomenFilterMap');
  btn.style.borderColor = state.filterWomenOnlyMap ? '#db2777' : '';
  btn.style.color = state.filterWomenOnlyMap ? '#db2777' : '';
  renderFeed();
  renderMapPins();
  toast(state.filterWomenOnlyMap ? '👩 فلتر رحلات السيدات فقط' : 'عرض جميع الرحلات');
}

async function changeRole(role) {
  state.role = role;
  syncRoleUI();
  if (state.user) {
    await fetch('/api/role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: state.user.id, role })
    });
  }
  renderFeed();
  renderMapPins();
}

function syncRoleUI() {
  document.getElementById('btnRoleRider').classList.toggle('active', state.role === 'rider');
  document.getElementById('btnRoleDriver').classList.toggle('active', state.role === 'driver');
  updatePublishTexts();
}

function changePart(part) {
  state.part = part;
  syncPartUI();
  updateUberComparator();
  renderFeed();
  renderMapPins();
  drawRoute();
}

function syncPartUI() {
  const isFree = state.part === 'free';
  document.getElementById('tabPartFree').classList.toggle('active', isFree);
  document.getElementById('tabPartPaid').classList.toggle('active', !isFree);
  const priceInput = document.getElementById('customPriceInput');
  const priceLbl = document.getElementById('priceInputLabel');
  if (isFree) {
    priceInput.value = 0;
    priceInput.disabled = true;
    priceLbl.textContent = 'مجاني في طريقي';
  } else {
    if (Number(priceInput.value) === 0) {
      const ue = estimateUberPrice(state.distanceKm, state.chosenVehicle);
      priceInput.value = Math.max(20, Math.round((ue * 0.35) / 5) * 5);
    }
    priceInput.disabled = false;
    priceLbl.textContent = 'حط سعرك (5-2500 ج.م)';
  }
  document.getElementById('btnPublishRide').className = `btn-publish ${isFree ? 'free' : 'paid'}`;
  updatePublishTexts();
}

function updatePublishTexts() {
  const isFree = state.part === 'free';
  const btn = document.getElementById('btnPublishRide');
  const vLabel = VEHICLE_META[state.chosenVehicle].label;
  btn.textContent = state.role === 'rider'
    ? (isFree ? `💚 اطلب ${vLabel} مجاناً في الطريق` : `🚀 اطلب ${vLabel} بسعرك الأوفر من أوبر`)
    : (isFree ? `💚 اعرض ${vLabel} مجاناً في طريقك` : `📢 انشر رحلتك (${vLabel}) واستقبل ركاب`);
}

function selectSeats(n) {
  if (n > VEHICLE_META[state.chosenVehicle].maxSeats) return;
  state.seats = n;
  document.querySelectorAll('.seat-pill').forEach((b) => b.classList.toggle('active', Number(b.dataset.s) === n));
  renderFeed();
  renderMapPins();
}

// ================= GPS MAP =================
function initRouteDropdowns() {
  const locs = window.SIKKA_DATA.locations;
  const pSel = document.getElementById('pickupSelect');
  const dSel = document.getElementById('dropoffSelect');
  pSel.innerHTML = ''; dSel.innerHTML = '';
  locs.forEach((l) => { pSel.add(new Option(l.name, l.id)); dSel.add(new Option(l.name, l.id)); });
  state.pickup = { ...locs[0] };
  state.dropoff = { ...locs[1] };
  pSel.value = state.pickup.id;
  dSel.value = state.dropoff.id;
}

function initMap() {
  map = L.map('gpsMap', { zoomControl: false }).setView([30.0444, 31.32], 12);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);
  map.on('click', (e) => {
    if (!state.mapPickMode) return;
    const pt = { id: `gps_${Date.now()}`, name: `موقع GPS (${e.latlng.lat.toFixed(3)}, ${e.latlng.lng.toFixed(3)})`, lat: e.latlng.lat, lng: e.latlng.lng };
    if (state.mapPickMode === 'pickup') { state.pickup = pt; addOrSelectOption('pickupSelect', pt); }
    else { state.dropoff = pt; addOrSelectOption('dropoffSelect', pt); }
    state.mapPickMode = null;
    document.getElementById('btnPickStart').classList.remove('active');
    document.getElementById('btnPickEnd').classList.remove('active');
    toggleBottomSheet(false);
    drawRoute();
  });
  drawRoute();
}

function addOrSelectOption(selId, pt) {
  const sel = document.getElementById(selId);
  sel.add(new Option(pt.name, pt.id));
  sel.value = pt.id;
}

function enableMapPick(mode) {
  state.mapPickMode = mode;
  document.getElementById('btnPickStart').classList.toggle('active', mode === 'pickup');
  document.getElementById('btnPickEnd').classList.toggle('active', mode === 'dropoff');
  toggleBottomSheet(true);
  toast('اضغط على الخريطة لتحديد الموقع 📍');
}

function onRouteChange() {
  const locs = window.SIKKA_DATA.locations;
  const p = locs.find((l) => l.id === document.getElementById('pickupSelect').value);
  const d = locs.find((l) => l.id === document.getElementById('dropoffSelect').value);
  if (p) state.pickup = { ...p };
  if (d) state.dropoff = { ...d };
  drawRoute();
}

function swapRoute() {
  const tmp = state.pickup; state.pickup = state.dropoff; state.dropoff = tmp;
  addOrSelectOption('pickupSelect', state.pickup);
  addOrSelectOption('dropoffSelect', state.dropoff);
  drawRoute();
}

function locateGPS() {
  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const pt = { id: 'my_gps', name: `موقعي الحي (${pos.coords.latitude.toFixed(3)}, ${pos.coords.longitude.toFixed(3)})`, lat: pos.coords.latitude, lng: pos.coords.longitude };
        state.pickup = pt; addOrSelectOption('pickupSelect', pt); drawRoute(); map.flyTo([pt.lat, pt.lng], 14);
        toast('📡 تم تحديد موقعك بالـ GPS');
      },
      () => { map.flyTo([state.pickup.lat, state.pickup.lng], 14); toast('📍 تم التمركز على نقطة انطلاقك'); }
    );
  }
}

async function drawRoute() {
  if (!map || !state.pickup || !state.dropoff) return;
  const sIcon = L.divIcon({ className: '', html: '<div class="pin-start"></div>', iconSize: [18, 18], iconAnchor: [9, 9] });
  const eIcon = L.divIcon({ className: '', html: '<div class="pin-end">🏁</div>', iconSize: [26, 26], iconAnchor: [13, 13] });

  if (startMarker) startMarker.setLatLng([state.pickup.lat, state.pickup.lng]);
  else startMarker = L.marker([state.pickup.lat, state.pickup.lng], { icon: sIcon }).addTo(map);
  if (endMarker) endMarker.setLatLng([state.dropoff.lat, state.dropoff.lng]);
  else endMarker = L.marker([state.dropoff.lat, state.dropoff.lng], { icon: eIcon }).addTo(map);

  const km = Math.max(1.5, +(haversine(state.pickup.lat, state.pickup.lng, state.dropoff.lat, state.dropoff.lng) * 1.28).toFixed(1));
  state.distanceKm = km;
  document.getElementById('lblDistance').textContent = `${km} كم • ${Math.max(5, Math.round(km * 1.7))} د`;
  updateUberComparator();

  routeCoordsCache = [[state.pickup.lat, state.pickup.lng], [(state.pickup.lat + state.dropoff.lat) / 2 + 0.008, (state.pickup.lng + state.dropoff.lng) / 2], [state.dropoff.lat, state.dropoff.lng]];
  paintPolyline(routeCoordsCache);

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${state.pickup.lng},${state.pickup.lat};${state.dropoff.lng},${state.dropoff.lat}?overview=full&geometries=geojson`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      if (data.routes && data.routes[0]) {
        routeCoordsCache = data.routes[0].geometry.coordinates.map((c) => [c[1], c[0]]);
        state.distanceKm = +(data.routes[0].distance / 1000).toFixed(1);
        document.getElementById('lblDistance').textContent = `${state.distanceKm} كم • ${Math.max(4, Math.round(data.routes[0].duration / 60))} د`;
        updateUberComparator();
        paintPolyline(routeCoordsCache);
      }
    }
  } catch (_) {}
}

function paintPolyline(coords) {
  if (routeLine) map.removeLayer(routeLine);
  routeLine = L.polyline(coords, { color: state.part === 'free' ? '#059669' : '#d97706', weight: 5, opacity: 0.92 }).addTo(map);
}

function fitMapRoute() {
  if (!map || !state.pickup || !state.dropoff) return;
  map.fitBounds([[state.pickup.lat, state.pickup.lng], [state.dropoff.lat, state.dropoff.lng]], { padding: [55, 55] });
}

function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371, dLat = ((lat2 - lat1) * Math.PI) / 180, dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ================= RIDES, NEGOTIATION & ACTIVE TRIP =================
async function loadRidesFromDB(isBackground = false) {
  if (!state.user) return;
  try {
    const res = await fetch(`/api/rides?user_id=${state.user.id}`);
    if (res.ok) {
      const data = await res.json();
      if (!isBackground || JSON.stringify(state.rides) !== JSON.stringify(data.rides || [])) {
        state.rides = data.rides || [];
        renderFeed();
        renderMapPins();
      }
    }
  } catch (_) {}
}

async function publishRideToDB() {
  if (!state.user) return;
  const priceVal = state.part === 'free' ? 0 : Number(document.getElementById('customPriceInput').value) || 0;
  if (state.part === 'paid' && (priceVal < 5 || priceVal > 2500)) {
    toast('⚠️ السعر يجب أن يكون بين 5 ج.م و 2500 ج.م');
    return;
  }

  const res = await fetch('/api/rides', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      user_id: state.user.id,
      listing_type: state.role === 'rider' ? 'rider_request' : 'driver_trip',
      part: priceVal === 0 ? 'free' : 'paid',
      vehicle_type: state.chosenVehicle,
      from_id: state.pickup.id, from_name: state.pickup.name, from_lat: state.pickup.lat, from_lng: state.pickup.lng,
      to_id: state.dropoff.id, to_name: state.dropoff.name, to_lat: state.dropoff.lat, to_lng: state.dropoff.lng,
      distance_km: state.distanceKm, seats: state.seats, proposed_price: priceVal,
      payment_method: document.getElementById('paymentMethodSelect').value,
      has_ac: state.hasAC, no_smoking: state.noSmoking, women_only: state.womenOnly,
      note: document.getElementById('rideNoteInput').value.trim()
    })
  });

  if (res.ok) {
    document.getElementById('rideNoteInput').value = '';
    await loadRidesFromDB();
    if (!isWebMode()) switchAppTab('offers');
    toast('✅ تم نشر مشوارك في الداتابيز المشتركة!');
  } else {
    const d = await res.json();
    toast(`⚠️ ${d.error || 'تأكد من السعر'}`);
  }
}

async function cancelMyRide(rideId) {
  if (!state.user) return;
  await fetch('/api/rides/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ride_id: rideId, user_id: state.user.id })
  });
  await loadRidesFromDB();
  toast('🗑️ تم إلغاء الإعلان');
}

function getVisibleRides() {
  return state.rides.filter((r) => {
    if (state.filterWomenOnlyMap && !r.women_only) return false;
    if (state.vehicleFilter !== 'all' && r.vehicle_type !== state.vehicleFilter) return false;
    if (r.is_mine) return r.part === state.part;
    const targetType = state.role === 'rider' ? 'driver_trip' : 'rider_request';
    if (r.listing_type !== targetType || r.part !== state.part) return false;
    if (state.role === 'rider' && r.seats < state.seats) return false;
    return true;
  });
}

function renderFeed() {
  const list = getVisibleRides();
  const container = document.getElementById('feedContainer');
  document.getElementById('feedHeading').textContent = state.role === 'rider' ? '🚘🏍️🛵🚲 كباتن رايحين في نفس طريقك' : '🙋‍♂️ ركاب موثقين على سكتك';
  document.getElementById('feedCounter').textContent = `${list.length} متاح`;
  const badge = document.getElementById('offersCountBadge');
  if (badge) badge.textContent = list.length;

  if (!list.length) {
    container.innerHTML = `<div class="card" style="text-align:center; color:var(--text-muted); font-size:0.8rem;">لا توجد عروض لهذا الفلتر حالياً.</div>`;
    return;
  }

  container.innerHTML = list.map((r) => {
    const vMeta = VEHICLE_META[r.vehicle_type] || VEHICLE_META.car;
    const effectivePrice = r.status === 'accepted' && r.agreed_price !== null ? Number(r.agreed_price) : Number(r.proposed_price);
    const isFree = effectivePrice === 0;
    const uberEst = Number(r.uber_estimate) || estimateUberPrice(r.distance_km, r.vehicle_type);
    const savedAmt = Math.max(0, uberEst - effectivePrice);
    const savedPct = Math.round((savedAmt / uberEst) * 100);
    const priceText = r.status === 'accepted' && r.agreed_price !== null ? `تم الاتفاق: ${effectivePrice} ج.م ✅` : (isFree ? 'مجاناً • 0 ج.م' : `${effectivePrice} ج.م`);

    const offersHtml = (r.offers || []).map((o) => {
      const isIncomingToMe = state.user && o.to_user_id === state.user.id;
      const oDiff = Math.max(0, uberEst - o.amount);
      return `
        <div class="offer-item ${o.status}">
          <div style="display:flex; justify-content:space-between; font-weight:800;">
            <span>💬 ${esc(o.from_name)}: ${o.amount === 0 ? 'مجاناً' : o.amount + ' ج.م'}</span>
            <span>${o.status === 'accepted' ? '✅ مقبول' : o.status === 'rejected' ? '❌ مرفوض' : '⏳ معلق'}</span>
          </div>
          ${oDiff > 0 ? `<div style="color:var(--emerald); font-size:0.7rem; font-weight:800;">📊 أقل من أوبر (${uberEst} ج.م) بـ ${oDiff} ج.م</div>` : ''}
          <div style="color:var(--text-muted);">${esc(o.note)}</div>
          ${o.status === 'pending' && isIncomingToMe ? `
            <div class="offer-actions">
              <button class="c-btn approve" onclick="respondToOffer(${o.id}, 'accept', ${r.id})">✅ موافق</button>
              <button class="c-btn reject" onclick="respondToOffer(${o.id}, 'reject', ${r.id})">❌ رفض</button>
              <button class="c-btn negotiate" onclick="openNegotiateModal(${r.id}, ${o.from_user_id}, ${o.amount}, ${uberEst})">🔄 سعر مقابل</button>
            </div>` : ''}
        </div>`;
    }).join('');

    return `
      <div class="card ${r.is_mine ? 'mine' : ''} ${r.women_only ? 'women-card' : ''}">
        <div class="card-top">
          <div class="user-row">
            <div class="avatar">${vMeta.emoji}</div>
            <div>
              <div class="user-name">${esc(r.full_name)} ${r.is_mine ? '<span style="color:#2563eb; font-size:0.7rem;">• إعلانك</span>' : ''}</div>
              <span class="kyc-line">🛡️ بطاقة موثقة: ${esc(r.masked_national_id)}</span>
              <span class="job-line">💼 ${esc(r.job_title)}</span>
            </div>
          </div>
          <div>
            <span class="price-chip ${isFree ? 'free' : 'paid'}">${priceText}</span>
            <span class="card-uber-tag">أوبر: ${uberEst} ج.م</span>
          </div>
        </div>
        <div class="card-saving-strip">${isFree ? `💚 أوفر بـ ${uberEst} ج.م (100%) عن أوبر — مجاناً في طريقي` : `🔥 أقل من أوبر بـ ${savedAmt} ج.م (وفّرت ${savedPct}%) لأنه في طريقه!`}</div>
        <div class="route-strip"><span>📍 ${esc(r.from_name.split(' - ')[0])} ⬅️ ${esc(r.to_name.split(' - ')[0])}</span><span>💺 ${r.seats} كرسي</span></div>
        <div class="perks-badges">
          ${r.women_only ? '<span class="perk-pill women">👩 سيدات فقط</span>' : ''}
          <span class="perk-pill">${PAYMENT_LABELS[r.payment_method] || PAYMENT_LABELS.cash_instapay}</span>
          ${r.vehicle_type === 'car' && r.has_ac ? '<span class="perk-pill">❄️ تكييف</span>' : ''}
          ${r.no_smoking ? '<span class="perk-pill">🚭 لا تدخين</span>' : ''}
          <span class="perk-pill">⭐ ${r.rating || 5}</span>
        </div>
        <div class="note-text">"${esc(r.note)}"</div>
        ${offersHtml ? `<div class="offers-list">${offersHtml}</div>` : ''}
        ${!r.is_mine && r.status === 'open' ? `
          <div class="card-btns">
            <button class="c-btn approve" onclick="directAcceptRide(${r.id}, ${r.proposed_price})">✅ موافق (${isFree ? '0' : r.proposed_price} ج.م)</button>
            ${state.role === 'driver' && !isFree ? `<button class="c-btn approve" onclick="sendOfferToDB(${r.id}, ${r.user_id}, 0, 'هاخدك ببلاش في طريقي')">💚 ببلاش</button>` : ''}
            <button class="c-btn negotiate" onclick="openNegotiateModal(${r.id}, ${r.user_id}, ${r.proposed_price}, ${uberEst})">💬 حط سعرك</button>
            <button class="c-btn" style="flex:0 0 auto;" onclick="openChatWith(${r.user_id}, '${escAttr(r.full_name)}', '${escAttr(r.job_title)}')">💬</button>
          </div>` : r.is_mine && r.status === 'open' ? `
          <div class="card-btns"><button class="c-btn reject" onclick="cancelMyRide(${r.id})">🗑️ إلغاء إعلاني</button></div>` : r.status === 'accepted' ? `
          <div class="card-btns"><button class="c-btn approve" onclick="startLiveGPSTracking(${r.id})">📡 تتبع على الخريطة</button></div>` : ''}
      </div>`;
  }).join('');
}

function renderMapPins() {
  if (!map) return;
  entityMarkers.forEach((m) => map.removeLayer(m));
  entityMarkers = [];
  getVisibleRides().forEach((r) => {
    const isFree = Number(r.proposed_price) === 0;
    const vMeta = VEHICLE_META[r.vehicle_type] || VEHICLE_META.car;
    const emoji = r.listing_type === 'rider_request' ? '🙋‍♂️' : vMeta.emoji;
    const icon = L.divIcon({ className: '', html: `<div class="pin-marker ${isFree ? 'free' : 'paid'}">${emoji}</div>`, iconSize: [36, 36], iconAnchor: [18, 18] });
    const m = L.marker([r.from_lat, r.from_lng], { icon }).addTo(map);
    m.on('click', () => { if (!isWebMode()) switchAppTab('offers'); });
    entityMarkers.push(m);
  });
}

function openNegotiateModal(rideId, targetUserId, currentPrice, uberEst = 200) {
  state.negTargetRide = rideId; state.negTargetUserId = targetUserId; state.negUberEstimate = uberEst || 200;
  document.getElementById('negPriceInput').value = currentPrice > 0 ? Math.max(15, currentPrice - 10) : 45;
  document.getElementById('negNoteInput').value = '';
  updateModalUberCompare();
  document.getElementById('negotiateModal').classList.remove('hidden');
}

function updateModalUberCompare() {
  const val = Math.max(0, Number(document.getElementById('negPriceInput').value) || 0);
  const ue = state.negUberEstimate, diff = ue - val;
  document.getElementById('modalUberCompare').innerHTML = diff > 0
    ? `📊 أوبر بـ <span class="uber-strike">${ue} ج.م</span> — عرضك أقل بـ <strong>${diff} ج.م</strong>!`
    : `💡 سعر أوبر ${ue} ج.م`;
}

function closeNegotiateModal() { document.getElementById('negotiateModal').classList.add('hidden'); }

async function submitNegotiationOffer() {
  const amt = Math.max(0, Number(document.getElementById('negPriceInput').value) || 0);
  const note = document.getElementById('negNoteInput').value.trim();
  closeNegotiateModal();
  await sendOfferToDB(state.negTargetRide, state.negTargetUserId, amt, note);
}

async function directAcceptRide(rideId, price) {
  const ride = state.rides.find((r) => r.id === rideId);
  if (ride) await sendOfferToDB(rideId, ride.user_id, price, 'موافق على السعر والشروط');
}

async function sendOfferToDB(rideId, toUserId, amount, note) {
  if (!state.user) return;
  const res = await fetch('/api/offers', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ride_id: rideId, from_user_id: state.user.id, to_user_id: toUserId, amount, note })
  });
  const data = await res.json();
  await loadRidesFromDB();
  if (data.auto_feedback === 'accepted') { toast(`✅ تم القبول (${amount} ج.م)! بدأت الرحلة.`); startLiveGPSTracking(rideId); }
  else if (data.auto_feedback === 'countered') toast('🔄 وصلك سعر مقابل أوفر من أوبر! وافق أو ارفض.');
  else toast('📨 تم إرسال العرض للطرف التاني');
}

async function respondToOffer(offerId, action, rideId) {
  const res = await fetch('/api/offers/respond', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ offer_id: offerId, action })
  });
  if (res.ok) {
    await loadRidesFromDB();
    if (action === 'accept') { toast('✅ تم الاتفاق! بدأت الرحلة.'); startLiveGPSTracking(rideId); }
    else toast('❌ تم رفض العرض');
  }
}

function startLiveGPSTracking(rideId) {
  const ride = state.rides.find((r) => r.id === rideId);
  if (!ride) return;
  if (!isWebMode()) { switchAppTab('map'); toggleBottomSheet(true); }

  const vMeta = VEHICLE_META[ride.vehicle_type] || VEHICLE_META.car;
  let partnerId = ride.user_id, partnerName = `${vMeta.emoji} ${ride.full_name}`, partnerMeta = `🛡️ بطاقة (${ride.masked_national_id})`;
  if (ride.is_mine && ride.offers && ride.offers.length) {
    const acc = ride.offers.find((o) => o.status === 'accepted') || ride.offers[0];
    partnerId = acc.from_user_id; partnerName = `${vMeta.emoji} ${acc.from_name}`; partnerMeta = `🛡️ بطاقة (${acc.from_masked_nid})`;
  }
  const finalPrice = ride.agreed_price !== null ? Number(ride.agreed_price) : Number(ride.proposed_price);
  const uberEst = Number(ride.uber_estimate) || 200, saved = Math.max(0, uberEst - finalPrice);

  state.activeTrip = { rideId, partnerId, partnerName, partnerMeta, finalPrice, pin: ride.safety_pin || '4829' };
  document.getElementById('activeRideBar').classList.remove('hidden');
  document.getElementById('activePartnerName').textContent = partnerName;
  document.getElementById('activePartnerMeta').textContent = partnerMeta;
  document.getElementById('activeSafetyPin').textContent = `🔐 PIN: ${state.activeTrip.pin}`;
  document.getElementById('activeSavedVsUber').textContent = saved > 0 ? `وفّرت ${saved} ج.م عن أوبر` : '';
  const chip = document.getElementById('activePriceChip');
  chip.className = `price-chip ${finalPrice === 0 ? 'free' : 'paid'}`;
  chip.textContent = finalPrice === 0 ? '0 ج.م' : `${finalPrice} ج.م`;

  const coords = routeCoordsCache.length > 1 ? routeCoordsCache : [[ride.from_lat, ride.from_lng], [ride.to_lat, ride.to_lng]];
  if (activeCarMarker) map.removeLayer(activeCarMarker);
  const icon = L.divIcon({ className: '', html: `<div class="pin-marker active-car">${vMeta.emoji}</div>`, iconSize: [44, 44], iconAnchor: [22, 22] });
  activeCarMarker = L.marker(coords[0], { icon, zIndexOffset: 900 }).addTo(map);
  map.fitBounds(coords, { padding: [50, 50] });

  if (activeTimer) clearInterval(activeTimer);
  let idx = 0;
  activeTimer = setInterval(() => {
    idx++;
    if (idx >= coords.length) {
      clearInterval(activeTimer);
      document.getElementById('activeStatusBadge').textContent = '🎉 وصلتم بالسلامة';
      document.getElementById('activeProgressFill').style.width = '100%';
      return;
    }
    activeCarMarker.setLatLng(coords[idx]);
    const pct = Math.round((idx / (coords.length - 1)) * 100);
    document.getElementById('activeProgressFill').style.width = `${pct}%`;
    document.getElementById('activeEtaText').textContent = `📡 تحرك GPS حي • ${pct}%`;
  }, 850);
}

function triggerEmergencySOS() {
  if (state.activeTrip) toast(`🆘 تم إرسال موقع الـ GPS والبطاقة وكود (${state.activeTrip.pin}) للطوارئ!`);
}

function finishActiveTrip() {
  if (activeTimer) clearInterval(activeTimer);
  if (activeCarMarker) map.removeLayer(activeCarMarker);
  const ended = state.activeTrip;
  state.activeTrip = null;
  document.getElementById('activeRideBar').classList.add('hidden');
  toggleBottomSheet(false);
  if (ended) openReviewModal(ended.partnerId, `⭐ تقييم المشوار مع ${ended.partnerName}`, ended.rideId);
}

// ================= REVIEWS & CHAT =================
function openReviewModal(targetUid, title, rideId = null) {
  state.reviewTargetUserId = targetUid; state.reviewRideId = rideId;
  document.getElementById('reviewModalTitle').textContent = title || '⭐ تقييم سِكَّة';
  document.getElementById('reviewCommentInput').value = '';
  setReviewStars(5);
  document.getElementById('reviewModal').classList.remove('hidden');
}

function setReviewStars(n) {
  state.reviewStars = n;
  document.querySelectorAll('#starSelector span').forEach((sp, i) => { sp.style.opacity = i < n ? '1' : '0.25'; });
}
function closeReviewModal() { document.getElementById('reviewModal').classList.add('hidden'); }

async function submitReviewToDB() {
  if (!state.user) return;
  const comment = document.getElementById('reviewCommentInput').value.trim() || 'تجربة ممتازة وموفرة!';
  await fetch('/api/reviews', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reviewer_id: state.user.id, target_user_id: state.reviewTargetUserId, ride_id: state.reviewRideId, stars: state.reviewStars, comment })
  });
  closeReviewModal();
  await loadRidesFromDB();
  toast('⭐ شكراً! تم حفظ تقييمك.');
}

async function openChatWith(userId, name, job) {
  state.chatPartner = { id: userId, name, job };
  document.getElementById('chatTitle').textContent = name;
  document.getElementById('chatSub').textContent = `🛡️ موثق بالبطاقة • ${job}`;
  if (isWebMode()) toggleWebChat(true);
  else switchAppTab('chat');
}

function openChatWithActive() {
  if (state.activeTrip) openChatWith(state.activeTrip.partnerId, state.activeTrip.partnerName, state.activeTrip.partnerMeta);
}

async function fetchChatMessages() {
  if (!state.user || !state.chatPartner) return;
  const res = await fetch(`/api/messages?user1=${state.user.id}&user2=${state.chatPartner.id}`);
  if (!res.ok) return;
  const data = await res.json();
  const body = document.getElementById('chatBody');
  if (!data.messages.length) {
    body.innerHTML = `<div style="text-align:center; color:var(--text-muted); font-size:0.78rem; margin-top:24px;">ابدأ المحادثة مع ${esc(state.chatPartner.name)}</div>`;
    return;
  }
  body.innerHTML = data.messages.map((m) => {
    const mine = m.sender_id === state.user.id;
    let gpsHtml = '';
    if (m.gps_json) {
      try { const g = JSON.parse(m.gps_json); gpsHtml = `<div style="margin-top:4px; padding:4px 7px; background:rgba(0,0,0,0.2); border-radius:6px; font-size:0.7rem;">📍 ${esc(g.name)} (${g.lat}, ${g.lng})</div>`; } catch (_) {}
    }
    return `<div class="bubble ${mine ? 'me' : 'them'}">${esc(m.text)}${gpsHtml}</div>`;
  }).join('');
  body.scrollTop = body.scrollHeight;
}

async function submitChatMsg(e) {
  e.preventDefault();
  const inp = document.getElementById('chatTextInput');
  const txt = inp.value.trim();
  if (!txt) return;
  inp.value = '';
  await postChatMessage(txt);
}
async function sendQuickMsg(txt) { await postChatMessage(txt); }
async function sendGPSInChat() {
  if (state.pickup) await postChatMessage('📍 موقعي الحالي على الـ GPS', { name: state.pickup.name, lat: state.pickup.lat.toFixed(4), lng: state.pickup.lng.toFixed(4) });
}
async function postChatMessage(text, gps = null) {
  if (!state.user || !state.chatPartner) return;
  await fetch('/api/messages', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sender_id: state.user.id, receiver_id: state.chatPartner.id, text, gps })
  });
  await fetchChatMessages();
}

function openDefectsModal() { document.getElementById('defectsModal').classList.remove('hidden'); }
function closeDefectsModal() { document.getElementById('defectsModal').classList.add('hidden'); }

function toast(msg) {
  const box = document.getElementById('toastBox');
  while (box.children.length >= 2) box.firstElementChild.remove();
  const item = document.createElement('div');
  item.className = 'toast-item';
  item.textContent = msg;
  box.appendChild(item);
  setTimeout(() => item.remove(), 3000);
}
function esc(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function escAttr(s) { return esc(s).replace(/'/g, '&#39;'); }
