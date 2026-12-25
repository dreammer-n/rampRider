// Settings: music and SFX sliders (no overall mute: the platform owns audio on/off), auto-throttle, tilt steering,
// steering sensitivity, quality low / medium / high / auto. Changes apply at once and are saved (debounced).
import { Screen, uiSound } from './Screen';
import { icon } from '../paint/icons';
import { PaintChoice, PaintSlider } from '../paint/controls';
import type { Quality, Settings } from '../../gameplay/save';
import type { CameraMode } from '../../camera/ChaseCamera';

type OnOff = 'off' | 'on';
const ONOFF: { value: OnOff; text: string }[] = [{ value: 'off', text: 'OFF' }, { value: 'on', text: 'ON' }];

export class SettingsScreen extends Screen {
  private music = new PaintSlider('Music volume', 0.7);
  private sfx = new PaintSlider('Sound effects volume', 0.85);
  private sens = new PaintSlider('Steering sensitivity', 0.5);
  private auto = new PaintChoice<OnOff>('Auto throttle', ONOFF, 'off');
  private tilt = new PaintChoice<OnOff>('Tilt steering', ONOFF, 'off');
  private quality = new PaintChoice<Quality>('Quality', [
    { value: 'low', text: 'LOW' }, { value: 'medium', text: 'MEDIUM' }, { value: 'high', text: 'HIGH' }, { value: 'auto', text: 'AUTO' },
  ], 'auto', 'st-q');
  private camera = new PaintChoice<CameraMode>('Camera', [{ value: 'close', text: 'CLOSE' }, { value: 'near', text: 'NEAR' }, { value: 'far', text: 'FAR' }], 'near');
  private s: Settings | null = null;
  /** Called after every change with the updated settings. */
  onChange: ((s: Settings, key: keyof Settings) => void) | null = null;
  /** Tilt needs a permission prompt on iOS; resolves false if denied or unsupported. */
  requestTilt: (() => Promise<boolean>) | null = null;

  constructor() {
    super('settings', `
      <div class="shade-top"></div><div class="shade-bottom"></div>
      <button class="pa-icon pa-rise s-back" data-act="back" aria-label="Back"><span class="disc">${icon('back')}</span></button>
      <header class="st-head pa-rise" style="--d:40ms"><h2 class="pa-head"><span>SETTINGS</span></h2></header>
      <div class="st-body">
        <section class="st-sec pa-rise" style="--d:80ms"><div class="st-label"><span>MUSIC</span></div><div data-music></div></section>
        <section class="st-sec pa-rise" style="--d:110ms"><div class="st-label"><span>SOUND EFFECTS</span></div><div data-sfx></div></section>
        <section class="st-sec st-row pa-rise" style="--d:150ms"><div class="st-label"><span>AUTO THROTTLE</span></div><div data-auto></div></section>
        <section class="st-sec st-row pa-rise" style="--d:180ms" data-tiltrow><div class="st-label"><span>TILT STEERING</span></div><div data-tilt></div></section>
        <section class="st-sec pa-rise" style="--d:210ms"><div class="st-label"><span>STEERING SENSITIVITY</span></div><div data-sens></div></section>
        <section class="st-sec pa-rise" style="--d:225ms"><div class="st-label"><span>CAMERA</span></div><div data-camera></div></section>
        <section class="st-sec pa-rise" style="--d:240ms"><div class="st-label"><span>QUALITY</span></div><div data-quality></div></section>
      </div>`);
    this.q('[data-music]').append(this.music.el);
    this.q('[data-sfx]').append(this.sfx.el);
    this.q('[data-sens]').append(this.sens.el);
    this.q('[data-auto]').append(this.auto.el);
    this.q('[data-tilt]').append(this.tilt.el);
    this.q('[data-quality]').append(this.quality.el);
    this.q('[data-camera]').append(this.camera.el);
    // sliders tick (very quietly, rate-limited in the audio), choices give the light toggle tick
    const ch = (k: keyof Settings, f: (s: Settings) => void) => () => {
      if (!this.s) return;
      f(this.s);
      uiSound.play(k === 'music' || k === 'sfx' || k === 'sensitivity' ? 'tick' : 'tab');
      this.onChange?.(this.s, k);
    };
    this.music.onChange = ch('music', (s) => { s.music = this.music.value; });
    this.sfx.onChange = ch('sfx', (s) => { s.sfx = this.sfx.value; });
    this.sens.onChange = ch('sensitivity', (s) => { s.sensitivity = 0.5 + this.sens.value; });
    this.auto.onChange = ch('autoThrottle', (s) => { s.autoThrottle = this.auto.value === 'on'; });
    this.camera.onChange = ch('camera', (s) => { s.camera = this.camera.value; });
    this.quality.onChange = ch('quality', (s) => { s.quality = this.quality.value; });
    this.tilt.onChange = async (v) => {
      if (!this.s) return;
      if (v === 'on' && this.requestTilt && !(await this.requestTilt())) { this.tilt.set('off'); return; }
      this.s.tilt = v === 'on';
      uiSound.play('tab');
      this.onChange?.(this.s, 'tilt');
    };
  }

  /** `tiltAvailable`: the device has an orientation sensor (phones / tablets). */
  open(s: Settings, tiltAvailable: boolean): void {
    this.s = s;
    this.music.set(s.music);
    this.sfx.set(s.sfx);
    this.sens.set(s.sensitivity - 0.5);
    this.auto.set(s.autoThrottle ? 'on' : 'off');
    this.tilt.set(s.tilt ? 'on' : 'off');
    this.quality.set(s.quality);
    this.camera.set(s.camera);
    this.q('[data-tiltrow]').hidden = !tiltAvailable;
    this.show();
  }
}
