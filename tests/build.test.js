// The generated site: every language has its register page, the copy is complete, and the pages agree with the
// backend on consent wording, validation rules and the QR code.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { loadBackend } = require('./helpers/gas-mock');

const ROOT = path.join(__dirname, '..');
const LANGS = ['en', 'zh-Hans', 'zh-Hant', 'id', 'ms', 'fil', 'th', 'vi'];
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const dir = l => (l === 'en' ? '' : l + '/');
const i18n = Object.fromEntries(LANGS.map(l => [l, JSON.parse(read(`i18n/${l}.json`))]));
const code = read('apps-script/Code.gs');
const block = (src, tag) => { const m = src.match(new RegExp(`// <${tag}>\\n([\\s\\S]*?)// </${tag}>`)); return m ? m[1].trim() : null; };
const text = html => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');
const GENERATED = [...LANGS.flatMap(l => [dir(l) + 'index.html', dir(l) + 'register.html']), 'privacy.html', 'artifact.html', 'hiendasia-2026.ics'];
const hashAll = () => GENERATED.map(f => crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, f))).digest('hex')).join();

describe('build', () => {
  it('leaves the committed pages unchanged when run (they are up to date with their sources)', () => {
    const before = hashAll();
    execFileSync('python3', ['build.py'], { cwd: ROOT, stdio: 'pipe' });
    assert.equal(hashAll(), before, 'generated pages were stale: build.py has now refreshed them, review and commit');
  });
  it('points the form at a Google Apps Script web app, or nowhere yet', () => {
    const m = read('build.py').match(/^REGISTER_ENDPOINT = '([^']*)'/m);
    assert.ok(m, 'REGISTER_ENDPOINT not found');
    assert.match(m[1], /^$|^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/);
  });
});

describe('translations', () => {
  const regKeys = Object.keys(i18n.en).filter(k => k.startsWith('reg.'));
  it('has registration copy in English', () => { assert.ok(regKeys.length >= 35); });
  for (const l of LANGS) {
    it(`${l}: has every registration string`, () => {
      const missing = regKeys.filter(k => typeof i18n[l][k] !== 'string' || i18n[l][k].trim() === '');
      assert.deepEqual(missing, []);
    });
    it(`${l}: consent names both HiEnd Asia and NOWASIA`, () => {
      assert.ok(i18n[l]['reg.consent'].includes('HiEnd Asia') && i18n[l]['reg.consent'].includes('NOWASIA'));
    });
    it(`${l}: consent names WhatsApp`, () => { assert.ok(i18n[l]['reg.consent'].includes('WhatsApp')); });
  }
  for (const l of LANGS.filter(x => x !== 'en')) {
    it(`${l}: registration copy is translated, not left in English`, () => {
      const same = ['reg.h', 'reg.lead', 'reg.submit', 'reg.consent', 'reg.err.name', 'reg.done.h'].filter(k => i18n[l][k] === i18n.en[k]);
      assert.deepEqual(same, []);
    });
  }
  it('has no placeholder left in any string', () => {
    const bad = LANGS.flatMap(l => Object.entries(i18n[l]).filter(([, v]) => /\{\{|\}\}|TODO|TBD/.test(v)).map(([k]) => l + ':' + k));
    assert.deepEqual(bad, []);
  });
});

describe('the old walk-in promise is gone', () => {
  const OLD = ['No tickets needed', 'no tickets needed', 'Walk in any day', '无需门票', '無需門票', 'Tanpa tiket', 'tanpa tiket', 'Tiada tiket',
    'tiada tiket', 'Hindi kailangan ng tiket', 'hindi kailangan ng tiket', 'walang tiket', 'ไม่ต้องใช้บัตร', 'Không cần vé', 'không cần vé', 'needs no registration'];
  for (const f of [...GENERATED, 'build.py', 'README.md', ...LANGS.map(l => `i18n/${l}.json`)]) {
    it(f, () => { assert.deepEqual(OLD.filter(p => read(f).includes(p)), []); });
  }
});

