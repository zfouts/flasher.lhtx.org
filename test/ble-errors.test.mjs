import test from 'node:test';
import assert from 'node:assert/strict';
import { BleTransport } from '../public/js/ble.js';

const err = (name, message) => Object.assign(new Error(message), { name });
const blocked = err('NotFoundError', 'Web Bluetooth API globally disabled.');
const noAdapter = err('NotFoundError', 'Bluetooth adapter not available.');
const explain = BleTransport.explainRequestError;

test('closing the picker stays silent', () => {
  assert.equal(explain(err('NotFoundError', 'User cancelled the requestDevice() chooser.')), '');
});

test('blocked: each browser gets its own settings page', () => {
  assert.match(explain(blocked, { browser: 'chrome' }), /chrome:\/\/settings\/content\/bluetoothDevices/);
  assert.match(explain(blocked, { browser: 'edge' }), /^Edge .*edge:\/\/settings\/content\/bluetoothDevices/);
  assert.match(explain(blocked, { browser: 'opera' }), /^Opera .*opera:\/\/settings/);
  assert.match(explain(blocked, { browser: 'other' }), /chrome:\/\//, 'other Chromium browsers accept chrome:// addresses');
});

test('blocked on Brave points to its flag, with USB as the fallback', () => {
  const why = explain(blocked, { browser: 'brave' });
  assert.match(why, /brave:\/\/flags/);
  assert.match(why, /Web Bluetooth API/);
  assert.match(why, /USB/);
});

test('adapter off: the steps match the operating system', () => {
  assert.match(explain(noAdapter, { os: 'desktop', ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }), /System Settings/);
  assert.match(explain(noAdapter, { os: 'desktop', ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }), /Windows Settings/);
  assert.match(explain(noAdapter, { os: 'android', ua: 'Mozilla/5.0 (Linux; Android 14)' }), /phone/);
  assert.match(explain(noAdapter, { os: 'desktop', ua: 'Mozilla/5.0 (X11; Linux x86_64)' }), /Turn it on/);
});

test('anything else passes its message through', () => {
  assert.equal(explain(err('SecurityError', 'Must be handling a user gesture.')), 'Must be handling a user gesture.');
});
