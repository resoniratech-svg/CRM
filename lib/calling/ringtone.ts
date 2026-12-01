// ==============================================================================
// Resonira CRM: Web Audio Telephone Ringtone & Vibration Synthesizer
// Supports explicit user-gesture unlock (AudioContext.resume) for iOS/Android web
// ==============================================================================

import { Platform, Vibration } from 'react-native';
import { debugCallingLog, debugCallingWarn } from './telephony';

class RingtoneManager {
  private audioCtx: AudioContext | null = null;
  private isRinging = false;
  private unlocked = false;
  private timer: any = null;

  private getOrCreateContext(): AudioContext | null {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      this.audioCtx = new AudioContextClass();
    }
    return this.audioCtx;
  }

  /**
   * Must be called inside a user click/tap handler ("Enable Call Alerts")
   * so Chrome Android and iOS Safari allow Web Audio playback from WebSocket events.
   */
  async unlock(): Promise<boolean> {
    const ctx = this.getOrCreateContext();
    if (!ctx) return false;
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      // Play a near-silent 20ms oscillator blip to satisfy Safari/Chrome gesture policy
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.02);

      this.unlocked = ctx.state === 'running';
      debugCallingLog('ringtone.unlock', `AudioContext state=${ctx.state}, unlocked=${this.unlocked}`);
      return this.unlocked;
    } catch (err) {
      debugCallingWarn('ringtone.unlock', 'Failed to unlock AudioContext:', err);
      return false;
    }
  }

  isUnlocked(): boolean {
    if (this.audioCtx && this.audioCtx.state === 'running') {
      this.unlocked = true;
    }
    return this.unlocked;
  }

  private playRingBurst(durationMs = 1200) {
    const ctx = this.getOrCreateContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      ctx.resume().catch((err) => {
        debugCallingWarn('ringtone.playRingBurst', 'AudioContext suspended; tap Enable Call Alerts first.', err);
      });
    }

    try {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.value = 400;

      osc2.type = 'sine';
      osc2.frequency.value = 450;

      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.05);
      gain.gain.setValueAtTime(0.25, ctx.currentTime + durationMs / 1000 - 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ctx.destination);

      osc1.start(ctx.currentTime);
      osc2.start(ctx.currentTime);

      osc1.stop(ctx.currentTime + durationMs / 1000);
      osc2.stop(ctx.currentTime + durationMs / 1000);
    } catch (err) {
      debugCallingWarn('ringtone.playRingBurst', 'Oscillator error:', err);
    }
  }

  start() {
    if (this.isRinging) return;
    this.isRinging = true;
    debugCallingLog('ringtone.start', 'Starting ringtone + vibration');

    if (Platform.OS !== 'web') {
      try {
        Vibration.vibrate([400, 200, 400, 200, 400]);
      } catch {}
    } else if (typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate([400, 200, 400, 200, 400]);
      } catch {}
    }

    this.playRingBurst(1200);

    this.timer = setInterval(() => {
      if (!this.isRinging) return;
      if (Platform.OS !== 'web') {
        try {
          Vibration.vibrate([400, 200, 400, 200, 400]);
        } catch {}
      } else if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try {
          navigator.vibrate([400, 200, 400, 200, 400]);
        } catch {}
      }
      this.playRingBurst(1200);
    }, 3200);
  }

  stop() {
    if (this.isRinging) {
      debugCallingLog('ringtone.stop', 'Stopping ringtone + vibration');
    }
    this.isRinging = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (Platform.OS !== 'web') {
      try {
        Vibration.cancel();
      } catch {}
    } else if (typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate(0);
      } catch {}
    }
  }
}

export const ringtone = new RingtoneManager();