describe('show pages', () => {
  for (const l of LANGS) {
    const html = read(dir(l) + 'index.html');
    // After the show (from 20 Dec 2026) the home page is a thank-you page: no tickets, 2027 news goes to Instagram.
    const IG = 'https://www.instagram.com/hiendasia.sg/';
    it(`${l}: header, hero and mobile bar send people to Instagram for 2027 news, not to tickets`, () => {
      assert.ok(html.includes(`class="btn btn-primary btn-sm head-cta" href="${IG}"`), 'header');
      assert.match(html, /<p class="ty-2027"[\s\S]*?<div class="btns">\s*<a class="btn btn-primary" href="https:\/\/www\.instagram\.com\/hiendasia\.sg\/"/, 'hero');
      assert.match(html, /<div class="mbar" id="mbar">\s*<a [^>]*href="https:\/\/www\.instagram\.com\/hiendasia\.sg\/"/, 'mobile bar');
      assert.ok(!/href="register\.html"/.test(html), 'a link to the ticket form is left on the home page');
    });
    it(`${l}: says thank you and see you in 2027, with no schedule, stats or ticket prompt`, () => {
      const t = text(html);
      for (const k of ['ty.title', 'ty.lede', 'ty.2027', 'ty.gal.h', 'ty.win.h', 'ty.win.intro']) assert.ok(t.includes(i18n[l][k]), k);
      assert.ok(!html.includes('id="schedule"') && !html.includes('class="band stats"'), 'schedule or stats still on the page');
      assert.ok(!t.includes(i18n[l]['free.hero']), 'still says a ticket is required');
    });
    it(`${l}: its register link resolves to a page that exists`, () => { assert.ok(fs.existsSync(path.join(ROOT, dir(l), 'register.html'))); });
  }
});

describe('register pages', () => {
  const consentEn = loadBackend().gs.CONSENT_TEXT[loadBackend().gs.CONFIG.CONSENT_VERSION];
  it('English consent on the page is word for word what the backend records', () => {
    assert.equal(i18n.en['reg.consent'], consentEn);
    assert.ok(text(read('register.html')).includes(consentEn));
  });
  for (const l of LANGS) {
    const html = read(dir(l) + 'register.html');
    const t = text(html);
    it(`${l}: is marked as that language`, () => { assert.match(html, new RegExp(`<html lang="${l}">`)); });
    it(`${l}: has no unfilled template token`, () => { assert.ok(!html.includes('{{')); });
    it(`${l}: shows the consent statement`, () => { assert.ok(t.includes(i18n[l]['reg.consent'])); });
    it(`${l}: consent sits after the submit button, inside the form`, () => {
      const form = html.slice(html.indexOf('<form'), html.indexOf('</form>'));
      assert.ok(form.indexOf('id="submitBtn"') > 0 && form.indexOf('class="consent"') > form.indexOf('id="submitBtn"'));
    });
    it(`${l}: links the consent to the registration section of the privacy notice`, () => {
      assert.ok(html.includes(`href="${l === 'en' ? '' : '../'}privacy.html#registration"`));
    });
    it(`${l}: asks for name, email and mobile, all required`, () => {
      for (const id of ['f-name', 'f-email', 'f-phone']) assert.match(html, new RegExp(`<input[^>]*id="${id}"[^>]*required`));
    });
    it(`${l}: offers exactly visitor, trade and media`, () => {
      assert.deepEqual([...html.matchAll(/name="interest"[^>]*value="(\w+)"/g)].map(m => m[1]), ['visitor', 'trade', 'media']);
    });
    it(`${l}: preselects no attendance type`, () => {
      assert.ok(!/<input[^>]*name="interest"[^>]*\schecked/.test(html.slice(html.indexOf('<form'), html.indexOf('</form>'))));
    });
    it(`${l}: asks for nothing beyond the agreed fields`, () => {
      const names = [...html.slice(html.indexOf('<form'), html.indexOf('</form>')).matchAll(/<(?:input|select|textarea)[^>]*\sname="([\w-]+)"/g)].map(m => m[1]);
      assert.deepEqual([...new Set(names)].sort(), ['email', 'interest', 'name', 'phone', 'website']);
    });
    it(`${l}: has a label for every field`, () => {
      for (const id of ['f-name', 'f-email', 'f-phone', 'i-visitor', 'i-trade', 'i-media']) assert.ok(html.includes(`for="${id}"`), id);
    });
    it(`${l}: helps the browser autofill`, () => {
      assert.match(html, /id="f-name"[^>]*autocomplete="name"/);
      assert.match(html, /id="f-email"[^>]*autocomplete="email"/);
      assert.match(html, /id="f-phone"[^>]*autocomplete="tel-national"/);
    });
    it(`${l}: uses 16px inputs so iPhones do not zoom in`, () => { assert.match(html, /\.in \{[^}]*font: 16px/); });
    it(`${l}: shows the logo and this year's poster`, () => {
      const p = l === 'en' ? '' : '../';
      assert.ok(html.includes(`src="${p}img/logo.svg"`) && html.includes(`src="${p}img/000-1242.webp"`));
    });
    it(`${l}: every local image it references exists`, () => {
      const files = [...html.matchAll(/(?:src|href)="((?:\.\.\/)?(?:img|fonts)\/[^"]+)"/g)].map(m => m[1]);
      assert.deepEqual(files.filter(f => !fs.existsSync(path.join(ROOT, dir(l), f))), []);
    });
    it(`${l}: lists all eight languages in its menu`, () => {
      assert.equal((html.match(/<option value="[\w-]+" lang=/g) || []).length, 8);
    });
    it(`${l}: carries the same validation rules as the backend`, () => {
      assert.ok(block(code, 'validate') && html.includes(block(code, 'validate')));
    });
    it(`${l}: carries the same QR code generator as the backend`, () => {
      assert.ok(block(code, 'qr') && html.includes(block(code, 'qr')));
    });
    it(`${l}: loads no analytics script before consent`, () => {
      assert.ok(!/<script[^>]+src=/.test(html));
      assert.match(html, /analytics_storage: 'denied'/);
    });
    it(`${l}: keeps the bot trap out of sight and out of the tab order`, () => {
      assert.match(html, /<div class="trap" aria-hidden="true">/);
      assert.match(html, /id="f-website"[^>]*tabindex="-1"/);
    });
    it(`${l}: has alternate links to the other languages`, () => {
      assert.equal((html.match(/<link rel="alternate" hreflang=/g) || []).length, 9);
    });
  }
});

