// The language rules of the Pages Function (src/langDetect.ts, CD-339). Node runs the TypeScript
// directly (type stripping, Node 24). `npm test`, also part of `npm run lint`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseLang, cookieLang, isSerbianPath, serbianPath, topLanguage } from '../src/langDetect.ts';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const visit = (over) => ({ cookie: null, acceptLanguage: 'en-US,en;q=0.9', userAgent: CHROME, country: 'DE', ...over });

test('a Serbian, Croatian, Bosnian or Montenegrin browser gets Serbian', () => {
  for (const al of ['sr', 'sr-Latn', 'sr-RS,sr;q=0.9', 'sr-Latn-ME', 'hr-HR', 'bs', 'me', 'cnr', 'SR-rs']) {
    assert.equal(chooseLang(visit({ acceptLanguage: al })), 'sr', al);
  }
});

test('the most preferred language decides, by q-value', () => {
  assert.equal(chooseLang(visit({ acceptLanguage: 'en-US,en;q=0.9,sr;q=0.8' })), 'en');
  assert.equal(chooseLang(visit({ acceptLanguage: 'sr;q=0.9,en;q=0.8' })), 'sr');
  assert.equal(chooseLang(visit({ acceptLanguage: 'en;q=0.5,hr;q=0.7' })), 'sr');
  assert.equal(topLanguage('de;q=0, *;q=0.1'), null);
  assert.equal(topLanguage('en, sr'), 'en');
});

test('a visitor from RS, BA, ME or HR gets Serbian; other countries English', () => {
  for (const country of ['RS', 'BA', 'ME', 'HR', 'rs']) assert.equal(chooseLang(visit({ country })), 'sr', country);
  for (const country of ['DE', 'US', 'SI', 'MK', null]) assert.equal(chooseLang(visit({ country })), 'en', String(country));
});

test('the switch cookie wins over everything', () => {
  assert.equal(chooseLang(visit({ cookie: 'pultly_lang=en', acceptLanguage: 'sr', country: 'RS' })), 'en');
  assert.equal(chooseLang(visit({ cookie: 'a=1; pultly_lang=sr', country: 'US' })), 'sr');
  assert.equal(chooseLang(visit({ cookie: 'pultly_lang=sr', userAgent: 'Googlebot/2.1' })), 'sr');
  assert.equal(cookieLang('pultly_lang=de'), null);
  assert.equal(cookieLang('xpultly_lang=sr'), null);
});

test('bots and requests without a language get English', () => {
  for (const ua of ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Mozilla/5.0 (compatible; bingbot/2.0)',
    'facebookexternalhit/1.1', 'Mozilla/5.0 HeadlessChrome/140.0', null]) {
    assert.equal(chooseLang(visit({ userAgent: ua, acceptLanguage: 'sr', country: 'RS' })), 'en', String(ua));
  }
  assert.equal(chooseLang(visit({ acceptLanguage: null, country: 'RS' })), 'en');
  // A phone whose model name contains "BOT" is a person.
  assert.equal(chooseLang(visit({ userAgent: 'Mozilla/5.0 (Linux; Android 13; CUBOT_X30) Chrome/140.0', acceptLanguage: 'sr' })), 'sr');
});

test('Serbian paths are left alone; English paths map to /sr', () => {
  for (const p of ['/sr', '/sr/', '/sr/blog', '/SR', '/sr-RS', '/sr-Latn/blog']) assert.equal(isSerbianPath(p), true, p);
  for (const p of ['/', '/blog', '/srbija', '/demo']) assert.equal(isSerbianPath(p), false, p);
  assert.equal(serbianPath('/'), '/sr');
  assert.equal(serbianPath('/blog/some-post'), '/sr/blog/some-post');
});
