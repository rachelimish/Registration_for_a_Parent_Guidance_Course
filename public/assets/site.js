// קוד משותף לכל עמודי האתר
{
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const loadedAt = Date.now();
  // זיכרון בדפדפן (עטוף, כי בחלק מהדפדפנים הוא חסום)
  const mem = {
    get: k => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
    del: k => { try { localStorage.removeItem(k); } catch {} },
  };
  // באיזה עמוד אנחנו: קרית אתא (ka) או רכסים (rech) - לכל קורס הרשמה נפרדת
  const COURSE = document.body.dataset.course === 'rech' ? 'rech' : 'ka';
  const TKEY = COURSE === 'rech' ? 'courseToken_rech' : 'courseToken';
  const OTHER_TKEY = COURSE === 'rech' ? 'courseToken' : 'courseToken_rech';
  const otherInfo = c => (c === 'rech' ? { city: 'רכסים', page: 'rechasim.html' } : { city: 'קרית אתא', page: './' });
  const escHtml = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let state = 'open';

  // ----- כמה ימים נותרו לפתיחה (לפי שעון ישראל) -----
  {
    const today = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Jerusalem' }));
    today.setHours(0, 0, 0, 0);
    const [sy, sm, sd] = (document.body.dataset.start || '2026-12-29').split('-').map(Number);
    const days = Math.round((new Date(sy, sm - 1, sd) - today) / 864e5);
    const cd = $('#countdown');
    if (!cd) {}
    else if (days > 1) cd.textContent = ` · עוד ${days} ימים`;
    else if (days === 1) cd.textContent = ' · מחר!';
    else if (days === 0) cd.textContent = ' · היום!';
  }

  // ----- 15 מפגשים -----
  if ($('#steps')) $('#steps').innerHTML = Array.from({ length: 15 }, (_, i) =>
    `<div class="step${i === 14 ? ' last' : ''}"><i>${i + 1}</i></div>`).join('');

  // ----- סרגל עליון ותפריט -----
  const topbar = $('#topbar');
  const menuBtn = $('#menuBtn');
  menuBtn.addEventListener('click', () => {
    const open = topbar.classList.toggle('open');
    menuBtn.setAttribute('aria-expanded', String(open));
  });
  $$('#nav a').forEach(a => a.addEventListener('click', () => { topbar.classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); }));

  // ----- טאבים: הרשמה / שיחה חוזרת -----
  function openTab(which) {
    $$('.tab').forEach(t => t.setAttribute('aria-selected', String(t.id === 'tab-' + which)));
    if (!$('#panel-register')) return;
    $('#panel-register').hidden = which !== 'register';
    $('#panel-callback').hidden = which !== 'callback';
  }
  $$('.tab').forEach(t => t.addEventListener('click', () => openTab(t.id.replace('tab-', ''))));
  $$('[data-open]').forEach(a => a.addEventListener('click', () => openTab(a.dataset.open)));

  // ----- בחירת קבוצה: הכרטיס שנלחץ נצבע, ואז עוברים לראש העמוד של הקבוצה -----
  $$('.pick__btn').forEach(btn => btn.addEventListener('click', e => {
    e.preventDefault();
    if (btn.classList.contains('is-here')) { scrollTo({ top: 0, behavior: 'smooth' }); return; }
    $$('.pick__btn').forEach(b => b.classList.toggle('is-here', b === btn));
    setTimeout(() => { location.href = btn.getAttribute('href'); }, 280);
  }));

  // ----- מצב ההרשמה -----
  function setRegisterLabels(text) {
    ['#heroRegister', '#finalRegister'].forEach(s => { const el = $(s); if (el) el.firstChild.textContent = text + ' '; });
    if ($('#stickyBtn')) $('#stickyBtn').textContent = text;
  }
  function applyState(s) {
    document.documentElement.dataset.reg = s;
    state = s;
    const pill = $('#statusPill');
    pill.classList.remove('show');
    if (s === 'closed') { document.body.classList.add('is-closed'); setRegisterLabels('ההרשמה נסגרה'); return; }
    if (s === 'last' && COURSE !== 'rech') { $('#statusText').textContent = document.body.dataset.lastText || 'נותרו מקומות אחרונים!'; pill.classList.add('show'); }
    if (s === 'full') {
      $('#statusText').textContent = 'הקבוצה מלאה - אפשר להצטרף לרשימת ההמתנה';
      pill.classList.add('show');
      $('#panel-register').classList.add('is-full');
      $('#regTitle').textContent = 'הצטרפות לרשימת ההמתנה';
      $('#regSub').textContent = 'מלאי את הפרטים ונעדכן אותך אם יתפנה מקום.';
      $('#regBtn').textContent = 'הצטרפות לרשימת ההמתנה';
      setRegisterLabels('הצטרפות לרשימת ההמתנה');
    }
  }
  if ($('#registerForm')) fetch('/api/status' + (COURSE === 'rech' ? '?c=rech' : ''), { cache: 'no-store' }).then(r => r.json()).then(d => applyState(d.state || 'open')).catch(() => {});

  // ----- ולידציה -----
  const phoneOk = v => { let d = v.replace(/[^\d+]/g, ''); if (d.startsWith('+972')) d = '0' + d.slice(4); d = d.replace(/\D/g, ''); return /^0(5\d{8}|7\d{8}|[23489]\d{7})$/.test(d); };
  const emailOk = v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());

  function validate(form) {
    const errs = {};
    const f = form.elements;
    if (f.name.value.trim().length < 2) errs.name = 'נא למלא שם';
    if (!phoneOk(f.phone.value)) errs.phone = 'מספר הטלפון אינו תקין';
    if (f.email) {
      const v = f.email.value.trim();
      if ((f.email.required || v) && !emailOk(v)) errs.email = 'כתובת המייל אינה תקינה';
    }
    if (f.resident && !f.resident.checked) errs.resident = 'ההרשמה לקבוצה בקרית אתא מיועדת לתושבות העיר בלבד';
    if (!f.consent.checked) errs.consent = 'יש לאשר כדי להמשיך';
    return errs;
  }
  function showErrors(form, errs) {
    $$('.err', form).forEach(e => e.textContent = errs[e.dataset.for] || '');
    $$('input[name=name],input[name=phone],input[name=email]', form).forEach(i => i.setAttribute('aria-invalid', errs[i.name] ? 'true' : 'false'));
    const first = Object.keys(errs)[0];
    if (first) { const el = form.querySelector(`[name="${first}"]`); el?.focus(); }
  }
  function formError(form, msg) { const box = $('.form-error', form); box.textContent = msg || ''; box.classList.toggle('show', !!msg); }

  const icon = {
    ok: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>',
  };
  function showResult(card, kind, title, text, again, extra = '') {
    card.innerHTML = `<div class="result result--${kind}"><div class="result__icon">${icon[kind]}</div><h3>${title}</h3><p>${text}</p>${extra}${again ? '<button class="linkish" type="button">חזרה לטופס</button>' : ''}</div>`;
    if (again) $('.linkish', card).addEventListener('click', () => location.reload());
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function submit(form, url, extra, onDone) {
    formError(form, '');
    const errs = validate(form);
    showErrors(form, errs);
    if (Object.keys(errs).length) return;
    const btn = $('button[type=submit]', form);
    btn.disabled = true; btn.classList.add('loading');
    const f = form.elements;
    const payload = { name: f.name.value, phone: f.phone.value, consent: f.consent.checked, website: f.website.value, t: loadedAt, ...extra() };
    if (f.email) payload.email = f.email.value;
    if (f.resident) payload.resident = f.resident.checked;
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const data = await res.json().catch(() => ({}));
      if (data.code === 'INVALID') { showErrors(form, data.errors || {}); return; }
      if (data.code === 'RATE') { formError(form, 'נשלחו יותר מדי בקשות. נסי שוב מאוחר יותר.'); return; }
      if (data.code === 'CLOSED') { applyState('closed'); return; }
      if (!res.ok || data.code === 'SERVER') { formError(form, 'משהו השתבש. נסי שוב בעוד רגע.'); return; }
      onDone(data.code, data);
    } catch {
      formError(form, 'אין חיבור לאינטרנט כרגע. נסי שוב בעוד רגע.');
    } finally {
      btn.disabled = false; btn.classList.remove('loading');
    }
  }
  const none = () => ({});

  // ----- אחרי הרשמה: הוספה ליומן, שיתוף וחגיגה -----
  const EVENT = COURSE === 'rech' ? {
    title: 'קורס הנחיית הורים - מפגש ראשון',
    details: 'קורס הנחיית הורים עם חנה שרה מישקובסקי. 15 מפגשים בימי שני בשעה 21:00.',
    location: 'מתנ"ס רכסים',
    start: '20261228T190000Z', end: '20261228T203000Z', // 21:00-22:30 שעון ישראל
  } : {
    title: 'קורס הנחיית הורים - מפגש ראשון',
    details: 'קורס הנחיית הורים עם חנה שרה מישקובסקי. 15 מפגשים בימי שלישי בשעה 21:00. המיקום המדויק יעודכן בהמשך.',
    location: 'קרית אתא',
    start: '20261229T190000Z', end: '20261229T203000Z', // 21:00-22:30 שעון ישראל
  };
  const gcal = 'https://calendar.google.com/calendar/render?action=TEMPLATE'
    + '&text=' + encodeURIComponent(EVENT.title) + '&dates=' + EVENT.start + '/' + EVENT.end
    + '&details=' + encodeURIComponent(EVENT.details) + '&location=' + encodeURIComponent(EVENT.location);
  function afterRegisterHtml() {
    return `<div class="after">
      <span class="after__label">שלא תשכחי:</span>
      <a class="btn btn--teal btn--sm" href="${gcal}" target="_blank" rel="noopener">הוסיפי ליומן גוגל</a>
    </div>`;
  }
  const DUCKY = '<svg viewBox="0 0 40 34" aria-hidden="true"><ellipse cx="22" cy="24" rx="15" ry="9" fill="#f6cf5c"/><path d="M30 21c4-1 8 1 9 4-4 2-8 2-10 0z" fill="#efc04a"/><circle cx="13" cy="13" r="8" fill="#f6cf5c"/><circle cx="11" cy="11.5" r="1.4" fill="#22363b"/><path d="M5 13.5l-5 1.5 5 2z" fill="#e3893a"/></svg>';
  function celebrate() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('a11y-still')) return;
    const box = document.createElement('div'); box.className = 'party'; box.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 18; i++) {
      const d = document.createElement('span');
      const x = (Math.random() - .5) * 260, y = -(innerHeight * (.45 + Math.random() * .4));
      d.style.cssText = `left:${5 + Math.random() * 90}%;--x:${x}px;--y:${y}px;--r:${(Math.random() - .5) * 70}deg;--d:${2 + Math.random() * 1.2}s;animation-delay:${Math.random() * .4}s;transform:scale(${.7 + Math.random() * .6})`;
      d.innerHTML = DUCKY; box.appendChild(d);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 4200);
  }

  $('#registerForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const card = $('#panel-register');
    submit(e.target, '/api/register', () => ({ course: COURSE, referred: e.target.elements.referred?.value || '' }), (code, data) => {
      if (data?.token) mem.set(TKEY, data.token);
      if (code === 'OK') {
        showResult(card, 'ok', 'נרשמת בהצלחה!', 'מקומך בקורס שמור. שלחנו לך מייל אישור, ונתקשר אלייך בקרוב להסדרת התשלום.<br><small style="display:block;margin-top:8px">לא קיבלת מייל? בדקי בתיקיית הספאם וסמני "לא ספאם".</small>', false, afterRegisterHtml());
        celebrate();
      }
      else if (code === 'WAITLIST') showResult(card, 'info', 'נרשמת לרשימת ההמתנה', 'כל המקומות בקבוצה תפוסים. אם יתפנה מקום ניצור איתך קשר מיד. שלחנו לך מייל אישור.<br><small style="display:block;margin-top:8px">לא קיבלת מייל? בדקי בתיקיית הספאם וסמני "לא ספאם".</small>');
      else if (code === 'DUPLICATE') showResult(card, 'info', 'כבר נרשמת לקורס', 'כתובת המייל הזו כבר רשומה לקורס, ואין צורך להירשם שוב.', true);
      else if (code === 'OTHER_COURSE') showOther(card, data, 'register');
      else if (code === 'DUPLICATE_WAITLIST') showResult(card, 'info', 'כבר נמצאת ברשימת ההמתנה', 'כתובת המייל הזו כבר רשומה ברשימת ההמתנה. ניצור קשר אם יתפנה מקום.', true);
    });
  });

  $('#callbackForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const city = e.target.dataset.city;
    submit(e.target, '/api/callback', () => (city ? { city } : {}), code => {
      const card = $('#panel-callback');
      if (code === 'REGISTERED_OTHER') showOther(card, data, 'callback');
      else if (code === 'REGISTERED') showResult(card, 'info', 'את כבר רשומה לקורס', 'אין צורך להשאיר פרטים. נחזור אלייך בקרוב להסדרת התשלום.');
      else if (code === 'WAITLISTED') showResult(card, 'info', 'את כבר ברשימת ההמתנה', 'אין צורך להשאיר פרטים. אם יתפנה מקום, ניצור איתך קשר.');
      else showResult(card, 'ok', 'הפרטים התקבלו!', code === 'ALREADY' ? 'קיבלנו את הפרטים שלך, ונחזור אלייך בהקדם.' : 'תודה! נחזור אלייך טלפונית בהקדם.');
    });
  });

  $('#consultForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const form = e.target;
    const extra = () => ({
      mode: 'frontal',
      days: $$('input[name=days]:checked', form).map(i => i.value),
      times: $$('input[name=times]:checked', form).map(i => i.value),
      notes: form.elements.notes.value,
    });
    submit(form, '/api/consult', extra, (code, data) => {
      if (code === 'RECENT') { rememberConsult(data.nextAt); return showConsultRecent(data.nextAt); }
      rememberConsult(data?.nextAt);
      showResult($('#panel-consult'), 'ok', 'הבקשה התקבלה!', 'תודה! נחזור אלייך בהקדם כדי לתאם יחד את המועד הנוח לך. שלחנו לך גם מייל אישור (אם הוא לא מופיע, כדאי להציץ בתיקיית הספאם).');
    });
  });

  // ----- ייעוץ פרטני: בקשה אחת בכל 10 ימים -----
  const COOLDOWN = 10 * 864e5;
  const dm = ms => new Date(ms).toLocaleDateString('en-GB', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric' });
  function rememberConsult(nextAt) { if (nextAt) mem.set('consultNext', String(nextAt)); }
  function showConsultRecent(nextAt) {
    const card = $('#panel-consult'); if (!card) return;
    const since = Number(nextAt) - COOLDOWN;
    showResult(card, 'info', 'הבקשה שלך כבר אצלנו', `קיבלנו את בקשתך מ-${dm(since)}, ונחזור אלייך בהקדם.<br>אפשר לשלוח בקשה חדשה החל מ-${dm(Number(nextAt))}.`, false,
      '<button class="linkish" type="button" data-notme>לא את? לבקשה חדשה</button>');
    $('[data-notme]', card).addEventListener('click', () => { mem.del('consultNext'); location.reload(); });
  }
  {
    const n = Number(mem.get('consultNext'));
    if ($('#consultForm') && n > Date.now()) showConsultRecent(n);
  }

  // ----- זיהוי מי שכבר נרשמה: מהדפדפן, או מהקישור האישי במייל -----
  {
    const qp = new URLSearchParams(location.search);
    const m = qp.get('m');
    if (m) {
      mem.set(TKEY, m);
      qp.delete('m');
      history.replaceState(null, '', location.pathname + (qp.toString() ? '?' + qp : '') + location.hash);
    }
    const token = mem.get(TKEY);
    const forms = $('.forms');
    const otherToken = mem.get(OTHER_TKEY);
    if (forms && !token && otherToken && $('#registerForm')) {
      fetch('/api/me?t=' + encodeURIComponent(otherToken), { cache: 'no-store' }).then(r => r.json()).then(d => {
        if (d.state === 'registered' && (d.course || 'ka') !== COURSE) renderOther(forms, d);
        else if (d.state === 'none') mem.del(OTHER_TKEY);
      }).catch(() => {});
    }
    if (forms && token && $('#registerForm')) {
      fetch('/api/me?t=' + encodeURIComponent(token), { cache: 'no-store' }).then(r => r.json()).then(d => {
        if ((d.state === 'registered' || d.state === 'waitlist') && (d.course || 'ka') === COURSE) renderMe(forms, token, d, !!m);
        else if (d.state === 'none') mem.del(TKEY);
      }).catch(() => {});
    }
  }
  // רשומה לקורס השני: אי אפשר להירשם (או להשאיר פרטים) גם כאן, עד שמבטלים שם
  function showOther(card, d, why) {
    const link = `<a class="btn btn--teal btn--sm" href="${d.page.replace(/^\//, '') || './'}" style="margin-top:12px;width:auto">לעמוד הקורס ב${d.city}</a>`;
    showResult(card, 'info', `את כבר רשומה לקורס ב${d.city}`,
      why === 'callback'
        ? `נחזור אלייך בקרוב בנוגע לקורס ב${d.city}, אין צורך להשאיר פרטים.<br>אם תרצי לעבור לקבוצה כאן, יש לבטל קודם את ההרשמה ב${d.city}.`
        : `אי אפשר להירשם לשתי הקבוצות.<br>אם תרצי לעבור לקבוצה כאן, יש לבטל קודם את ההרשמה ב${d.city} - דרך הכפתור "לניהול ההרשמה שלי" במייל האישור, או בעמוד הקורס ב${d.city}.`,
      false, link);
  }
  function renderOther(forms, d) {
    const o = otherInfo(d.course);
    const card = document.createElement('div');
    card.className = 'card me';
    forms.classList.add('is-me');
    forms.appendChild(card);
    showOther(card, { city: o.city, page: o.page }, 'register');
    $('.result', card).insertAdjacentHTML('beforeend', '<button class="linkish me__notme" type="button">לא את? להרשמה חדשה</button>');
    $('.me__notme', card).addEventListener('click', () => { mem.del(OTHER_TKEY); location.reload(); });
  }
  function renderMe(forms, token, d, fromLink) {
    const reg = d.state === 'registered';
    const card = document.createElement('div');
    card.className = 'card me';
    const mail = `<a href="mailto:${d.contact}">${d.contact}</a>`;
    const cancelArea = (!reg || d.canCancel)
      ? `<button class="linkish me__cancel" type="button">${reg ? 'ביטול ההרשמה' : 'יציאה מרשימת ההמתנה'}</button>`
      : `<p class="me__late">לביטול ההרשמה יש לפנות אלינו במייל ${mail}</p>`;
    card.innerHTML = `<div class="result result--${reg ? 'ok' : 'info'}">
      <div class="result__icon">${icon[reg ? 'ok' : 'info']}</div>
      <h3>שלום ${escHtml(d.name)}, ${reg ? 'את רשומה לקורס ✓' : `את ברשימת ההמתנה, במקום ${d.position}`}</h3>
      <p>${reg ? 'מקומך בקבוצה שמור. נתקשר אלייך להסדרת התשלום.' : 'אם יתפנה מקום, ניצור איתך קשר לפי סדר ההרשמה.'}</p>
      <div class="me__d"><span>טלפון: <b dir="ltr">${escHtml(d.phone)}</b></span><span>מייל: <b dir="ltr">${escHtml(d.email)}</b></span></div>
      ${reg ? afterRegisterHtml() : ''}
      <div class="me__actions">${cancelArea}</div>
      <button class="linkish me__notme" type="button">לא את? להרשמה חדשה</button>
    </div>`;
    forms.classList.add('is-me');
    forms.appendChild(card);
    $('.me__notme', card).addEventListener('click', () => { mem.del(TKEY); location.reload(); });
    $('.me__cancel', card)?.addEventListener('click', () => askCancel(card, token, reg, d));
    if (fromLink) setTimeout(() => $('#signup')?.scrollIntoView({ behavior: 'smooth' }), 300);
  }
  function askCancel(card, token, reg, d) {
    const area = $('.me__actions', card);
    area.innerHTML = `<div class="me__confirm">
      <p><b>${reg ? 'את בטוחה שתרצי לבטל את ההרשמה?' : 'את בטוחה שתרצי לצאת מרשימת ההמתנה?'}</b></p>
      <label for="cancelReason">רוצה לספר לנו למה? <span class="opt">(לא חובה)</span></label>
      <textarea id="cancelReason" maxlength="400" rows="2"></textarea>
      <div class="form-error" role="alert"></div>
      <div class="me__btns">
        <button class="btn btn--teal btn--sm" type="button" data-yes><span class="spinner"></span><span>${reg ? 'כן, לבטל' : 'כן, לצאת מהרשימה'}</span></button>
        <button class="btn btn--line btn--sm" type="button" data-no>${reg ? 'לא, השאירי אותי רשומה' : 'לא, השאירי אותי ברשימה'}</button>
      </div></div>`;
    $('#cancelReason', area).focus();
    $('[data-no]', area).addEventListener('click', () => { card.remove(); renderMe($('.forms'), token, d); });
    $('[data-yes]', area).addEventListener('click', async e => {
      const btn = e.currentTarget; btn.disabled = true; btn.classList.add('loading');
      const err = $('.form-error', area);
      try {
        const r = await fetch('/api/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: token, reason: $('#cancelReason', area).value }) });
        const res = await r.json().catch(() => ({}));
        if (res.ok) {
          mem.del(TKEY);
          const mail = `<a href="mailto:${res.contact}">${res.contact}</a>`;
          showResult(card, 'info', reg ? 'ההרשמה בוטלה' : 'יצאת מרשימת ההמתנה',
            reg ? `שלחנו לך מייל אישור על הביטול.<br>אם כבר הסדרת תשלום, נא לפנות אלינו במייל ${mail}.` : 'שלחנו לך מייל אישור.',
            false, '<button class="linkish" type="button" data-again>התחרטת? להרשמה מחדש</button>');
          $('[data-again]', card).addEventListener('click', () => location.reload());
        } else if (res.code === 'TOO_LATE') {
          err.innerHTML = `כבר לא ניתן לבטל דרך האתר. לביטול יש לפנות אלינו במייל <a href="mailto:${res.contact}">${res.contact}</a>.`; err.classList.add('show');
        } else if (res.code === 'NOT_FOUND') {
          mem.del(TKEY); location.reload();
        } else {
          err.textContent = 'משהו השתבש. נסי שוב בעוד רגע.'; err.classList.add('show');
        }
      } catch {
        err.textContent = 'אין חיבור לאינטרנט כרגע. נסי שוב בעוד רגע.'; err.classList.add('show');
      } finally { btn.disabled = false; btn.classList.remove('loading'); }
    });
  }

  // ----- תפריט נגישות (נשמר בדפדפן של המבקרת) -----
  const root = document.documentElement;
  const a11yBtn = $('#a11yBtn'), a11yPanel = $('#a11yPanel');
  let a11y = { z: 1, contrast: false, links: false, still: false, font: false };
  try { a11y = { ...a11y, ...JSON.parse(localStorage.getItem('a11y') || '{}') }; } catch {}
  function applyA11y() {
    a11y.z = Math.min(1.4, Math.max(1, Math.round(a11y.z * 100) / 100));
    if (a11y.z > 1) { root.dataset.zoom = ''; root.style.setProperty('--z', a11y.z); } else { delete root.dataset.zoom; root.style.removeProperty('--z'); }
    ['contrast', 'links', 'still', 'font'].forEach(k => {
      root.classList.toggle('a11y-' + k, !!a11y[k]);
      const b = a11yPanel.querySelector(`[data-a="${k}"]`); if (b) b.setAttribute('aria-pressed', String(!!a11y[k]));
    });

    // עצירת אנימציות: התמונה המונפשת מוחלפת בתמונת סטילס
    const hv = $('.hero__vid');
    if (hv?.dataset.anim) {
      const still = a11y.still || matchMedia('(prefers-reduced-motion: reduce)').matches;
      const want = still ? hv.dataset.still : hv.dataset.anim;
      if (!hv.src.endsWith(want)) hv.src = want;
    }
    try { localStorage.setItem('a11y', JSON.stringify(a11y)); } catch {}
  }
  a11yBtn.addEventListener('click', () => {
    const open = a11yPanel.hidden;
    a11yPanel.hidden = !open; a11yBtn.setAttribute('aria-expanded', String(open));
    if (open) a11yPanel.querySelector('button').focus();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !a11yPanel.hidden) { a11yPanel.hidden = true; a11yBtn.setAttribute('aria-expanded', 'false'); a11yBtn.focus(); } });
  document.addEventListener('click', e => { if (!a11yPanel.hidden && !a11yPanel.contains(e.target) && !a11yBtn.contains(e.target)) { a11yPanel.hidden = true; a11yBtn.setAttribute('aria-expanded', 'false'); } });
  a11yPanel.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'zoom-in') a11y.z += .1;
    else if (a === 'zoom-out') a11y.z -= .1;
    else if (a === 'reset') a11y = { z: 1, contrast: false, links: false, still: false, font: false };
    else a11y[a] = !a11y[a];
    applyA11y();
  });
  applyA11y();

  // ----- אנימציות גלילה, סרגל עליון וכפתור צף -----
  const reveal = new IntersectionObserver(entries => entries.forEach(en => {
    if (en.isIntersecting) { en.target.classList.add('in'); reveal.unobserve(en.target); }
  }), { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
  $$('.rv').forEach(el => reveal.observe(el));

  const sticky = $('#stickyCta');
  const hasHero = !!$('.hero');
  const vis = { hero: hasHero, signup: false, form: false };
  if (!hasHero) topbar.classList.add('show');
  const watch = new IntersectionObserver(entries => {
    entries.forEach(en => { vis[en.target.dataset.w] = en.isIntersecting; });
    if (hasHero) { topbar.classList.toggle('show', !vis.hero); if (vis.hero) topbar.classList.remove('open'); }
    sticky?.classList.toggle('show', !vis.hero && !vis.signup && !vis.form && state !== 'closed');
  }, { threshold: 0.04 });
  [['.hero', 'hero'], ['#signup', 'signup'], ['#consultFormSection', 'form']].forEach(([s, k]) => { const el = $(s); if (el) { el.dataset.w = k; watch.observe(el); } });

  // השלבים "נדלקים" אחד אחרי השני, והברווזון צועד עד המפגש ה-15
  const walker = $('#walker');
  const runJourney = () => {
    const steps = $$('.step'), path = $('.path'), arrive = $('#arrive');
    steps.forEach((s, i) => setTimeout(() => {
      s.classList.add('on');
      if (!walker || !path) return;
      // הברווזה קופצת מעיגול לעיגול
      const pr = path.getBoundingClientRect(), sr = s.querySelector('i').getBoundingClientRect();
      walker.style.right = (pr.right - sr.right + (sr.width - walker.offsetWidth) / 2) + 'px';
      // ולפי הגובה של כל עיגול - הרגליים נוחתות בדיוק על העיגול
      walker.style.top = (sr.top - pr.top - walker.offsetWidth * 0.95) + 'px';
      walker.classList.remove('hop'); void walker.offsetWidth; walker.classList.add('hop');
      if (i === steps.length - 1) setTimeout(() => {
        // הגיעה למפגש ה-15: מתיישבת, והברווזונים מתאספים סביבה
        walker.classList.add('done');
        if (arrive) {
          const p2 = path.getBoundingClientRect(), s2 = s.querySelector('i').getBoundingClientRect();
          arrive.style.setProperty('--cx', (s2.left - p2.left + s2.width / 2) + 'px');
          arrive.style.top = (s2.top - p2.top - walker.offsetWidth * 0.95 + 4) + 'px';
          arrive.classList.add('show');
        }
        // אחרי כמה שניות - המסלול מתחיל מחדש
        setTimeout(() => {
          walker.classList.add('fade'); arrive?.classList.add('fade');
          setTimeout(() => {
            walker.classList.add('reset');
            walker.classList.remove('done', 'hop', 'fade');
            walker.style.right = '0px'; walker.style.top = '';
            arrive?.classList.remove('show', 'fade');
            steps.forEach(x => x.classList.remove('on'));
            void walker.offsetWidth;
            walker.classList.remove('reset');
            setTimeout(runJourney, 700);
          }, 600);
        }, 6000);
      }, 450);
    }, 520 * i));
  };
  const stepsObs = new IntersectionObserver(entries => {
    if (!entries[0].isIntersecting) return;
    runJourney();
    stepsObs.disconnect();
  }, { threshold: 0.4 });

  // תכירי / תגלי / תרגישי נדלקים לבד אחד אחרי השני, ואחרי הפסקה קצרה - שוב מההתחלה
  {
    const items = $$('.trio__item');
    if (items.length) {
      let i = 0;
      const tick = () => {
        items.forEach(x => x.classList.remove('is-lit'));
        if (i < items.length) { items[i].classList.add('is-lit'); i++; setTimeout(tick, 1500); }
        else { i = 0; setTimeout(tick, 1800); }
      };
      const io = new IntersectionObserver(es => { if (es[0].isIntersecting) { io.disconnect(); setTimeout(tick, 600); } }, { threshold: 0.3 });
      io.observe(items[0].parentElement);
    }
  }

  // ברווזון ששוחה בסרגל העליון לפי התקדמות הגלילה
  const pondDuck = $('#pondDuck');
  let ticking = false;
  const swim = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    const prog = max > 0 ? Math.min(1, scrollY / max) : 0;
    const track = topbar.clientWidth - pondDuck.clientWidth;
    pondDuck.style.transform = `translateX(${-prog * track}px)`;
    ticking = false;
  };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(swim); } }, { passive: true });
  addEventListener('resize', swim);
  swim();
  if ($('#steps')) stepsObs.observe($('#steps'));
}

