/**
 * CatWeb Audio Player
 *
 * Keeps track of the sounds scripts started, so volume, speed, pause, stop and "Get audio
 * property" work like in the game. Roblox audio can't be loaded in a browser, so what is
 * audible is a short tone (see playSyntheticAudio); looped sounds only count as playing.
 *
 * Zero external dependencies.
 */

import { playSyntheticAudio } from './assets.js';
import { toNumber } from './script_values.js';

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/** Length assumed for sounds whose real length isn't known, in seconds. */
const ASSUMED_LENGTH = 60;

export class AudioPlayer {
  /** @param {{ isAudible: () => boolean, now?: () => number }} options - `now` in seconds */
  constructor({ isAudible, now = () => Date.now() / 1000 }) {
    this._isAudible = isAudible;
    this._now = now;
    this._sounds = new Map();
    this._count = 0;
    this.masterVolume = 1;
  }

  /**
   * Starts a sound.
   * @returns {string} Handle to store in a variable
   */
  play(assetId, looped = false) {
    const handle = `audio:${assetId}:${++this._count}`;
    const sound = { assetId, looped, volume: 0.5, speed: 1, playing: true, position: 0, since: this._now(), length: ASSUMED_LENGTH };
    if (this._isAudible()) {
      const result = playSyntheticAudio(assetId, { volume: clamp(0.25 * this.masterVolume, 0, 1) });
      if (!looped && result?.duration) sound.length = Math.max(1, result.duration);
    }
    this._sounds.set(handle, sound);
    // Finished sounds would pile up in games that play one per frame.
    if (this._sounds.size > 150) {
      for (const [key, s] of this._sounds) {
        if (this._sounds.size <= 150) break;
        if (!s.looped) this._sounds.delete(key);
      }
    }
    return handle;
  }

  /** @private Updates the position of a sound and tells whether it still plays. */
  _advance(sound) {
    const time = this._now();
    if (sound.playing) sound.position += (time - sound.since) * sound.speed;
    sound.since = time;
    if (sound.looped) sound.position %= sound.length;
    else if (sound.position >= sound.length) {
      sound.position = sound.length;
      sound.playing = false;
    }
    return sound.playing;
  }

  has(handle) {
    return this._sounds.has(handle);
  }

  pause(handle) {
    const sound = this._sounds.get(handle);
    if (!sound) return;
    this._advance(sound);
    sound.playing = false;
  }

  resume(handle) {
    const sound = this._sounds.get(handle);
    if (!sound) return;
    this._advance(sound);
    if (sound.position < sound.length) sound.playing = true;
  }

  stop(handle) {
    this._sounds.delete(handle);
  }

  stopAll() {
    this._sounds.clear();
  }

  /** @returns {boolean} false when sounds have no such property */
  set(handle, property, value) {
    const sound = this._sounds.get(handle);
    if (!sound) return true;
    this._advance(sound);
    switch (normalize(property)) {
      case 'volume': sound.volume = clamp(toNumber(value), 0, 10); return true;
      case 'speed': case 'playbackspeed': sound.speed = clamp(toNumber(value), 0, 20); return true;
      case 'timeposition': sound.position = clamp(toNumber(value), 0, sound.length); return true;
      case 'looped': case 'looping': sound.looped = String(value) === 'true'; return true;
      case 'playing': case 'isplaying': sound.playing = String(value) === 'true'; return true;
      default: return false;
    }
  }

  /** Value of an audio property, or undefined when sounds have no such property. */
  get(handle, property) {
    const sound = this._sounds.get(handle);
    const playing = sound ? this._advance(sound) : false;
    switch (normalize(property)) {
      case 'volume': return sound?.volume ?? 0;
      case 'speed': case 'playbackspeed': return sound?.speed ?? 1;
      case 'timeposition': return Number((sound?.position ?? 0).toFixed(3));
      case 'timelength': return sound?.length ?? 0;
      case 'looped': case 'looping': return String(Boolean(sound?.looped));
      case 'playing': case 'isplaying': return String(playing);
      case 'isloaded': case 'isready': return String(Boolean(sound));
      case 'asset': case 'assetid': case 'audiocontent': return sound?.assetId ?? '';
      case 'loudness': case 'playbackloudness': {
        // There is no real signal; a pulse lets visualisers move while the sound "plays".
        if (!playing) return 0;
        const t = this._now();
        return Math.round(clamp(sound.volume, 0, 1) * (260 + 160 * Math.sin(t * 7.5) + 90 * Math.sin(t * 19.3)));
      }
      default: return undefined;
    }
  }
}

function normalize(name) {
  return String(name ?? '').replace(/[\s_]+/g, '').toLowerCase();
}