describe('lucky draw and mystery blind box', () => {
  const BB = ['bb.eyebrow', 'bb.h', 'bb.lead', 'bb.s1', 'bb.s2', 'bb.s3', 'bb.terms', 'bb.alt'];
  const CDS = ['img/cd-2023.webp', 'img/cd-2024.webp', 'img/cd-2025.webp'];
  it('English gives the check-in counter, the daily draw time, the prizes and what to bring', () => {
    const all = BB.map(k => i18n.en[k]).join(' ');
    for (const s of ['lucky draw counter', 'Summit room', 'Level 3', '5pm', 'One entry per person', 'valid ID', 'iFi', 'NuPrime', 'Montaudio', 'Foundation Audio']) assert.ok(all.includes(s), s);
  });
  it('no language still gives a registration deadline for the draw', () => {
    const OLD = { en: ['5 December', '14 December'], fil: ['5 Disyembre', '14 Disyembre'], id: ['5 Desember', '14 Desember'], ms: ['5 Disember', '14 Disember'], th: ['5 ธันวาคม', '14 ธันวาคม'], vi: ['5/12', '14/12'], 'zh-Hans': ['12月5日', '12月14日'], 'zh-Hant': ['12月5日', '12月14日'] };
    for (const l of LANGS) for (const k of ['bb.s1', 'ld.intro', 'ld.cta', 'ld.t1']) for (const d of OLD[l]) assert.ok(!i18n[l][k].includes(d), `${l} ${k}: ${i18n[l][k]}`);
  });
  for (const l of LANGS) {
    it(`${l}: sends people to the Summit room counter and names every prize brand, in the draw section and the blind box steps`, () => {
      for (const k of ['bb.s2', 'ld.intro']) assert.ok(i18n[l][k].includes('Summit'), `${k}: ${i18n[l][k]}`);
      for (const k of ['bb.lead', 'ld.prize']) for (const b of ['iFi', 'NuPrime', 'Montaudio', 'Foundation Audio', 'Medien']) assert.ok(i18n[l][k].includes(b), `${k} ${b}`);
      assert.ok(read(dir(l) + 'register.html').includes(i18n[l]['ld.intro']), 'page is rebuilt');
    });
  }
  it('the CD images exist and are small enough for phones', () => {
    for (const f of CDS) { assert.ok(fs.existsSync(path.join(ROOT, f)), f); assert.ok(fs.statSync(path.join(ROOT, f)).size < 120000, f + ' too large'); }
  });
  for (const l of LANGS) {
    const html = read(dir(l) + 'register.html');
    const t = text(html);
    it(`${l}: has every blind box string, without exclamation marks`, () => {
      assert.deepEqual(BB.filter(k => typeof i18n[l][k] !== 'string' || !i18n[l][k].trim()), []);
      assert.deepEqual(BB.filter(k => /[!！]/.test(i18n[l][k] || '')), []);
    });
    if (l !== 'en') it(`${l}: blind box copy is translated`, () => {
      assert.deepEqual(['bb.h', 'bb.lead', 'bb.s2', 'bb.terms'].filter(k => i18n[l][k] === i18n.en[k]), []);
    });
    it(`${l}: puts the form first, with the lucky draw below it and a link to it above the form`, () => {
      const at = html.indexOf('id="luckydraw"'), form = html.indexOf('<form');
      assert.ok(form > 0 && at > form, 'section missing or before the form');
      const link = html.indexOf('href="#luckydraw"');
      assert.ok(link > 0 && link < form, 'no link to the lucky draw above the form');
      for (const k of ['ld.h', 'ld.intro', 'ld.winners', 'ld.date', 'ld.time', 'ld.venue', 'ld.terms.h', 'ld.t1', 'ld.t2', 'ld.t3', 'ld.t4'])
        assert.ok(t.includes(i18n[l][k] || i18n.en[k]), k);
    });
    it(`${l}: does not say what the prizes are`, () => {
      assert.ok(!html.includes('ld-prize'));
      assert.ok(!t.includes(i18n[l]['ld.prize']), 'the prize sentence is on the page');
    });
    it(`${l}: has a message slot under each field`, () => {
      for (const id of ['e-name', 'e-email', 'e-phone', 'e-interest']) assert.ok(html.includes(`id="${id}"`), id);
    });
    it(`${l}: lists the three daily draws at the same hour, in their venues`, () => {
      const rows = html.slice(html.indexOf('class="ld-rows"'), html.indexOf('</ul>', html.indexOf('class="ld-rows"')));
      assert.equal(rows.split('VIP Lounge').length - 1, 3, 'all three draws in the VIP Lounge');
      assert.equal(rows.split(i18n[l]['ld.hour']).length - 1, 3);
    });
  }
});

