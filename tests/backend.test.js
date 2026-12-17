// The registration backend (apps-script/Code.gs): what happens to a submission after the form sends it.
const { describe, it, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { loadBackend, VISITOR } = require('./helpers/gas-mock');

const TICKET = /^HEA26-[2-9A-HJ-NP-Z]{6}$/;
let b;
beforeEach(() => { b = loadBackend(); });

describe('setup', () => {
  it('creates the Registrations tab with its header row', () => {
    assert.equal(b.reg.rows[0][0], 'Registered at');
    assert.equal(b.reg.rows[0].length, 27);
  });
  it('adds the touchpoint columns at the end, so existing rows stay lined up', () => {
    assert.deepEqual(b.reg.rows[0].slice(21), ['Check-ins', 'First check-in', 'Last check-in', 'Touchpoints', 'First touch', 'Path']);
  });
  it('lists the Sheet owner as the first daily-email recipient', () => {
    assert.equal(b.recipients.rows[1][0], 'owner@example.com');
  });
  it('schedules the daily report for 9am Singapore time', () => {
    const t = b.state.triggers.find(x => x.fn === 'dailyReport');
    assert.equal(t.hour, 9);
    assert.equal(t.tz, 'Asia/Singapore');
  });
  it('schedules the pending-email sweep every 15 minutes', () => {
    assert.equal(b.state.triggers.find(x => x.fn === 'sendPending').minutes, 15);
  });
  it('keeps existing registrations when run a second time', () => {
    b.post(VISITOR);
    b.gs.setup();
    assert.equal(b.count(), 1);
  });
  it('keeps the recipients list when run a second time', () => {
    b.recipients.rows[1][0] = 'someone@example.com';
    b.gs.setup();
    assert.equal(b.recipients.rows[1][0], 'someone@example.com');
  });
});

describe('a new registration', () => {
  it('returns a ticket number in the HEA26 format', () => {
    assert.match(b.post(VISITOR).ticket, TICKET);
  });
  it('returns the name for the on-screen ticket', () => {
    assert.equal(b.post(VISITOR).name, 'Tan Wei Ming');
  });
  it('is not marked as a resend', () => {
    assert.equal(b.post(VISITOR).resent, false);
  });
  it('adds exactly one row', () => {
    b.post(VISITOR);
    assert.equal(b.count(), 1);
  });
  it('stores the email in lower case', () => {
    b.post({ ...VISITOR, email: '  WeiMing@Example.COM ' });
    assert.equal(b.row(1).Email, 'weiming@example.com');
  });
  it('stores the mobile number in international format', () => {
    b.post(VISITOR);
    assert.equal(b.row(1).Mobile, '+6591234567');
  });
  it('stores the name with tidy spacing', () => {
    b.post({ ...VISITOR, name: '  Tan   Wei  Ming ' });
    assert.equal(b.row(1).Name, 'Tan Wei Ming');
  });
  it('stores how the visitor is attending', () => {
    b.post({ ...VISITOR, interest: 'media' });
    assert.equal(b.row(1)['Attending as'], 'Media');
  });
  it('stores the country of the phone code', () => {
    b.post({ ...VISITOR, iso: 'MY', dial: '60', phone: '123456789' });
    assert.equal(b.row(1)['Country (phone)'], 'MY');
  });
  it('stores the country found from the IP address', () => {
    b.post({ ...VISITOR, ipCountry: 'ID' });
    assert.equal(b.row(1)['Country (IP)'], 'ID');
  });
  it('ignores an IP country that is not a two-letter code', () => {
    b.post({ ...VISITOR, ipCountry: '<script>' });
    assert.equal(b.row(1)['Country (IP)'], '');
  });
  it('stores the page language', () => {
    b.post({ ...VISITOR, lang: 'th' });
    assert.equal(b.row(1).Language, 'th');
  });
  it('falls back to English for an unknown language', () => {
    b.post({ ...VISITOR, lang: 'xx' });
    assert.equal(b.row(1).Language, 'en');
  });
  it('stores the campaign that brought the visitor', () => {
    b.post({ ...VISITOR, source: 'facebook', medium: 'paid', campaign: 'dec-launch' });
    const r = b.row(1);
    assert.deepEqual([r.Source, r.Medium, r.Campaign], ['facebook', 'paid', 'dec-launch']);
  });
  it('stores the QR sign for an on-site registration', () => {
    b.post({ ...VISITOR, here: 'entrance' });
    assert.equal(b.row(1)['On site'], 'entrance');
  });
  it('stores the consent version', () => {
    b.post(VISITOR);
    assert.equal(b.row(1)['Consent version'], 'reg-1');
  });
  it('stores the consent wording the visitor agreed to', () => {
    b.post(VISITOR);
    assert.match(b.row(1)['Consent wording'], /HiEnd Asia and NOWASIA by email and WhatsApp/);
  });
  it('records when it was registered', () => {
    b.post(VISITOR);
    assert.ok(b.row(1)['Registered at'] instanceof Date);
  });
  it('gives each registration its own unsubscribe token', () => {
    b.post(VISITOR);
    b.post({ ...VISITOR, email: 'other@example.com' });
    assert.notEqual(b.row(1).Token, b.row(2).Token);
  });
  it('gives each registration its own ticket number', () => {
    const a = b.post(VISITOR).ticket;
    const c = b.post({ ...VISITOR, email: 'other@example.com' }).ticket;
    assert.notEqual(a, c);
  });
  it('accepts a Singapore number typed with its country code', () => {
    b.post({ ...VISITOR, phone: '+65 9123 4567' });
    assert.equal(b.row(1).Mobile, '+6591234567');
  });
  it('accepts a foreign number written with a leading zero', () => {
    b.post({ ...VISITOR, iso: 'MY', dial: '60', phone: '012-345 6789' });
    assert.equal(b.row(1).Mobile, '+60123456789');
  });
});

describe('rejected submissions', () => {
  const rejects = (name, patch, error) => it(name, () => {
    assert.deepEqual(b.post({ ...VISITOR, ...patch }), { ok: false, error });
    assert.equal(b.count(), 0);
    assert.equal(b.state.mails.length, 0);
  });
  rejects('a missing name', { name: '' }, 'name');
  rejects('a one-letter name', { name: 'x' }, 'name');
  rejects('a missing email', { email: '' }, 'email');
  rejects('an email without a domain', { email: 'weiming@' }, 'email');
  rejects('an email with a space', { email: 'wei ming@example.com' }, 'email');
  rejects('a missing mobile number', { phone: '' }, 'phone');
  rejects('a Singapore landline', { phone: '61234567' }, 'phone');
  rejects('a Singapore number that is too short', { phone: '9123456' }, 'phone');
  rejects('a missing country code', { dial: '' }, 'phone');
  rejects('a missing attendance type', { interest: '' }, 'interest');
  rejects('an unknown attendance type', { interest: 'vip' }, 'interest');
  it('answers a server error when the body is not JSON', () => {
    assert.deepEqual(b.post('{not json'), { ok: false, error: 'server' });
  });
  it('writes nothing when the hidden bot field is filled', () => {
    b.post({ ...VISITOR, website: 'http://spam.example' });
    assert.equal(b.count(), 0);
  });
  it('sends no email when the hidden bot field is filled', () => {
    b.post({ ...VISITOR, website: 'http://spam.example' });
    assert.equal(b.state.mails.length, 0);
  });
  it('gives a bot no ticket', () => {
    assert.equal(b.post({ ...VISITOR, website: 'x' }).ticket, undefined);
  });
});

describe('touchpoints before the sign-up', () => {
  const TOUCHES = [
    { t: '2026-11-20T02:00:00.000Z', ch: 'ads', s: 'meta', c: 'dec-launch' },
    { t: '2026-11-24T09:30:00.000Z', ch: 'organic_search', s: 'google', c: '' },
    { t: '2026-12-01T11:00:00.000Z', ch: 'direct', s: '', c: '' },
  ];
  const touch = r => [r.Touchpoints, r['First touch'], r.Path];
  it('stores how many visits came before the sign-up', () => {
    b.post({ ...VISITOR, touches: TOUCHES });
    assert.equal(b.row(1).Touchpoints, 3);
  });
  it('stores the first touch as channel:source', () => {
    b.post({ ...VISITOR, touches: TOUCHES });
    assert.equal(b.row(1)['First touch'], 'ads:meta');
  });
  it('stores the path in order, a channel with no source on its own', () => {
    b.post({ ...VISITOR, touches: TOUCHES });
    assert.equal(b.row(1).Path, 'ads:meta > organic_search:google > direct');
  });
  it('leaves all three blank, not zero, when no touches are sent', () => {
    b.post(VISITOR);
    assert.deepEqual(touch(b.row(1)), ['', '', '']);
  });
  it('leaves all three blank for an empty list', () => {
    b.post({ ...VISITOR, touches: [] });
    assert.deepEqual(touch(b.row(1)), ['', '', '']);
  });
  it('leaves all three blank when touches is not a list', () => {
    b.post({ ...VISITOR, touches: 'ads:meta' });
    assert.deepEqual(touch(b.row(1)), ['', '', '']);
  });
  it('skips entries that are not touches', () => {
    b.post({ ...VISITOR, touches: [null, 7, { s: 'google' }, { ch: 'email', s: 'newsletter' }] });
    assert.deepEqual(touch(b.row(1)), [1, 'email:newsletter', 'email:newsletter']);
  });
  it('counts at most 20 touches', () => {
    b.post({ ...VISITOR, touches: Array.from({ length: 50 }, () => ({ ch: 'direct', s: '' })) });
    assert.equal(b.row(1).Touchpoints, 20);
    assert.equal(b.row(1).Path.split(' > ').length, 20);
  });
  it('keeps the campaign columns exactly as before', () => {
    b.post({ ...VISITOR, source: 'facebook', medium: 'paid', campaign: 'dec-launch', touches: TOUCHES });
    const r = b.row(1);
    assert.deepEqual([r.Source, r.Medium, r.Campaign], ['facebook', 'paid', 'dec-launch']);
  });
  it('strips a leading formula sign from each touch', () => {
    b.post({ ...VISITOR, touches: [{ ch: '=HYPERLINK("http://x","y")', s: '+cmd' }, { ch: '@SUM(A1)', s: '-1' }] });
    const r = b.row(1);
    assert.doesNotMatch(r['First touch'], /^[=+\-@]/);
    assert.doesNotMatch(r.Path, /^[=+\-@]|[:>] ?[=+\-@]/);
  });
  it('cuts over-long channel and source names', () => {
    b.post({ ...VISITOR, touches: [{ ch: 'c'.repeat(200), s: 's'.repeat(200) }] });
    assert.ok(b.row(1)['First touch'].length <= 91);
  });
  it('removes line breaks from a touch', () => {
    b.post({ ...VISITOR, touches: [{ ch: 'ads\nmeta', s: 'a\tb' }] });
    assert.equal(b.row(1).Path, 'ads meta:a b');
  });
  it('writes nothing new when the same email registers again', () => {
    b.post(VISITOR);
    b.post({ ...VISITOR, touches: TOUCHES });
    assert.deepEqual(touch(b.row(1)), ['', '', '']);
  });
  it('still records a door check-in on a row that has touchpoints', () => {
    b.state.props.DOOR_PIN = '482916';
    const { ticket } = b.post({ ...VISITOR, touches: TOUCHES });
    b.post({ action: 'checkin', ticket, pin: '482916' });
    assert.equal(b.row(1)['Check-ins'], 1);
    assert.equal(b.row(1).Path, 'ads:meta > organic_search:google > direct');
  });
});

describe('a Sheet made before the touchpoint columns (26 columns wide, 24 headings)', () => {
  // The live Sheet when this version is first deployed, before setup is run again.
  const OLD = ['Registered at', 'Ticket', 'Name', 'Email', 'Mobile', 'Attending as', 'Country (phone)', 'Country (IP)',
    'Timezone', 'Language', 'Source', 'Medium', 'Campaign', 'On site', 'Device', 'Consent version', 'Consent wording',
    'Ticket emailed at', 'Resends', 'Unsubscribed at', 'Token', 'Check-ins', 'First check-in', 'Last check-in'];
  const TOUCHES = [{ ch: 'ads', s: 'meta' }, { ch: 'direct', s: '' }];
  let old;
  beforeEach(() => {
    old = loadBackend({ setup: false });
    const sheet = old.gs.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Registrations');
    sheet.getRange(1, 1, 1, OLD.length).setValues([OLD]);
    const r = Array(OLD.length).fill('');
    r[0] = new Date('2026-11-25T03:00:00Z'); r[1] = 'HEA26-7K3M9Q'; r[2] = 'Tan Wei Ming'; r[3] = 'weiming@example.com';
    r[4] = "'+6591234567"; r[5] = 'Visitor'; r[9] = 'en'; r[18] = 0; r[20] = 'token-1';
    sheet.appendRow(r);
    old.gs.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Recipients');
    old.state.props.DOOR_PIN = '482916';
    assert.equal(sheet.getMaxColumns(), 26);
  });
  it('still returns the ticket of someone already registered', () => {
    assert.equal(old.post(VISITOR).ticket, 'HEA26-7K3M9Q');
  });
  it('still checks a ticket in at the door', () => {
    assert.equal(old.post({ action: 'checkin', ticket: 'HEA26-7K3M9Q', pin: '482916' }).ok, true);
  });
  it('still takes a new registration, with its touchpoints', () => {
    assert.equal(old.post({ ...VISITOR, email: 'new@example.com', phone: '81234567', touches: TOUCHES }).ok, true);
    assert.equal(old.reg.rows[2][26], 'ads:meta > direct');
  });
  it('still sends the daily count', () => {
    old.gs.dailyReport();
    assert.deepEqual(old.state.errors, []);
  });
  it('setup adds the three headings and keeps the existing row', () => {
    old.gs.setup();
    assert.deepEqual(old.reg.rows[0].slice(24), ['Touchpoints', 'First touch', 'Path']);
    assert.equal(old.row(1).Ticket, 'HEA26-7K3M9Q');
    assert.equal(old.reg.getRange(2, 27).getValue(), '');   // existing sign-ups stay blank
  });
});

describe('spreadsheet safety', () => {
  it('strips a leading formula sign from the name', () => {
    b.post({ ...VISITOR, name: '=HYPERLINK("http://x","y")' });
    assert.doesNotMatch(b.row(1).Name, /^[=+\-@]/);
  });
  it('strips a leading formula sign from campaign tags', () => {
    b.post({ ...VISITOR, source: '+cmd', campaign: '@SUM(A1)' });
    assert.doesNotMatch(b.row(1).Source + b.row(1).Campaign, /^[=+\-@]|\|[=+\-@]/);
    assert.equal(b.row(1).Source, 'cmd');
  });
  it('cuts an over-long name to 80 characters', () => {
    b.post({ ...VISITOR, name: 'A'.repeat(300) });
    assert.equal(b.row(1).Name.length, 80);
  });
  it('removes line breaks from the name', () => {
    b.post({ ...VISITOR, name: 'Tan\nWei\tMing' });
    assert.equal(b.row(1).Name, 'Tan Wei Ming');
  });
});

describe('the ticket email', () => {
  it('is sent to the registered address', () => {
    b.post(VISITOR);
    assert.equal(b.state.mails[0].to, 'weiming@example.com');
  });
  it('carries the ticket number', () => {
    const t = b.post(VISITOR).ticket;
    assert.ok(b.state.mails[0].htmlBody.includes(t));
  });
  it('carries the visitor name', () => {
    b.post(VISITOR);
    assert.ok(b.state.mails[0].htmlBody.includes('Tan Wei Ming'));
  });
  it('attaches the QR code as an inline PNG', () => {
    b.post(VISITOR);
    assert.equal(b.state.mails[0].inlineImages.qr.type, 'image/png');
    assert.ok(b.state.mails[0].htmlBody.includes('cid:qr'));
  });
  it('has an unsubscribe link with the visitor token', () => {
    b.post(VISITOR);
    assert.ok(b.state.mails[0].htmlBody.includes('?u=' + b.row(1).Token));
  });
  it('links to the privacy notice', () => {
    b.post(VISITOR);
    assert.match(b.state.mails[0].htmlBody, /privacy\.html/);
  });
  it('states the no-calls and no-selling promise', () => {
    b.post(VISITOR);
    assert.match(b.state.mails[0].htmlBody, /We do not call\. We do not sell your details\./);
  });
  it('has a plain-text version with the ticket number', () => {
    const t = b.post(VISITOR).ticket;
    assert.ok(b.state.mails[0].body.includes(t));
  });
  it('is sent from the HiEnd Asia name', () => {
    b.post(VISITOR);
    assert.equal(b.state.mails[0].name, 'HiEnd Asia');
  });
  it('is in English for an English registration', () => {
    b.post(VISITOR);
    assert.equal(b.state.mails[0].subject, 'Your ticket · HiEnd Asia 2026');
  });
  it('is in Simplified Chinese for a zh-Hans registration', () => {
    b.post({ ...VISITOR, lang: 'zh-Hans' });
    assert.match(b.state.mails[0].subject, /您的门票/);
  });
  it('is in Traditional Chinese for a zh-Hant registration', () => {
    b.post({ ...VISITOR, lang: 'zh-Hant' });
    assert.match(b.state.mails[0].subject, /您的門票/);
  });
  it('is in English for the other languages', () => {
    b.post({ ...VISITOR, lang: 'th' });
    assert.equal(b.state.mails[0].subject, 'Your ticket · HiEnd Asia 2026');
  });
  it('escapes HTML in the name', () => {
    b.post({ ...VISITOR, name: 'Tan <img src=x onerror=alert(1)>' });
    assert.ok(!b.state.mails[0].htmlBody.includes('<img src=x'));
  });
  it('marks the row as emailed', () => {
    b.post(VISITOR);
    assert.ok(b.row(1)['Ticket emailed at'] instanceof Date);
  });
});

describe('the blind box note in the ticket email', () => {
  const BEFORE = Date.UTC(2026, 11, 14, 15, 59, 0);   // Monday 14 Dec 2026, 11:59pm Singapore time
  const AFTER = Date.UTC(2026, 11, 14, 16, 0, 0);     // 15 Dec 2026, midnight Singapore time
  const at = t => mock.timers.enable({ apis: ['Date'], now: t });
  afterEach(() => { mock.timers.reset(); });
  it('tells an English registrant how to take part, in both versions', () => {
    at(BEFORE); b.post(VISITOR);
    for (const part of [b.state.mails[0].htmlBody, b.state.mails[0].body]) {
      for (const s of ['Mystery blind box', '5pm', 'valid ID']) assert.ok(part.includes(s), s);
    }
  });
  it('is in Simplified Chinese for a zh-Hans registrant', () => {
    at(BEFORE); b.post({ ...VISITOR, lang: 'zh-Hans' });
    assert.ok(b.state.mails[0].htmlBody.includes('神秘盲盒') && b.state.mails[0].htmlBody.includes('抽奖券'));
  });
  it('is in Traditional Chinese for a zh-Hant registrant', () => {
    at(BEFORE); b.post({ ...VISITOR, lang: 'zh-Hant' });
    assert.ok(b.state.mails[0].htmlBody.includes('神秘盲盒') && b.state.mails[0].htmlBody.includes('抽獎券'));
  });
  it('is still in for someone who registers on 6 December, after the first deadline', () => {
    at(Date.UTC(2026, 11, 6, 4, 0, 0)); b.post(VISITOR);
    assert.ok(b.state.mails[0].htmlBody.includes('Mystery blind box'));
  });
  it('is left out for someone who registers after 14 December', () => {
    at(AFTER); b.post(VISITOR);
    assert.ok(!b.state.mails[0].htmlBody.includes('blind box') && !b.state.mails[0].body.includes('blind box'));
  });
  it('stays in a ticket resent after 14 December to someone who registered in time', () => {
    at(BEFORE); b.post(VISITOR);
    mock.timers.setTime(AFTER + 3600000); b.post(VISITOR);
    assert.ok(b.state.mails[1].htmlBody.includes('Mystery blind box'));
  });
  it('stays in a delayed ticket sent after 14 December for someone who registered in time', () => {
    at(BEFORE); b.state.quota = 0; b.post(VISITOR);
    b.state.quota = 10; mock.timers.setTime(AFTER + 3600000); b.gs.sendPending();
    assert.ok(b.state.mails[0].htmlBody.includes('Mystery blind box'));
  });
});

describe('registering again with the same email', () => {
  let first;
  beforeEach(() => { first = b.post(VISITOR); });
  it('returns the same ticket to the same person', () => {
    assert.equal(b.post(VISITOR).ticket, first.ticket);
  });
  it('recognises the same person on a row saved before the mobile was kept as text', () => {
    // Rows from the first live day hold 6591234567: Sheets had turned "+6591234567" into a number.
    b.reg.rows[1][b.reg.rows[0].indexOf('Mobile')] = 6591234567;
    assert.equal(b.post(VISITOR).ticket, first.ticket);
  });
  it('is marked as a resend', () => {
    assert.equal(b.post(VISITOR).resent, true);
  });
  it('adds no second row', () => {
    b.post(VISITOR);
    assert.equal(b.count(), 1);
  });
  it('emails the ticket again', () => {
    b.post(VISITOR);
    assert.equal(b.state.mails.length, 2);
    assert.ok(b.state.mails[1].htmlBody.includes(first.ticket));
  });
  it('treats the email as the same whatever its capitals', () => {
    assert.equal(b.post({ ...VISITOR, email: 'WEIMING@EXAMPLE.COM' }).ticket, first.ticket);
  });
  it('shows no ticket when the name differs', () => {
    const r = b.post({ ...VISITOR, name: 'Someone Else' });
    assert.deepEqual(r, { ok: true, resent: true });
  });
  it('shows no ticket when the mobile number differs', () => {
    const r = b.post({ ...VISITOR, phone: '81112222' });
    assert.deepEqual(r, { ok: true, resent: true });
  });
  it('keeps the original name on the row', () => {
    b.post({ ...VISITOR, name: 'Someone Else' });
    assert.equal(b.row(1).Name, 'Tan Wei Ming');
  });
  it('resends in the language of the original registration', () => {
    b.post({ ...VISITOR, lang: 'zh-Hans' });
    assert.equal(b.state.mails[1].subject, 'Your ticket · HiEnd Asia 2026');
  });
  it('stops emailing after five resends', () => {
    for (let i = 0; i < 9; i++) b.post(VISITOR);
    assert.equal(b.state.mails.length, 6);
  });
  it('still shows the ticket after the resend limit', () => {
    for (let i = 0; i < 9; i++) b.post(VISITOR);
    assert.equal(b.post(VISITOR).ticket, first.ticket);
  });
  it('leaves an unsubscribed visitor unsubscribed', () => {
    b.get({ u: b.row(1).Token, confirm: '1' });
    b.post(VISITOR);
    assert.ok(b.row(1)['Unsubscribed at'] instanceof Date);
  });
});

describe('when the daily sending limit is reached', () => {
  beforeEach(() => { b.state.quota = 0; });
  it('still issues the ticket', () => {
    assert.match(b.post(VISITOR).ticket, TICKET);
  });
  it('sends no email yet', () => {
    b.post(VISITOR);
    assert.equal(b.state.mails.length, 0);
  });
  it('leaves the row marked as not emailed', () => {
    b.post(VISITOR);
    assert.equal(b.row(1)['Ticket emailed at'], '');
  });
  it('sends the waiting ticket on a later sweep', () => {
    const t = b.post(VISITOR).ticket;
    b.reg.rows[1][0] = new Date(Date.now() - 10 * 60 * 1000);
    b.state.quota = 10;
    b.gs.sendPending();
    assert.ok(b.state.mails[0].htmlBody.includes(t));
    assert.ok(b.row(1)['Ticket emailed at'] instanceof Date);
  });
  it('does not sweep a registration made in the last two minutes', () => {
    b.post(VISITOR);
    b.state.quota = 10;
    b.gs.sendPending();
    assert.equal(b.state.mails.length, 0);
  });
  it('does not resend tickets that were already emailed', () => {
    b.state.quota = 10;
    b.post(VISITOR);
    b.reg.rows[1][0] = new Date(Date.now() - 10 * 60 * 1000);
    b.gs.sendPending();
    assert.equal(b.state.mails.length, 1);
  });
});

describe('when the mail service fails', () => {
  it('still issues the ticket', () => {
    b.state.failMail = true;
    assert.match(b.post(VISITOR).ticket, TICKET);
  });
  it('leaves the row for the sweep to retry', () => {
    b.state.failMail = true;
    b.post(VISITOR);
    assert.equal(b.row(1)['Ticket emailed at'], '');
  });
});

describe('unsubscribe link', () => {
  let token;
  beforeEach(() => { b.post(VISITOR); token = b.row(1).Token; });
  it('asks for confirmation first', () => {
    assert.match(b.get({ u: token }), /Confirm unsubscribe/);
  });
  it('does not unsubscribe before confirmation', () => {
    b.get({ u: token });
    assert.equal(b.row(1)['Unsubscribed at'], '');
  });
  it('records the unsubscribe once confirmed', () => {
    b.get({ u: token, confirm: '1' });
    assert.ok(b.row(1)['Unsubscribed at'] instanceof Date);
  });
  it('tells the visitor the ticket stays valid', () => {
    assert.match(b.get({ u: token, confirm: '1' }), /ticket stays valid/);
  });
  it('keeps the first unsubscribe date when confirmed twice', () => {
    b.get({ u: token, confirm: '1' });
    const at = b.row(1)['Unsubscribed at'];
    b.get({ u: token, confirm: '1' });
    assert.equal(b.row(1)['Unsubscribed at'], at);
  });
  it('rejects an unknown token', () => {
    assert.match(b.get({ u: '11111111-1111-1111-1111-111111111111', confirm: '1' }), /not valid/);
  });
  it('shows a neutral page without a token', () => {
    assert.match(b.get({}), /Ticket registration service/);
  });
  it('changes nothing for a malformed token', () => {
    b.get({ u: '"><script>', confirm: '1' });
    assert.equal(b.row(1)['Unsubscribed at'], '');
  });
});

describe('daily count email', () => {
  // Frozen at 9am Singapore time on 21 Nov 2026 (01:00 UTC).
  const NOW = Date.UTC(2026, 10, 21, 1, 0, 0);
  const sgt = (d, h) => new Date(Date.UTC(2026, 10, d, h - 8, 0, 0));
  beforeEach(() => { mock.timers.enable({ apis: ['Date'], now: NOW }); });
  afterEach(() => { mock.timers.reset(); });
  const add = (email, when, patch = {}) => { b.post({ ...VISITOR, email, ...patch }); b.reg.rows[b.count()][0] = when; };
  const report = () => { b.state.mails.length = 0; b.gs.dailyReport(); return b.state.mails[0]; };

  it('goes to every address on the Recipients tab', () => {
    b.recipients.rows.push(['second@example.com', '']);
    assert.equal(report().to, 'owner@example.com,second@example.com');
  });
  it('skips rows that are not email addresses', () => {
    b.recipients.rows.push(['not an address', ''], ['', ''], ['third@example.com', '']);
    assert.equal(report().to, 'owner@example.com,third@example.com');
  });
  it('is not sent when there are no recipients', () => {
    b.recipients.rows.length = 1;
    assert.equal(report(), undefined);
  });
  it('counts sign-ups made yesterday in Singapore time', () => {
    add('a@example.com', sgt(20, 0.5));    // 00:30 on the 20th
    add('b@example.com', sgt(20, 23.5));   // 23:30 on the 20th
    add('c@example.com', sgt(19, 23.5));   // the day before
    add('d@example.com', sgt(21, 0.5));    // today
    assert.match(report().body, /New on 20 Nov 2026: 2\n/);
  });
  it('gives the running total', () => {
    add('a@example.com', sgt(18, 12)); add('b@example.com', sgt(20, 12)); add('c@example.com', sgt(21, 8));
    assert.match(report().body, /Total: 3\n/);
  });
  it('breaks the total down by attendance type', () => {
    add('a@example.com', sgt(20, 12)); add('b@example.com', sgt(20, 12), { interest: 'trade' });
    add('c@example.com', sgt(20, 12), { interest: 'media' }); add('d@example.com', sgt(20, 12), { interest: 'media' });
    assert.match(report().body, /Visitor 1 · Trade 1 · Media 2/);
  });
  it('puts the counts in the subject line', () => {
    add('a@example.com', sgt(20, 12)); add('b@example.com', sgt(18, 12));
    assert.equal(report().subject, 'HiEnd Asia registrations · 20 Nov 2026 · 1 new, 2 total');
  });
  it('reports zero on a day with no sign-ups', () => {
    assert.match(report().body, /New on 20 Nov 2026: 0\nTotal: 0\n/);
  });
  it('counts unsubscribes', () => {
    add('a@example.com', sgt(20, 12));
    b.get({ u: b.row(1).Token, confirm: '1' });
    assert.match(report().body, /Unsubscribed: 1\n/);
  });
  it('contains no visitor names, emails or numbers', () => {
    add('a@example.com', sgt(20, 12));
    const m = report();
    const text = m.body + m.htmlBody + m.subject;
    assert.ok(!/Tan Wei Ming|a@example\.com|91234567/.test(text));
  });
  it('links to the Sheet', () => {
    assert.ok(report().htmlBody.includes('https://docs.example/registrations'));
  });
});

describe('door check-in', () => {
  const PIN = '482916';
  const checkin = (ticket, pin = PIN) => b.post({ action: 'checkin', ticket, pin });
  const log = () => b.gs.SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Check-in log');
  let ticket;
  const at = t => mock.timers.enable({ apis: ['Date'], now: t });
  const T0 = Date.parse('2026-12-17T03:00:00Z');   // 11am Singapore, first show day
  beforeEach(() => { at(T0); b.state.props.DOOR_PIN = PIN; ticket = b.post(VISITOR).ticket; });
  afterEach(() => { mock.timers.reset(); });

  it('is closed until a door PIN is set', () => {
    delete b.state.props.DOOR_PIN;
    assert.deepEqual(checkin(ticket), { ok: false, error: 'closed' });
  });
  it('refuses a wrong PIN', () => assert.deepEqual(checkin(ticket, '000000'), { ok: false, error: 'pin' }));
  it('records nothing for a wrong PIN', () => { checkin(ticket, '000000'); assert.ok(!b.row(1)['Check-ins']); assert.equal(log().rows.length, 1); });
  it('admits a registered ticket and names the visitor', () => {
    const r = checkin(ticket);
    assert.equal(r.ok, true); assert.equal(r.name, 'Tan Wei Ming'); assert.equal(r.interest, 'Visitor'); assert.equal(r.visits, 1); assert.equal(r.repeat, false);
  });
  it('accepts the ticket number in lower case or with spaces', () => assert.equal(checkin(' ' + ticket.toLowerCase() + ' ').ok, true));
  it('counts the visit in the Sheet', () => { checkin(ticket); assert.equal(b.row(1)['Check-ins'], 1); });
  it('stores the time of the first and the latest visit', () => {
    checkin(ticket);
    assert.equal(b.row(1)['First check-in'].getTime(), T0); assert.equal(b.row(1)['Last check-in'].getTime(), T0);
  });
  it('writes each visit to the Check-in log tab', () => {
    checkin(ticket);
    assert.deepEqual(log().rows[0], ['Checked in at', 'Ticket', 'Name', 'Attending as', 'Visit']);
    assert.deepEqual(log().rows[1].slice(1), [ticket, 'Tan Wei Ming', 'Visitor', 1]);
  });
  it('counts a later visit as the second', () => {
    checkin(ticket); mock.timers.setTime(T0 + 3 * 3600000);
    const r = checkin(ticket);
    assert.equal(r.visits, 2); assert.equal(b.row(1)['Check-ins'], 2);
    assert.equal(b.row(1)['First check-in'].getTime(), T0); assert.equal(b.row(1)['Last check-in'].getTime(), T0 + 3 * 3600000);
    assert.equal(log().rows.length, 3);
  });
  it('does not count a second scan within two minutes', () => {
    checkin(ticket); mock.timers.setTime(T0 + 60000);
    const r = checkin(ticket);
    assert.equal(r.ok, true); assert.equal(r.repeat, true); assert.equal(r.visits, 1);
    assert.equal(b.row(1)['Check-ins'], 1); assert.equal(log().rows.length, 2);
  });
  it('reports a ticket that is not registered', () => assert.deepEqual(checkin('HEA26-ZZZZZZ'), { ok: false, error: 'ticket' }));
  it('stops accepting PINs after ten wrong tries', () => {
    for (let i = 0; i < 10; i++) checkin(ticket, '000000');
    assert.deepEqual(checkin(ticket), { ok: false, error: 'locked' });
  });
  it('accepts PINs again after the lock-out', () => {
    for (let i = 0; i < 10; i++) checkin(ticket, '000000');
    b.state.cache = {};   // the cache entry expires after 15 minutes
    assert.equal(checkin(ticket).ok, true);
  });
  it('does not add a registration', () => { checkin(ticket); assert.equal(b.count(), 1); });
});

describe('door check-in speed (a busy door, thousands of sign-ups)', () => {
  const PIN = '482916';
  const checkin = (ticket, pin = PIN) => b.post({ action: 'checkin', ticket, pin });
  const log = () => b.gs.SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Check-in log');
  const T0 = Date.parse('2026-12-18T03:00:00Z');
  const N = 3400;
  let tickets;
  // Fills the Sheet the way the live one is: thousands of rows with real-format tickets, added directly for speed.
  const fill = () => {
    const abc = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ', seen = new Set(), out = [];
    while (out.length < N) {
      let id = 'HEA26-'; for (let i = 0; i < 6; i++) id += abc[Math.floor(Math.random() * abc.length)];
      if (seen.has(id)) continue; seen.add(id); out.push(id);
      const r = Array(27).fill(''); r[0] = new Date(T0 - 86400000); r[1] = id; r[2] = 'Visitor ' + out.length; r[3] = 'v' + out.length + '@example.com';
      r[5] = 'Visitor'; b.reg.rows.push(r);
    }
    return out;
  };
  const callsFor = fn => { b.state.calls.length = 0; const r = fn(); return { r, calls: b.state.calls.slice() }; };
  beforeEach(() => { mock.timers.enable({ apis: ['Date'], now: T0 }); b.state.props.DOOR_PIN = PIN; tickets = fill(); });
  afterEach(() => { mock.timers.reset(); });

  it('checks in a visitor from the middle of a full Sheet', () => {
    const r = checkin(tickets[1700]);
    assert.equal(r.ok, true); assert.equal(r.name, 'Visitor 1701'); assert.equal(b.row(1701)['Check-ins'], 1);
  });
  it('once the index is built, a scan makes at most 5 Sheet calls and never searches the Sheet', () => {
    checkin(tickets[0]);
    mock.timers.setTime(T0 + 5 * 60000);
    const { r, calls } = callsFor(() => checkin(tickets[2500]));
    assert.equal(r.ok, true);
    assert.ok(calls.length <= 5, 'calls: ' + calls.join(', '));
    assert.ok(!calls.includes('createTextFinder'), 'searched the Sheet: ' + calls.join(', '));
  });
  it('writes the three check-in cells in one call', () => {
    checkin(tickets[0]);
    const { calls } = callsFor(() => checkin(tickets[10]));
    assert.equal(calls.filter(c => c === 'setValues').length, 1);
    assert.equal(calls.filter(c => c === 'setValue').length, 0);
  });
  it('does not queue behind new sign-ups for the script lock', () => {
    let took = 0; const orig = b.gs.LockService.getScriptLock;
    b.gs.LockService.getScriptLock = () => { took++; return orig(); };
    checkin(tickets[42]); checkin('HEA26-ZZZZZZ');
    b.gs.LockService.getScriptLock = orig;
    assert.equal(took, 0);
  });
  it('finds a visitor who signed up after the index was built', () => {
    checkin(tickets[0]);
    const { ticket } = b.post({ ...VISITOR, email: 'late@example.com', phone: '81234567' });
    const r = checkin(ticket);
    assert.equal(r.ok, true); assert.equal(r.name, 'Tan Wei Ming'); assert.equal(b.row(N + 1)['Check-ins'], 1);
  });
  it('checks in the right person after the Sheet has been sorted', () => {
    checkin(tickets[0]);                                         // index built in the original order
    const body = b.reg.rows.splice(1); body.reverse(); b.reg.rows.push(...body);   // someone sorts the tab
    const target = tickets[100];
    const r = checkin(target);
    assert.equal(r.ok, true); assert.equal(r.name, 'Visitor 101');
    const rowNow = b.reg.rows.findIndex(x => x[1] === target);
    assert.equal(b.reg.rows[rowNow][21], 1);
    assert.equal(b.reg.rows.filter(x => x[21] === 1 && x[1] !== target && x[1] !== tickets[0]).length, 0, 'another row was changed');
  });
  it('checks in the right person after a row above was deleted', () => {
    checkin(tickets[0]);
    b.reg.rows.splice(5, 1);
    const r = checkin(tickets[50]);
    assert.equal(r.name, 'Visitor 51');
    assert.equal(b.reg.rows.find(x => x[1] === tickets[50])[21], 1);
  });
  it('does not match a code that only appears across two tickets in the index', () => {
    b.reg.rows.splice(1);
    const mk = (id, name) => { const r = Array(27).fill(''); r[1] = id; r[2] = name; r[5] = 'Visitor'; b.reg.rows.push(r); };
    mk('HEA26-ABCDEF', 'One'); mk('HEA26-GHJKLM', 'Two');
    checkin('HEA26-ABCDEF');
    assert.deepEqual(checkin('HEA26-CDEFGH'), { ok: false, error: 'ticket' });   // "CDEFGH" spans both codes
  });
  it('still works when the cache refuses the index (too big)', () => {
    const big = Array(20000).fill('HEA26-ZZZZZZ');
    big.forEach((id, i) => { const r = Array(27).fill(''); r[1] = 'HEA26-' + String(i).padStart(6, '2').replace(/[01]/g, '9'); b.reg.rows.push(r); });
    const r = checkin(tickets[300]);
    assert.equal(r.ok, true); assert.equal(r.name, 'Visitor 301');
  });
  it('finds a ticket written in an older or hand-typed format', () => {
    const r0 = Array(27).fill(''); r0[1] = 'VIP-000123'; r0[2] = 'Guest'; r0[5] = 'VIP'; b.reg.rows.push(r0);
    const r = checkin('vip-000123');
    assert.equal(r.ok, true); assert.equal(r.name, 'Guest');
  });
  it('counts each phone\'s scan on its own row when two visitors come in one after the other', () => {
    checkin(tickets[1]); checkin(tickets[2]);
    assert.equal(b.row(2)['Check-ins'], 1); assert.equal(b.row(3)['Check-ins'], 1);
    assert.equal(log().rows.length, 3);
  });
  it('keeps the first check-in time on a later visit', () => {
    checkin(tickets[7]); mock.timers.setTime(T0 + 3 * 3600000);
    checkin(tickets[7]);
    assert.equal(b.row(8)['First check-in'].getTime(), T0); assert.equal(b.row(8)['Last check-in'].getTime(), T0 + 3 * 3600000);
    assert.equal(b.row(8)['Check-ins'], 2);
  });
});
