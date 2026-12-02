// The register page in a real browser, talking to the real backend code (tests/helpers/server.js).
// Needs Chrome or Chromium. Set CHROME_BIN to point at it; without one these tests are skipped, loudly.
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { start } = require('./helpers/server');
const { findChrome, evaluateWhen } = require('./helpers/chrome');
const { loadBackend } = require('./helpers/gas-mock');
const SITE = 'https://www.hiendasia.com/';
const qrPath = text => { const m = loadBackend({ setup: false }).gs.qrMatrix(text); let d = ''; m.forEach((r, y) => r.forEach((v, x) => { if (v) d += 'M' + x + ' ' + y + 'h1v1h-1z'; })); return d; };

const en = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'i18n', 'en.json'), 'utf8'));
const th = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'i18n', 'th.json'), 'utf8'));
const LANGS = ['en', 'zh-Hans', 'zh-Hant', 'id', 'ms', 'fil', 'th', 'vi'];
const TICKET = /^HEA26-[2-9A-HJ-NP-Z]{6}$/;

const chrome = findChrome();
if (!chrome && process.env.CI) throw new Error('Chrome not found on CI: the browser tests must not be skipped there');

let R = null;
const skip = chrome ? false : 'Chrome not found (set CHROME_BIN)';

describe('register page in the browser', { skip }, () => {
  before(async () => {
    const server = await start();
    try {
      const json = await evaluateWhen(chrome, `http://127.0.0.1:${server.port}/__t/harness.html`,
        { until: 'document.title === "DONE"', value: 'document.getElementById("out").textContent' });
      R = JSON.parse(json);
    } finally {
      await server.close();
    }
  });
  const scenario = (name, fn) => it(name, () => fn(R));
  const ok = (r, n) => { assert.ok(r[n], 'scenario missing: ' + n); assert.equal(r[n].crashed, undefined, r[n].crashed); return r[n]; };

  describe('validation', () => {
    scenario('an empty form names the first missing field', r => assert.equal(ok(r, 'emptySubmit').err, en['reg.err.name']));
    scenario('an empty form marks the name field invalid', r => assert.equal(ok(r, 'emptySubmit').invalid, 'f-name'));
    scenario('an empty form moves focus to the name field', r => assert.equal(ok(r, 'emptySubmit').focus, 'f-name'));
    scenario('an empty form sends nothing to the backend', r => assert.equal(ok(r, 'emptySubmit').posts, 0));
    scenario('a bad email is reported on the email field', r => {
      assert.equal(ok(r, 'badEmail').err, en['reg.err.email']); assert.equal(r.badEmail.invalid, 'f-email'); assert.equal(r.badEmail.slot, 'e-email');
    });
    scenario('a Singapore landline is reported on the phone field', r => {
      assert.equal(ok(r, 'landline').err, en['reg.err.phone']); assert.equal(r.landline.invalid, 'f-phone'); assert.equal(r.landline.slot, 'e-phone');
    });
    scenario('a missing attendance type is reported', r => assert.equal(ok(r, 'noInterest').err, en['reg.err.interest']));
    scenario('a missing attendance type moves focus to the first choice', r => assert.equal(ok(r, 'noInterest').focus, 'i-visitor'));
    scenario('the error clears as soon as the visitor types', r => {
      assert.notEqual(ok(r, 'errorClears').before.err, ''); assert.equal(r.errorClears.after.err, ''); assert.equal(r.errorClears.after.invalid, null);
    });
  });

  describe('a successful registration', () => {
    scenario('shows the ticket in place of the form', r => {
      const v = ok(r, 'success').view; assert.equal(v.ticketShown, true); assert.equal(v.formShown, false); assert.equal(v.cardShown, true);
    });
    scenario('shows the name on the ticket', r => assert.equal(ok(r, 'success').view.name, 'Tan Wei Ming'));
    scenario('shows the ticket number the backend issued', r => {
      assert.match(ok(r, 'success').view.ticket, TICKET); assert.equal(r.success.view.ticket, r.success.state.rows[0].Ticket);
    });
    scenario('draws a QR code', r => assert.ok(ok(r, 'success').view.qrCells > 150));
    scenario('draws the QR code of the door check-in link for this ticket', r => {
      assert.equal(ok(r, 'success').view.qrPath, qrPath(SITE + 'in.html?t=' + r.success.view.ticket));
    });
    scenario('says a copy was emailed', r => assert.equal(ok(r, 'success').view.lead, en['reg.done.lead']));
    scenario('moves focus to the ticket heading for screen readers', r => assert.equal(ok(r, 'success').headingFocused, true));
    scenario('writes one row to the Sheet', r => assert.equal(ok(r, 'success').state.rows.length, 1));
    scenario('sends one ticket email to the visitor', r => assert.deepEqual(ok(r, 'success').state.mails.map(m => m.to), ['weiming@example.com']));
    scenario('stores the mobile number in international format', r => assert.equal(ok(r, 'success').state.rows[0].Mobile, '+6591234567'));
    scenario('stores the attendance type', r => assert.equal(ok(r, 'success').state.rows[0]['Attending as'], 'Trade'));
    scenario('stores the page language', r => assert.equal(ok(r, 'success').state.rows[0].Language, 'en'));
    scenario('stores the time zone', r => assert.ok(ok(r, 'success').state.rows[0].Timezone.length > 2));
    scenario('stores phone or desktop', r => assert.match(ok(r, 'success').state.rows[0].Device, /^(phone|desktop)$/));
    scenario('sends only the agreed fields', r => assert.deepEqual(Object.keys(ok(r, 'success').post).sort(),
      ['campaign', 'device', 'dial', 'email', 'here', 'interest', 'ipCountry', 'iso', 'lang', 'medium', 'name', 'phone', 'source', 'touches', 'tz', 'website']));
    scenario('sends no touchpoints from a visitor who has not chosen analytics', r => assert.deepEqual(ok(r, 'success').post.touches, []));
    scenario('keeps the ticket on the device', r => assert.equal(JSON.parse(ok(r, 'success').view.stored).ticket, r.success.view.ticket));
    scenario('reports a sign_up conversion with the attendance type', r => {
      const e = ok(r, 'success').view.events.filter(x => x.name === 'sign_up');
      assert.equal(e.length, 1); assert.equal(e[0].params.method, 'trade');
    });
    scenario('restores the button after sending', r => { assert.equal(ok(r, 'success').view.busy, null); assert.equal(r.success.view.button, en['reg.submit']); });
    scenario('treats a typed name as text, never as markup', r => {
      assert.equal(ok(r, 'nameIsNotMarkup').injected, false); assert.equal(r.nameIsNotMarkup.name, 'Tan <b id="x">Wei</b>');
    });
    scenario('accepts a number typed with +65', r => assert.equal(ok(r, 'typedWithCountryCode').state.rows[0].Mobile, '+6591234567'));
    scenario('a triple click registers once', r => { assert.equal(ok(r, 'doubleClick').state.posts, 1); assert.equal(r.doubleClick.state.rows.length, 1); });
  });

  describe('where the visitor came from', () => {
    scenario('records campaign tags on the link', r => {
      const row = ok(r, 'arrivalTags').state.rows[0]; assert.deepEqual([row.Source, row.Medium, row.Campaign], ['facebook', 'paid', 'dec-launch']);
    });
    scenario('records the QR sign for a registration at the door', r => assert.equal(ok(r, 'arrivalTags').state.rows[0]['On site'], 'entrance'));
    scenario('a registration at the door is not counted as an ad conversion', r => {
      const names = ok(r, 'arrivalTags').view.events.map(e => e.name);
      assert.ok(names.includes('onsite_action') && !names.includes('sign_up'));
    });
    scenario('records tags saved earlier by the show page', r => {
      const row = ok(r, 'arrivalFromShowPage').state.rows[0]; assert.deepEqual([row.Source, row.Medium, row.Campaign], ['whatsapp', 'social', 'share']);
    });
    scenario('the show page saves campaign tags for later', r => {
      assert.deepEqual(JSON.parse(ok(r, 'showPageKeepsTags').saved), { source: 'google', medium: 'cpc', campaign: 'brand' });
    });
  });

  describe('touchpoints: the visit log', () => {
    const label = t => (t.s ? t.ch + ':' + t.s : t.ch);
    const path = list => list.map(label);
    scenario('stores nothing before the visitor chooses', r => assert.deepEqual(ok(r, 'touchNoChoice'), { stored: null, flag: null }));
    scenario('stores nothing when analytics is declined', r => assert.deepEqual(ok(r, 'touchRejected'), { stored: null, flag: null }));
    scenario('logs one touch when analytics is allowed', r => assert.deepEqual(path(ok(r, 'touchLogged').touches), ['ads:meta']));
    scenario('keeps the campaign and the time of the touch', r => {
      const t = ok(r, 'touchLogged').touches[0];
      assert.equal(t.c, 'dec-launch'); assert.ok(Math.abs(Date.now() - Date.parse(t.t)) < 5 * 60 * 1000, t.t);
      assert.deepEqual(Object.keys(t).sort(), ['c', 'ch', 's', 't']);
    });
    scenario('reloads and other pages in the same visit add no touch', r => assert.deepEqual(path(ok(r, 'touchOncePerVisit').touches), ['ads:meta']));
    scenario('a new campaign link in the same visit adds one touch, once', r => {
      assert.deepEqual(path(ok(r, 'touchNewSource').touches), ['ads:meta', 'email:newsletter']);
    });
    scenario('a later visit adds a touch', r => assert.deepEqual(path(ok(r, 'touchNewVisit').touches), ['ads:meta', 'direct']));
    scenario('accepting analytics on the landing page logs that visit', r => {
      assert.equal(ok(r, 'touchOnAccept').before, null); assert.deepEqual(path(r.touchOnAccept.touches), ['ads:meta']);
    });
    scenario('accepting on a later page still credits the link that brought the visitor', r => {
      assert.deepEqual(path(ok(r, 'touchAcceptLater').touches), ['ads:meta']);
    });
    scenario('turning analytics off deletes the log', r => {
      assert.equal(ok(r, 'touchWithdrawn').before.length, 1); assert.equal(r.touchWithdrawn.stored, null); assert.equal(r.touchWithdrawn.flag, null);
    });
    scenario('a log left from before analytics was turned off is deleted', r => assert.equal(ok(r, 'touchLeftBehind').stored, null));
    scenario('drops touches older than 90 days and anything malformed', r => {
      assert.deepEqual(path(ok(r, 'touchPruned').touches), ['email:newsletter', 'direct']);
    });
    scenario('keeps at most 20 touches, the first one among them', r => {
      const list = ok(r, 'touchCapped').touches;
      assert.equal(list.length, 20); assert.equal(label(list[0]), 'email:first'); assert.equal(label(list[19]), 'direct');
      assert.equal(label(list[18]), 'referral:site23');
    });
    scenario('a damaged log is replaced, and the page still works', r => {
      assert.deepEqual(path(ok(r, 'touchBrokenStore').touches), ['ads:meta']); assert.equal(r.touchBrokenStore.banner, false);
    });
    scenario('logs on other languages, the privacy notice and the register page', r => {
      const o = ok(r, 'touchOtherPages');
      for (const k of ['zh', 'privacy', 'th']) assert.deepEqual(path(o[k]), ['ads:meta'], k);
    });
  });

  describe('touchpoints: the channel of a visit', () => {
    const want = {
      '?utm_source=meta&utm_medium=paid_social | ': 'ads:meta', '?utm_source=google&utm_medium=cpc | ': 'ads:google',
      '?utm_source=bing&utm_medium=ppc | ': 'ads:bing', '?utm_source=gdn&utm_medium=display | ': 'ads:gdn',
      '?utm_source=facebook&utm_medium=paid | ': 'ads:facebook', '?utm_source=Google&utm_medium=CPC | ': 'ads:google',
      '?utm_source=newsletter&utm_medium=email | ': 'email:newsletter', '?utm_source=qr&utm_medium=signage | ': 'onsite:qr',
      '?utm_source=poster&utm_medium=qr | ': 'onsite:poster', '?utm_source=whatsapp&utm_medium=social | ': 'social:whatsapp',
      '?utm_source=calendar&utm_medium=referral | ': 'referral:calendar', '?utm_source=flyer | ': 'other:flyer',
      '?utm_source=meta&utm_medium=paid_social | https://www.google.com/': 'ads:meta',
      '?gclid=abc | ': 'ads:google', '?gbraid=abc | ': 'ads:google', '?wbraid=abc | ': 'ads:google', '?fbclid=abc | ': 'ads:meta',
      '?gclid=abc | https://www.google.com/': 'ads:google',
      ' | https://www.google.com/': 'organic_search:google', ' | https://www.google.com.sg/': 'organic_search:google',
      ' | https://www.bing.com/': 'organic_search:bing', ' | https://duckduckgo.com/': 'organic_search:duckduckgo',
      ' | https://sg.search.yahoo.com/': 'organic_search:yahoo', ' | https://www.baidu.com/link?url=x': 'organic_search:baidu',
      ' | https://l.facebook.com/': 'organic_social:facebook', ' | https://m.facebook.com/': 'organic_social:facebook',
      ' | https://l.instagram.com/': 'organic_social:instagram', ' | https://www.threads.net/': 'organic_social:threads',
      ' | https://t.co/abc': 'organic_social:twitter', ' | https://www.linkedin.com/': 'organic_social:linkedin',
      ' | https://www.youtube.com/': 'organic_social:youtube', ' | https://www.tiktok.com/': 'organic_social:tiktok',
      ' | https://www.xiaohongshu.com/': 'organic_social:xiaohongshu', ' | https://mp.weixin.qq.com/': 'organic_social:wechat',
      ' | https://www.hifipig.com/?p=1': 'referral:hifipig.com', ' | https://mail.google.com/': 'referral:mail.google.com',
      ' | https://google.com.evil.example/': 'referral:google.com.evil.example', ' | https://notfacebook.com/': 'referral:notfacebook.com',
      ' | ': 'direct', ' | https://www.hiendasia.com/': 'direct', ' | https://hiendasia.com/zh-Hans/': 'direct', ' | not a url': 'direct',
    };
    for (const k of Object.keys(want)) scenario(`${k.trim() || '(nothing)'} is ${want[k]}`, r => assert.equal(ok(r, 'touchChannels')[k], want[k]));
    scenario('covers every case the harness ran', r => assert.equal(Object.keys(ok(r, 'touchChannels')).length, Object.keys(want).length + 1));
    scenario('keeps the campaign name in lower case', r => assert.equal(ok(r, 'touchChannels').campaign, 'dec-launch'));
  });

  describe('touchpoints: saved with the registration', () => {
    scenario('sends the whole list, this visit last', r => {
      assert.deepEqual(ok(r, 'touchSignup').post.touches.map(t => (t.s ? t.ch + ':' + t.s : t.ch)), ['organic_search:google', 'direct', 'ads:meta']);
    });
    scenario('the Sheet row holds the count, the first touch and the path', r => {
      const row = ok(r, 'touchSignup').state.rows[0];
      assert.deepEqual([row.Touchpoints, row['First touch'], row.Path], [3, 'organic_search:google', 'organic_search:google > direct > ads:meta']);
    });
    scenario('the campaign columns still hold the last link clicked', r => {
      const row = ok(r, 'touchSignup').state.rows[0]; assert.deepEqual([row.Source, row.Medium, row.Campaign], ['meta', 'paid_social', 'dec-launch']);
    });
    scenario('sends no touchpoints when analytics is off', r => assert.deepEqual(ok(r, 'touchSignupNoConsent').post.touches, []));
    scenario('leaves the three columns blank when analytics is off', r => {
      const row = ok(r, 'touchSignupNoConsent').state.rows[0]; assert.deepEqual([row.Touchpoints, row['First touch'], row.Path], ['', '', '']);
    });
    scenario('sends no touchpoints while the visitor has not chosen, even if a list is in the browser', r => {
      assert.deepEqual(ok(r, 'touchSignupNoChoice').post.touches, []);
      assert.equal(r.touchSignupNoChoice.state.rows[0].Path, '');
    });
    scenario('still records the campaign tags when analytics is off', r => {
      assert.equal(ok(r, 'touchSignupNoConsent').state.rows[0].Source, 'meta');
    });
  });

  describe('where the visitor came from (continued)', () => {
    scenario('does not look up the country until the visitor starts the form', r => assert.deepEqual(ok(r, 'countryLookup').atLoad, []));
    scenario('looks up the country once, and only from country.is', r => assert.deepEqual(ok(r, 'countryLookup').afterTyping, ['api.country.is']));
    scenario('stores the IP country', r => assert.equal(ok(r, 'countryLookup').state.rows[0]['Country (IP)'], 'MY'));
    scenario('contacts no other outside service', r => {
      for (const n of Object.keys(r)) for (const h of (r[n].view && r[n].view.external) || r[n].external || []) assert.equal(h, 'api.country.is', n);
    });
  });

  describe('registering twice', () => {
    scenario('the same person sees their ticket again', r => {
      const v = ok(r, 'duplicateSamePerson').view; assert.equal(v.cardShown, true); assert.equal(v.ticket, r.duplicateSamePerson.state.rows[0].Ticket);
    });
    scenario('the same person is told it was sent again', r => assert.equal(ok(r, 'duplicateSamePerson').view.lead, en['reg.resent.lead']));
    scenario('no second row is written', r => assert.equal(ok(r, 'duplicateSamePerson').state.rows.length, 1));
    scenario('a resend is not counted as a new sign-up', r => assert.deepEqual(ok(r, 'duplicateSamePerson').view.events.filter(e => /sign_up|onsite/.test(e.name)), []));
    scenario('someone else using that email sees no ticket', r => {
      const v = ok(r, 'duplicateOtherPerson').view; assert.equal(v.ticketShown, true); assert.equal(v.cardShown, false); assert.equal(v.ticket, '');
    });
    scenario('someone else is told the email is already registered', r => {
      assert.equal(ok(r, 'duplicateOtherPerson').view.heading, en['reg.resent.h']); assert.equal(r.duplicateOtherPerson.view.lead, en['reg.resent.lead']);
    });
    scenario('nothing is kept on the device when no ticket is shown', r => assert.equal(ok(r, 'duplicateOtherPerson').view.stored, null));
  });

  describe('when things go wrong', () => {
    scenario('a backend failure shows a plain retry message', r => { assert.equal(ok(r, 'backendDown').err, en['reg.err.server']); assert.equal(r.backendDown.slot, 'err'); });
    scenario('a backend failure keeps the form and what was typed', r => { assert.equal(ok(r, 'backendDown').formShown, true); assert.equal(r.backendDown.ticketShown, false); });
    scenario('a backend failure re-enables the button', r => { assert.equal(ok(r, 'backendDown').busy, null); assert.equal(r.backendDown.button, en['reg.submit']); });
    scenario('with no backend connected the live page says registration is not open', r => assert.equal(ok(r, 'notConnectedLive').err, en['reg.err.closed']));
    scenario('with no backend connected a developer machine gets a sample ticket', r => assert.equal(ok(r, 'notConnectedLocal').ticket, 'HEA26-SAMPLE'));
    scenario('a bot that fills the hidden field writes no row', r => assert.equal(ok(r, 'honeypot').state.rows.length, 0));
    scenario('a bot that fills the hidden field gets no ticket', r => assert.equal(ok(r, 'honeypot').view.cardShown, false));
  });

  describe('coming back to the page', () => {
    scenario('a ticket kept on the device is shown straight away', r => {
      const v = ok(r, 'storedTicket').shown; assert.equal(v.ticketShown, true); assert.equal(v.ticket, 'HEA26-7K3M9Q'); assert.equal(v.name, 'Tan Wei Ming');
    });
    scenario('it is shown without contacting the backend', r => assert.equal(ok(r, 'storedTicket').shown.posts, 0));
    scenario('it does not claim an email was just sent', r => assert.equal(ok(r, 'storedTicket').shown.lead, en['reg.stored.lead']));
    scenario('"Register another visitor" brings the form back', r => { assert.equal(ok(r, 'storedTicket').after.formShown, true); assert.equal(r.storedTicket.after.ticketShown, false); });
    scenario('"Register another visitor" forgets the kept ticket', r => assert.equal(ok(r, 'storedTicket').after.stored, null));
    scenario('a tampered kept ticket is ignored', r => assert.equal(ok(r, 'corruptStoredTicket').tampered.formShown, true));
    scenario('unreadable kept data is ignored', r => assert.equal(ok(r, 'corruptStoredTicket').garbage.formShown, true));
  });

  describe('languages and countries', () => {
    scenario('the Thai page is in Thai', r => { assert.equal(ok(r, 'thaiPage').lang, 'th'); assert.equal(r.thaiPage.button, th['reg.submit']); });
    scenario('the Thai page reports errors in Thai', r => assert.equal(ok(r, 'thaiPage').err, th['reg.err.name']));
    scenario('the Thai page lists countries in Thai', r => assert.match(ok(r, 'thaiPage').firstCountry, /สิงคโปร์ \+65/));
    scenario('the Thai page shows the ticket in Thai', r => assert.equal(ok(r, 'thaiPage').doneHeading, th['reg.done.h']));
    scenario('a Thai registration is stored as Thai', r => assert.equal(ok(r, 'thaiPage').state.rows[0].Language, 'th'));
    scenario('the language menu opens the same page in that language', r => { assert.equal(ok(r, 'languageMenu').path, '/__e/vi/register.html'); assert.equal(r.languageMenu.lang, 'vi'); });
    scenario('the language menu keeps the campaign tags', r => assert.equal(ok(r, 'languageMenu').search, '?utm_source=facebook'));
    scenario('the language menu remembers the choice', r => assert.equal(ok(r, 'languageMenu').saved, 'vi'));
    scenario('a returning visitor is sent to their language, tags intact', r => {
      assert.equal(ok(r, 'savedLanguageForwards').path, '/__e/zh-Hans/register.html'); assert.equal(r.savedLanguageForwards.search, '?here=entrance');
    });
    scenario('choosing Malaysia shows +60', r => assert.equal(ok(r, 'foreignNumber').label, 'MY +60'));
    scenario('a Malaysian number is stored in international format', r => assert.equal(ok(r, 'foreignNumber').state.rows[0].Mobile, '+60123456789'));
    scenario('a Malaysian number records Malaysia as the phone country', r => assert.equal(ok(r, 'foreignNumber').state.rows[0]['Country (phone)'], 'MY'));
  });

  describe('on a phone', () => {
    for (const l of LANGS) {
      scenario(`${l}: the form fits a 320px screen without sideways scrolling`, r => assert.ok(ok(r, 'narrowPhone')[l].form <= 0, 'overflow ' + r.narrowPhone[l].form));
      scenario(`${l}: the ticket fits a 320px screen without sideways scrolling`, r => {
        assert.equal(ok(r, 'narrowPhone')[l].ticketShown, true); assert.ok(r.narrowPhone[l].ticket <= 0, 'overflow ' + r.narrowPhone[l].ticket);
      });
    }
    scenario('fields and buttons are at least 48px tall', r => {
      const t = ok(r, 'tapTargets'); for (const k of ['f-name', 'f-email', 'f-phone', 'submitBtn', 'interest']) assert.ok(t[k] >= 48, k + ' ' + t[k]);
    });
    scenario('inputs use 16px text so iPhones do not zoom', r => assert.equal(ok(r, 'tapTargets').inputFont, '16px'));
  });
  describe('the door page (in.html, opened by scanning a ticket)', () => {
    scenario('shows a visitor the ticket number and what to do', r => {
      const v = ok(r, 'doorVisitor'); assert.equal(v.state, 'visitor'); assert.match(v.ticket, TICKET); assert.match(v.msg, /entrance/);
    });
    scenario('checks nobody in for a phone without the door PIN', r => {
      assert.equal(ok(r, 'doorVisitor').posts, 0); assert.equal(r.doorVisitor.pinAsked, false);
    });
    scenario('asks staff for the door PIN', r => assert.equal(ok(r, 'doorStaffSignIn').asked.pinAsked, true));
    scenario('admits the visitor once the PIN is entered', r => {
      const a = ok(r, 'doorStaffSignIn').after; assert.equal(a.state, 'admitted'); assert.equal(a.name, 'Tan Wei Ming'); assert.match(a.detail, /Trade.*visit 1/i);
    });
    scenario('sends the ticket and PIN to the backend as a check-in', r => {
      const p = ok(r, 'doorStaffSignIn').post; assert.equal(p.action, 'checkin'); assert.equal(p.pin, '482916'); assert.match(p.ticket, TICKET);
    });
    scenario('counts the visit in the Sheet', r => assert.equal(ok(r, 'doorStaffSignIn').state.rows[0]['Check-ins'], 1));
    scenario('remembers the PIN on the staff phone', r => assert.equal(ok(r, 'doorStaffSignIn').after.stored, '482916'));
    scenario('checks in straight away on a phone that has the PIN', r => {
      assert.equal(ok(r, 'doorRemembered').first.state, 'admitted'); assert.equal(r.doorRemembered.first.pinAsked, false);
    });
    scenario('says when the same ticket was just scanned', r => {
      assert.equal(ok(r, 'doorRemembered').again.state, 'repeat'); assert.equal(r.doorRemembered.state.rows[0]['Check-ins'], 1);
    });
    scenario('asks again and forgets a wrong PIN', r => {
      const v = ok(r, 'doorWrongPin'); assert.equal(v.state, 'pin'); assert.equal(v.pinAsked, true); assert.match(v.msg, /wrong pin/i); assert.equal(v.stored, null);
    });
    scenario('says when a ticket is not registered', r => { const v = ok(r, 'doorUnknown'); assert.equal(v.state, 'error'); assert.match(v.msg, /not registered/i); });
    scenario('says when the link has no ticket in it', r => { const v = ok(r, 'doorNoTicket'); assert.equal(v.state, 'error'); assert.equal(v.posts, 0); });
    scenario('says when there is no connection', r => { const v = ok(r, 'doorOffline'); assert.equal(v.state, 'error'); assert.match(v.msg, /connection/i); });
    scenario('lets staff switch door mode off on the phone', r => {
      const v = ok(r, 'doorSignOut'); assert.equal(v.stored, null); assert.equal(v.state, 'visitor');
    });
    scenario('fits a 320px phone', r => assert.ok(ok(r, 'doorNarrow').spill <= 0));
    scenario('calls no outside service', r => assert.deepEqual(ok(r, 'doorStaffSignIn').after.external, []));
  });
});