describe('brands section on the show page', () => {
  it('is headed "Brands" in English, not "More Brands"', () => { assert.equal(i18n.en['brands.h'], 'Brands'); });
  for (const l of LANGS) {
    it(`${l}: the heading is the same word as the menu link`, () => {
      assert.equal(i18n[l]['brands.h'], i18n[l]['nav.brands']);
      assert.ok(read(dir(l) + 'index.html').includes(`<h2 class="bh-en" data-i18n="brands.h">${i18n[l]['brands.h']}</h2>`));
    });
  }
  it('shows the 432 EVO logo (Analog Playground, 7 Dec) in every language, in A–Z order', () => {
    assert.ok(fs.existsSync(path.join(ROOT, 'img/331.jpg')), 'img/331.jpg');
    for (const l of LANGS) {
      const html = read(dir(l) + 'index.html');
      assert.ok(html.includes('<img src="' + (l === 'en' ? '' : '../') + 'img/331.jpg" alt="432 EVO"'), l);
      const alts = [...html.slice(html.indexOf('class="wall"')).matchAll(/alt="([^"]+)" loading="lazy" title=/g)].map(m => m[1]);
      assert.equal(alts[0], '432 EVO', l + ': digits sort first');
    }
  });
  it('shows five logos a row on desktop', () => {
    assert.match(read('index.html'), /@media \(min-width: 900px\) \{ \.wall \{ grid-template-columns: repeat\(5, 1fr\); \} \}/);
  });
});

describe('sponsors', () => {
  for (const l of LANGS) {
    it(`${l}: says under KenntaRoast that it gives coffee and tea tastings`, () => {
      assert.ok(i18n[l]['sp.kennta'], 'sp.kennta');
      if (l !== 'en') assert.notEqual(i18n[l]['sp.kennta'], i18n.en['sp.kennta'], 'translated');
      const html = read(dir(l) + 'index.html'), card = html.slice(html.indexOf('alt="KenntaRoast"'));
      assert.ok(card.slice(0, card.indexOf('</li>')).includes(`<small data-i18n="sp.kennta">${i18n[l]['sp.kennta']}</small>`));
    });
  }
  it('lists KenntaRoast with its logo, after the earlier sponsors, in every language', () => {
    assert.ok(fs.existsSync(path.join(ROOT, 'img/sponsors/kenntaroast.webp')));
    for (const l of LANGS) {
      const html = read(dir(l) + 'index.html');
      const card = html.indexOf('alt="KenntaRoast"');
      assert.ok(card > 0, l);
      assert.ok(card > html.indexOf('alt="Creative District"'), l + ': after Creative District');
    }
  });
});

