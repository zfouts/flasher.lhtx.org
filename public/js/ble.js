/**
 * Web Bluetooth transport for companion firmware.
 *
 * MeshCore exposes a Nordic UART Service. Unlike USB serial, BLE frames are
 * not length-prefixed: each notification *is* one companion payload, so this
 * transport presents the same sendPayload/takeFrame/clearFrames interface as
 * MeshPort with no framing layer in between.
 *
 * Repeaters and room servers do not advertise over BLE, so this path is
 * companion-only by construction.
 */

const SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
const CHAR_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // we write here
const CHAR_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // radio notifies here

export class BleTransport {
  constructor(device) {
    this.device = device;
    this.rx = null;
    this.tx = null;
    this.frames = [];
    this.writeChain = Promise.resolve();
    this.onDisconnect = () => {};
  }

  static supported() {
    return typeof navigator !== 'undefined'
      && !!navigator.bluetooth
      && typeof navigator.bluetooth.requestDevice === 'function';
  }

  /**
   * Explains a requestDevice() failure, or returns '' when the person simply
   * closed the picker. Chrome uses NotFoundError for both, so the message is
   * the only way to tell a cancel from Bluetooth being blocked or off.
   *
   * `cap` is capability.js's verdict ({ browser, os }) plus the user agent,
   * so the steps name the settings page of the browser actually in use.
   */
  static explainRequestError(err, cap = {}) {
    const msg = String(err?.message ?? '');
    if (err?.name === 'NotFoundError' && /cancel/i.test(msg)) return '';
    const browser = cap.browser ?? 'chrome';
    const ua = cap.ua ?? '';
    if (/globally disabled|blocked|permission/i.test(msg)) {
      if (browser === 'brave') {
        return 'Brave turns Web Bluetooth off by default. To turn it on, open brave://flags, search for "Web Bluetooth API", set it to Enabled and relaunch Brave. Or connect over USB with Companion USB firmware.';
      }
      const scheme = { edge: 'edge', opera: 'opera' }[browser] ?? 'chrome';
      const name = { edge: 'Edge', opera: 'Opera' }[browser] ?? 'Chrome';
      return `${name} is set to block sites from using Bluetooth. Open ${scheme}://settings/content/bluetoothDevices, choose "Sites can ask to connect to Bluetooth devices", then reload this page. If that setting is greyed out, your organization manages it: connect over USB instead.`;
    }
    if (/adapter not available|bluetooth is off|not available/i.test(msg)) {
      if (cap.os === 'android') return "Bluetooth is off on this phone. Turn it on in the phone's settings, then try again.";
      if (/Macintosh|Mac OS X/.test(ua)) return 'Bluetooth is off on this Mac, or the browser is not allowed to use it. Turn Bluetooth on, and allow the browser under System Settings, Privacy & Security, Bluetooth.';
      if (/Windows/.test(ua)) return 'Bluetooth is off on this computer, or it has none. Turn it on in Windows Settings, Bluetooth & devices.';
      return 'Bluetooth is off on this computer, or it has none. Turn it on, then try again.';
    }
    return msg || 'Bluetooth could not start.';
  }

  static async request() {
    if (!BleTransport.supported()) {
      throw new Error('This browser has no Web Bluetooth support. Use Chrome, Edge or Opera on desktop or Android.');
    }
    const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE] }] });
    return new BleTransport(device);
  }

  async open() {
    this.device.addEventListener('gattserverdisconnected', () => this.onDisconnect());

    const server = await this.device.gatt.connect();
    const service = await server.getPrimaryService(SERVICE);
    this.rx = await service.getCharacteristic(CHAR_RX);
    this.tx = await service.getCharacteristic(CHAR_TX);

    await this.tx.startNotifications();
    this.tx.addEventListener('characteristicvaluechanged', (event) => {
      this.frames.push(new Uint8Array(event.target.value.buffer));
    });
  }

  async close() {
    try { this.device.gatt?.disconnect(); } catch { /* already gone */ }
  }

  /**
   * GATT allows one operation at a time, so writes are serialised. Without
   * this, back-to-back commands fail with "GATT operation already in progress".
   */
  async sendPayload(bytes) {
    this.writeChain = this.writeChain.then(() => this.rx.writeValue(bytes)).catch(() => {});
    return this.writeChain;
  }

  takeFrame() {
    return this.frames.shift() ?? null;
  }

  clearFrames() {
    this.frames = [];
  }
}