// ----- חברה מביאה חברה: חלון קופץ בכניסה לעמודי הקורס, ובעמוד הייעוץ בלחיצה -----
{
  const form = document.getElementById('registerForm');
  const trig = document.querySelectorAll('[data-refer-open]');
  if (form || trig.length) {
    const SEEN = 'referSeen_' + (document.body.dataset.course === 'rech' ? 'rech' : 'ka');
    const ses = { get: k => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} } };
    const GIFT = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="8.5" width="18" height="4" rx="1"/><path d="M5 12.5v7.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7.5M12 8.5V21M12 8.5c-1.5-3.5-6-4.5-6-1.5 0 1.6 2.6 1.5 6 1.5zM12 8.5c1.5-3.5 6-4.5 6-1.5 0 1.6-2.6 1.5-6 1.5z"/></svg>';
    const box = document.createElement('div');
    box.className = 'refer'; box.hidden = true;
    box.innerHTML = `
      <div class="refer__veil" data-x></div>
      <div class="refer__card" role="dialog" aria-modal="true" aria-labelledby="referTitle" tabindex="-1">
        <button class="refer__close" type="button" data-x aria-label="סגירה">×</button>
        <div class="refer__art" aria-hidden="true">
          <span class="refer__ground"></span>
          <span class="refer__glow"></span>
          <span class="refer__gift"><svg viewBox="0 0 60 64"><defs>
<linearGradient id="gBox" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3c566"/><stop offset=".6" stop-color="#e2a33a"/><stop offset="1" stop-color="#c58222"/></linearGradient>
<linearGradient id="gLid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f8d37e"/><stop offset="1" stop-color="#e5aa45"/></linearGradient>
<linearGradient id="gRib" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1f4a52"/><stop offset=".45" stop-color="#3d7c85"/><stop offset=".55" stop-color="#4b8a93"/><stop offset="1" stop-color="#1f4a52"/></linearGradient>
<linearGradient id="gBow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4b8a93"/><stop offset="1" stop-color="#21505a"/></linearGradient></defs>
<ellipse cx="30" cy="61" rx="24" ry="2.6" fill="#7a5418" opacity=".18"/>
<rect x="9" y="31" width="42" height="29" rx="3" fill="url(#gBox)"/>
<rect x="9" y="31" width="42" height="5" fill="#a86c16" opacity=".25"/>
<rect x="26.5" y="31" width="7" height="29" fill="url(#gRib)"/>
<path d="M12 34v23" stroke="#fff" stroke-opacity=".35" stroke-width="1.5" stroke-linecap="round"/>
<g class="refer__lid">
<rect x="6" y="23" width="48" height="10" rx="2.5" fill="url(#gLid)"/>
<rect x="6" y="31" width="48" height="2" fill="#b57a1d" opacity=".35"/>
<rect x="26.5" y="23" width="7" height="10" fill="url(#gRib)"/>
<path d="M30 23c-4-9-15-13-16-6-.6 4 6 6 16 6z" fill="url(#gBow)"/>
<path d="M30 23c4-9 15-13 16-6 .6 4-6 6-16 6z" fill="url(#gBow)"/>
<path d="M28 21c-3-4-8-6-10-4M32 21c3-4 8-6 10-4" fill="none" stroke="#9fd0d6" stroke-opacity=".55" stroke-width="1.1" stroke-linecap="round"/>
<path d="M29 24l-6 7 3 .5 3-4zM31 24l6 7-3 .5-3-4z" fill="#2a5d66"/>
<rect x="27" y="20" width="6" height="5.5" rx="2" fill="#2f6b73"/>
<path d="M9 25h22" stroke="#fff" stroke-opacity=".45" stroke-width="1.3" stroke-linecap="round"/>
</g></svg></span>
          <span class="refer__burst"><i></i><i></i><i></i><i></i><i></i><i></i></span>
          <i class="refer__spark s1"></i><i class="refer__spark s2"></i><i class="refer__spark s3"></i>
          <span class="refer__kids"><span class="kid kid--1"><span class="kid__b"><svg class="kleg kleg--far" style="left:calc(73.1% - 5px)" viewBox="0 0 14 12"><path d="M7.2 0L9 0L8.4 6.6Q8.3 7.3 7.6 7.3Q7 7.3 7 6.6Z" fill="#cf7a2c"/><path d="M8.3 6.4C5.6 6.5 3.2 7.3 1.6 8.8Q1.3 9.2 1.8 9.3L3.4 9L3.1 10.2Q3.1 10.7 3.6 10.6L5 9.7L5.5 10.9Q5.8 11.3 6.2 10.9L7.2 9.4C8.4 9.1 9.4 8.4 9.6 7.5Q9.6 6.5 8.3 6.4Z" fill="#c26c22"/></svg><svg class="kleg kleg--near" style="left:calc(39.5% - 5px)" viewBox="0 0 14 12"><path d="M7.2 0L9 0L8.4 6.6Q8.3 7.3 7.6 7.3Q7 7.3 7 6.6Z" fill="#f09a45"/><path d="M8.3 6.4C5.6 6.5 3.2 7.3 1.6 8.8Q1.3 9.2 1.8 9.3L3.4 9L3.1 10.2Q3.1 10.7 3.6 10.6L5 9.7L5.5 10.9Q5.8 11.3 6.2 10.9L7.2 9.4C8.4 9.1 9.4 8.4 9.6 7.5Q9.6 6.5 8.3 6.4Z" fill="#e8852e"/></svg><img src="assets/duckling-1.png" alt="" style="height:28px"></span></span><span class="kid kid--2"><span class="kid__b"><svg class="kleg kleg--far" style="left:calc(70.8% - 5px)" viewBox="0 0 14 12"><path d="M7.2 0L9 0L8.4 6.6Q8.3 7.3 7.6 7.3Q7 7.3 7 6.6Z" fill="#cf7a2c"/><path d="M8.3 6.4C5.6 6.5 3.2 7.3 1.6 8.8Q1.3 9.2 1.8 9.3L3.4 9L3.1 10.2Q3.1 10.7 3.6 10.6L5 9.7L5.5 10.9Q5.8 11.3 6.2 10.9L7.2 9.4C8.4 9.1 9.4 8.4 9.6 7.5Q9.6 6.5 8.3 6.4Z" fill="#c26c22"/></svg><svg class="kleg kleg--near" style="left:calc(52.7% - 5px)" viewBox="0 0 14 12"><path d="M7.2 0L9 0L8.4 6.6Q8.3 7.3 7.6 7.3Q7 7.3 7 6.6Z" fill="#f09a45"/><path d="M8.3 6.4C5.6 6.5 3.2 7.3 1.6 8.8Q1.3 9.2 1.8 9.3L3.4 9L3.1 10.2Q3.1 10.7 3.6 10.6L5 9.7L5.5 10.9Q5.8 11.3 6.2 10.9L7.2 9.4C8.4 9.1 9.4 8.4 9.6 7.5Q9.6 6.5 8.3 6.4Z" fill="#e8852e"/></svg><img src="assets/duckling-2.png" alt="" style="height:37px"></span></span><span class="kid kid--3"><span class="kid__b"><svg class="kleg kleg--far" style="left:calc(72.8% - 5px)" viewBox="0 0 14 12"><path d="M7.2 0L9 0L8.4 6.6Q8.3 7.3 7.6 7.3Q7 7.3 7 6.6Z" fill="#cf7a2c"/><path d="M8.3 6.4C5.6 6.5 3.2 7.3 1.6 8.8Q1.3 9.2 1.8 9.3L3.4 9L3.1 10.2Q3.1 10.7 3.6 10.6L5 9.7L5.5 10.9Q5.8 11.3 6.2 10.9L7.2 9.4C8.4 9.1 9.4 8.4 9.6 7.5Q9.6 6.5 8.3 6.4Z" fill="#c26c22"/></svg><svg class="kleg kleg--near" style="left:calc(41.8% - 5px)" viewBox="0 0 14 12"><path d="M7.2 0L9 0L8.4 6.6Q8.3 7.3 7.6 7.3Q7 7.3 7 6.6Z" fill="#f09a45"/><path d="M8.3 6.4C5.6 6.5 3.2 7.3 1.6 8.8Q1.3 9.2 1.8 9.3L3.4 9L3.1 10.2Q3.1 10.7 3.6 10.6L5 9.7L5.5 10.9Q5.8 11.3 6.2 10.9L7.2 9.4C8.4 9.1 9.4 8.4 9.6 7.5Q9.6 6.5 8.3 6.4Z" fill="#e8852e"/></svg><img src="assets/duckling-3.png" alt="" style="height:37px"></span></span><span class="kid kid--4"><span class="kid__b"><svg class="kleg kleg--far" style="left:calc(73.3% - 5px)" viewBox="0 0 14 12"><path d="M7.2 0L9 0L8.4 6.6Q8.3 7.3 7.6 7.3Q7 7.3 7 6.6Z" fill="#cf7a2c"/><path d="M8.3 6.4C5.6 6.5 3.2 7.3 1.6 8.8Q1.3 9.2 1.8 9.3L3.4 9L3.1 10.2Q3.1 10.7 3.6 10.6L5 9.7L5.5 10.9Q5.8 11.3 6.2 10.9L7.2 9.4C8.4 9.1 9.4 8.4 9.6 7.5Q9.6 6.5 8.3 6.4Z" fill="#c26c22"/></svg><svg class="kleg kleg--near" style="left:calc(41.3% - 5px)" viewBox="0 0 14 12"><path d="M7.2 0L9 0L8.4 6.6Q8.3 7.3 7.6 7.3Q7 7.3 7 6.6Z" fill="#f09a45"/><path d="M8.3 6.4C5.6 6.5 3.2 7.3 1.6 8.8Q1.3 9.2 1.8 9.3L3.4 9L3.1 10.2Q3.1 10.7 3.6 10.6L5 9.7L5.5 10.9Q5.8 11.3 6.2 10.9L7.2 9.4C8.4 9.1 9.4 8.4 9.6 7.5Q9.6 6.5 8.3 6.4Z" fill="#e8852e"/></svg><img src="assets/duckling-4.png" alt="" style="height:30px"></span></span></span>
          <span class="refer__steps-trail"><i style="--i:0"><svg viewBox="0 0 10 10"><path d="M5 9.5c-1.2 0-1.6-1-1.2-2L5 4l1.2 3.5c.4 1 0 2-1.2 2zM5 4 2.2 1.2M5 4l2.8-2.8M5 4V.5"/></svg></i><i style="--i:1"><svg viewBox="0 0 10 10"><path d="M5 9.5c-1.2 0-1.6-1-1.2-2L5 4l1.2 3.5c.4 1 0 2-1.2 2zM5 4 2.2 1.2M5 4l2.8-2.8M5 4V.5"/></svg></i><i style="--i:2"><svg viewBox="0 0 10 10"><path d="M5 9.5c-1.2 0-1.6-1-1.2-2L5 4l1.2 3.5c.4 1 0 2-1.2 2zM5 4 2.2 1.2M5 4l2.8-2.8M5 4V.5"/></svg></i><i style="--i:3"><svg viewBox="0 0 10 10"><path d="M5 9.5c-1.2 0-1.6-1-1.2-2L5 4l1.2 3.5c.4 1 0 2-1.2 2zM5 4 2.2 1.2M5 4l2.8-2.8M5 4V.5"/></svg></i><i style="--i:4"><svg viewBox="0 0 10 10"><path d="M5 9.5c-1.2 0-1.6-1-1.2-2L5 4l1.2 3.5c.4 1 0 2-1.2 2zM5 4 2.2 1.2M5 4l2.8-2.8M5 4V.5"/></svg></i><i style="--i:5"><svg viewBox="0 0 10 10"><path d="M5 9.5c-1.2 0-1.6-1-1.2-2L5 4l1.2 3.5c.4 1 0 2-1.2 2zM5 4 2.2 1.2M5 4l2.8-2.8M5 4V.5"/></svg></i></span>
        </div>
        <span class="note refer__hand" aria-hidden="true">כולן בדרך...<svg viewBox="0 0 50 34"><path d="M45 10 C 34 2, 16 4, 6 20"/><path d="M14 20l-8 1-1-8"/></svg></span>
        <div class="refer__body">
          <span class="eyebrow">מבצע לנרשמות לקורס</span>
          <h2 id="referTitle" class="refer__title">חברה מביאה <span class="refer__ul">חברה<svg viewBox="0 0 60 12" preserveAspectRatio="none" aria-hidden="true"><path d="M2 8 C 15 2, 35 12, 58 4"/></svg></span></h2>
          <p class="refer__lead">יש לך חברה שגם לה זה יעשה טוב? ספרי לה על הקורס. אם גם היא נרשמת, מחכה לך הטבה מיוחדת.</p>
        </div>
        <div class="refer__foot">
          <p class="refer__how"><b>איך?</b> בטופס ההרשמה יש שדה קטן, כותבים בו את שם החברה</p>
          <div class="refer__btns">
            <a class="btn btn--gold" href="#signup" data-go>להרשמה <span class="arr">←</span></a>
            <button class="refer__later" type="button" data-x>לא עכשיו</button>
          </div>
        </div>
      </div>`;
    const chip = document.createElement('button');
    chip.type = 'button'; chip.className = 'refer-chip'; chip.hidden = true;
    chip.setAttribute('aria-label', 'חברה מביאה חברה - הטבה לנרשמות');
    chip.innerHTML = `<span class="refer-chip__gift"><svg viewBox="0 0 60 64"><defs>
<linearGradient id="cBox" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3c566"/><stop offset=".6" stop-color="#e2a33a"/><stop offset="1" stop-color="#c58222"/></linearGradient>
<linearGradient id="cLid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f8d37e"/><stop offset="1" stop-color="#e5aa45"/></linearGradient>
<linearGradient id="cRib" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1f4a52"/><stop offset=".45" stop-color="#3d7c85"/><stop offset=".55" stop-color="#4b8a93"/><stop offset="1" stop-color="#1f4a52"/></linearGradient>
<linearGradient id="cBow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4b8a93"/><stop offset="1" stop-color="#21505a"/></linearGradient></defs>
<ellipse cx="30" cy="61" rx="24" ry="2.6" fill="#7a5418" opacity=".18"/>
<rect x="9" y="31" width="42" height="29" rx="3" fill="url(#cBox)"/>
<rect x="9" y="31" width="42" height="5" fill="#a86c16" opacity=".25"/>
<rect x="26.5" y="31" width="7" height="29" fill="url(#cRib)"/>
<path d="M12 34v23" stroke="#fff" stroke-opacity=".35" stroke-width="1.5" stroke-linecap="round"/>
<g class="rc-lid">
<rect x="6" y="23" width="48" height="10" rx="2.5" fill="url(#cLid)"/>
<rect x="6" y="31" width="48" height="2" fill="#b57a1d" opacity=".35"/>
<rect x="26.5" y="23" width="7" height="10" fill="url(#cRib)"/>
<path d="M30 23c-4-9-15-13-16-6-.6 4 6 6 16 6z" fill="url(#cBow)"/>
<path d="M30 23c4-9 15-13 16-6 .6 4-6 6-16 6z" fill="url(#cBow)"/>
<path d="M28 21c-3-4-8-6-10-4M32 21c3-4 8-6 10-4" fill="none" stroke="#9fd0d6" stroke-opacity=".55" stroke-width="1.1" stroke-linecap="round"/>
<path d="M29 24l-6 7 3 .5 3-4zM31 24l6 7-3 .5-3-4z" fill="#2a5d66"/>
<rect x="27" y="20" width="6" height="5.5" rx="2" fill="#2f6b73"/>
<path d="M9 25h22" stroke="#fff" stroke-opacity=".45" stroke-width="1.3" stroke-linecap="round"/>
</g></svg></span><span class="refer-chip__tip">חברה מביאה חברה</span>`;
    document.body.append(box, chip);
    let last = null;
    const open = () => {
      if (document.documentElement.dataset.reg === 'closed') return;
      last = document.activeElement; box.hidden = false; chip.hidden = true;
      requestAnimationFrame(() => box.classList.add('is-on'));
      box.querySelector(".refer__card").focus({ preventScroll: true });
      ses.set(SEEN, '1');
    };
    const close = (toForm) => {
      box.classList.remove('is-on');
      setTimeout(() => { box.hidden = true; if (form && document.documentElement.dataset.reg !== 'closed') chip.hidden = false; }, 260);
      if (toForm && form) setTimeout(() => document.getElementById('r-ref')?.closest('.field')?.classList.add('is-glow'), 900);
      else last?.focus?.({ preventScroll: true });
    };
    box.addEventListener('click', e => {
      if (e.target.closest('[data-go]')) return close(true);
      if (e.target.closest('[data-x]')) close(false);
    });
    addEventListener('keydown', e => { if (e.key === 'Escape' && !box.hidden) close(false); });
    chip.addEventListener('click', open);
    trig.forEach(t => t.addEventListener('click', e => { e.preventDefault(); open(); }));
    if (form) setTimeout(open, 1000);
    else {
      // בעמוד הייעוץ: הכפתור מוביל לבחירת הקבוצה
      const go = box.querySelector('[data-go]');
      go.setAttribute('href', '#groups'); go.innerHTML = 'לבחירת קבוצה <span class="arr">←</span>';
      box.querySelector('.refer__how').innerHTML = '<b>איך?</b> בוחרות קבוצה, ובטופס ההרשמה כותבות את שם החברה';
    }
  }
}