describe('privacy notice', () => {
  const html = read('privacy.html'), t = text(html);
  it('has the section the form links to', () => { assert.ok(html.includes('id="registration"')); });
  const says = (name, re) => it(name, () => assert.match(t, re));
  says('lists the four things asked for', /full name , email address , mobile number .* visitor, trade or media/);
  says('says news is sent by email and WhatsApp', /news of HiEnd Asia and NOWASIA, by email and by WhatsApp/);
  says('promises no telephone calls', /We do not telephone you/);
  says('promises not to sell details', /We do not sell your details/);
  says('explains how to unsubscribe', /unsubscribe link/);
  says('gives a 30-day deadline for opt-outs', /within 30 days/);
  says('names who holds the data', /Google Sheets .* Enso Consult/);
  says('discloses the IP country lookup', /country\.is/);
  says('states the retention period', /review the list every two years/);
  says('names the data protection contact', /michelle@hiendasia\.com/);
  says('lists the ticket kept on the device', /hea-ticket/);
  says('says the visit list is saved with the registration', /list of your visits[^.]*\. If you register, that list is saved with your registration/);
  says('says the registration holds the visit list only if analytics was allowed', /if you allowed analytics, the list of your visits/);
  it('lists the visit log as analytics storage kept up to 90 days', () => {
    assert.ok(html.includes('<tr><td><code>hea-touches</code></td><td>This site (browser storage)</td><td>Analytics</td>'));
    assert.match(html.slice(html.indexOf('<code>hea-touches</code>')).split('</tr>')[0], /Up to 90 days/);
  });
});

describe('cookie banner', () => {
  it('keeps its version, so visitors who already chose are not asked again', () => {
    assert.match(read('consent.js'), /var VERSION = 1,/);
  });
  it('says in English that analytics also notes what brought the visitor, saved with a registration', () => {
    assert.match(i18n.en['consent.analytics.d'], /which link, ad or search brought you.*saved with your registration/);
  });
  for (const l of LANGS) {
    it(`${l}: the analytics line has the added sentence, and the page carries it`, () => {
      const d = i18n[l]['consent.analytics.d'];
      assert.ok(d.startsWith('Google Analytics'), d);
      assert.ok(d.split(/[.。]/).filter(x => x.trim()).length >= 2 || (l === 'th' && d.length > 80), d);
      assert.ok(read(dir(l) + 'index.html').includes(JSON.stringify(d).slice(1, -1)), 'index page');
      assert.ok(read(dir(l) + 'register.html').includes(JSON.stringify(d).slice(1, -1)), 'register page');
    });
  }
});

describe('entrance sign', () => {
  it('exists with its QR code', () => {
    assert.ok(fs.existsSync(path.join(ROOT, 'signage/register.html')) && fs.existsSync(path.join(ROOT, 'signage/qr/register.svg')));
  });
});

describe('past-show pages (/2023/ and /2024/)', () => {
  for (const y of ['2023', '2024']) {
    const page = read(`${y}/index.html`);
    const css = read(`${y}/style.css`);
    it(`${y}: every local file it uses exists`, () => {
      const refs = [...page.matchAll(/(?:src|href)="(a\/[^"#]+)"/g), ...(page + css).matchAll(/url\((a\/[^)]+)\)/g)].map(m => m[1]);
      assert.ok(refs.length > 50);
      for (const r of refs) assert.ok(fs.existsSync(path.join(ROOT, y, r)), `${y}/${r} is missing`);
    });
    it(`${y}: every same-page link has a target`, () => {
      for (const [, id] of page.matchAll(/<a [^>]*href="#([^"]+)"/g)) assert.ok(page.includes(`id="${id}"`), `#${id}`);
    });
    it(`${y}: no redirect, tracker or old host`, () => {
      assert.doesNotMatch(page + css, /http-equiv="refresh"|location\.(href|replace)|googletagmanager|clarity\.ms|parastorage|wixstatic|2023\.hiendasia\.com/);
    });
    it(`${y}: canonical, sitemap, home timeline and footer point at it`, () => {
      assert.ok(page.includes(`<link rel="canonical" href="https://www.hiendasia.com/${y}/">`));
      assert.ok(read('sitemap.xml').includes(`https://www.hiendasia.com/${y}/`));
      for (const l of LANGS) assert.equal(read(dir(l) + 'index.html').split(`href="${l === 'en' ? '' : '../'}${y}/"`).length - 1, 2, l);
    });
    it(`${y}: structured data parses`, () => {
      for (const [, j] of page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(j);
    });
  }
});
