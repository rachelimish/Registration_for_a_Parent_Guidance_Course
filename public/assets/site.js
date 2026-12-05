// קוד משותף לכל עמודי האתר
{
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const loadedAt = Date.now();
  let state = 'open';

  // ----- כמה ימים נותרו לפתיחה (לפי שעון ישראל) -----
  {
    const today = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Jerusalem' }));
    today.setHours(0, 0, 0, 0);
    const days = Math.round((new Date(2026, 11, 15) - today) / 864e5);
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

  // ----- מצב ההרשמה -----
  function setRegisterLabels(text) {
    ['#heroRegister', '#finalRegister'].forEach(s => { const el = $(s); if (el) el.firstChild.textContent = text + ' '; });
    if ($('#stickyBtn')) $('#stickyBtn').textContent = text;
  }
  function applyState(s) {
    state = s;
    const pill = $('#statusPill');
    pill.classList.remove('show');
    if (s === 'closed') { document.body.classList.add('is-closed'); setRegisterLabels('ההרשמה נסגרה'); return; }
    if (s === 'last') { $('#statusText').textContent = 'נותרו מקומות אחרונים!'; pill.classList.add('show'); }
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
  if ($('#registerForm')) fetch('/api/status', { cache: 'no-store' }).then(r => r.json()).then(d => applyState(d.state || 'open')).catch(() => {});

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
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const data = await res.json().catch(() => ({}));
      if (data.code === 'INVALID') { showErrors(form, data.errors || {}); return; }
      if (data.code === 'RATE') { formError(form, 'נשלחו יותר מדי בקשות. נסי שוב מאוחר יותר.'); return; }
      if (data.code === 'CLOSED') { applyState('closed'); return; }
      if (!res.ok || data.code === 'SERVER') { formError(form, 'משהו השתבש. נסי שוב בעוד רגע.'); return; }
      onDone(data.code);
    } catch {
      formError(form, 'אין חיבור לאינטרנט כרגע. נסי שוב בעוד רגע.');
    } finally {
      btn.disabled = false; btn.classList.remove('loading');
    }
  }
  const none = () => ({});

  // ----- אחרי הרשמה: הוספה ליומן, שיתוף וחגיגה -----
  const EVENT = {
    title: 'קורס הנחיית הורים - מפגש ראשון',
    details: 'קורס הנחיית הורים עם חנה שרה מישקובסקי. 15 מפגשים בימי שלישי בשעה 21:00.',
    location: 'מרכז צעירים, מורדי הגטאות 24, קרית אתא',
    start: '20261215T190000Z', end: '20261215T203000Z', // 21:00-22:30 שעון ישראל
  };
  const gcal = 'https://calendar.google.com/calendar/render?action=TEMPLATE'
    + '&text=' + encodeURIComponent(EVENT.title) + '&dates=' + EVENT.start + '/' + EVENT.end
    + '&details=' + encodeURIComponent(EVENT.details) + '&location=' + encodeURIComponent(EVENT.location);
  function downloadIcs() {
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//hanasara//course//HE', 'BEGIN:VEVENT',
      'UID:course-2026-12-15@hanasara', 'DTSTAMP:' + EVENT.start, 'DTSTART:' + EVENT.start, 'DTEND:' + EVENT.end,
      'SUMMARY:' + EVENT.title, 'DESCRIPTION:' + EVENT.details, 'LOCATION:' + EVENT.location.replace(/,/g, '\\,'),
      'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:' + EVENT.title, 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'kurs-hanhayat-horim.ics' });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  const shareText = 'נרשמתי לקורס הנחיית הורים עם חנה שרה מישקובסקי בקרית אתא. קבוצה חדשה נפתחת ב-15/12 והמקומות מוגבלים - אולי תצטרפי גם את? ';
  const WA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.8-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2c0 1.3.9 2.5 1 2.7.1.2 1.8 2.8 4.4 3.9 1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg>';
  function afterRegisterHtml() {
    const wa = 'https://wa.me/?text=' + encodeURIComponent(shareText + location.origin);
    return `<div class="after">
      <span class="after__label">שלא תשכחי:</span>
      <a class="btn btn--teal btn--sm" href="${gcal}" target="_blank" rel="noopener">הוסיפי ליומן גוגל</a>
      <button class="btn btn--line btn--sm" type="button" id="icsBtn">יומן אחר (אייפון / אאוטלוק)</button>
      <span class="after__label">מכירה עוד אמא שזה בשבילה?</span>
      <a class="btn btn--wa btn--sm" href="${wa}" target="_blank" rel="noopener">${WA} שתפי חברה בוואטסאפ</a>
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
    submit(e.target, '/api/register', none, code => {
      if (code === 'OK') {
        showResult(card, 'ok', 'נרשמת בהצלחה!', 'מקומך בקורס שמור. שלחנו לך מייל אישור, ונתקשר אלייך בקרוב להסדרת התשלום.<br><small style="display:block;margin-top:8px">לא קיבלת מייל? בדקי בתיקיית הספאם וסמני "לא ספאם".</small>', false, afterRegisterHtml());
        $('#icsBtn', card)?.addEventListener('click', downloadIcs);
        celebrate();
      }
      else if (code === 'WAITLIST') showResult(card, 'info', 'נרשמת לרשימת ההמתנה', 'כל המקומות בקבוצה תפוסים. אם יתפנה מקום ניצור איתך קשר מיד. שלחנו לך מייל אישור.<br><small style="display:block;margin-top:8px">לא קיבלת מייל? בדקי בתיקיית הספאם וסמני "לא ספאם".</small>');
      else if (code === 'DUPLICATE') showResult(card, 'info', 'כבר נרשמת לקורס', 'כתובת המייל הזו כבר רשומה לקורס, ואין צורך להירשם שוב.', true);
      else if (code === 'DUPLICATE_WAITLIST') showResult(card, 'info', 'כבר נמצאת ברשימת ההמתנה', 'כתובת המייל הזו כבר רשומה ברשימת ההמתנה. ניצור קשר אם יתפנה מקום.', true);
    });
  });

  $('#callbackForm')?.addEventListener('submit', e => {
    e.preventDefault();
    submit(e.target, '/api/callback', none, () => showResult($('#panel-callback'), 'ok', 'הפרטים התקבלו!', 'תודה! נחזור אלייך טלפונית בהקדם.'));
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
    submit(form, '/api/consult', extra, () => showResult($('#panel-consult'), 'ok', 'הבקשה התקבלה!', 'תודה! נחזור אלייך בהקדם כדי לתאם יחד את המועד הנוח לך.'));
  });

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
  const stepsObs = new IntersectionObserver(entries => {
    if (!entries[0].isIntersecting) return;
    const steps = $$('.step'), path = $('.path');
    steps.forEach((s, i) => setTimeout(() => {
      s.classList.add('on');
      if (!walker || !path) return;
      // הברווזון קופץ מעיגול לעיגול
      const pr = path.getBoundingClientRect(), sr = s.querySelector('i').getBoundingClientRect();
      walker.style.right = (pr.right - sr.right + (sr.width - walker.offsetWidth) / 2) + 'px';
      walker.classList.remove('hop'); void walker.offsetWidth; walker.classList.add('hop');
      if (i === steps.length - 1) setTimeout(() => walker.classList.add('done'), 450);
    }, 520 * i));
    stepsObs.disconnect();
  }, { threshold: 0.4 });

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
