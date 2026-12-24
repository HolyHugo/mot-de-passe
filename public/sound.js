// Synthétiseur audio de plateau TV (Web Audio API) + retours haptiques mobiles

(function () {
  class StudioSound {
    constructor() {
      this.ctx = null;
      this.enabled = true;
    }

    init() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    setEnabled(val) {
      this.enabled = Boolean(val);
    }

    vibrate(pattern) {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(pattern);
        } catch (_) {}
      }
    }

    tone(freq, startOffset, duration, type = 'sine', gainPeak = 0.16, freqEnd = null) {
      if (!this.enabled) return;
      this.init();
      if (!this.ctx) return;

      const now = this.ctx.currentTime + startOffset;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (freqEnd !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
      }

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    // Jingle "Top chrono !" début de manche
    playStart() {
      this.vibrate(25);
      this.tone(440, 0, 0.12, 'triangle', 0.14);
      this.tone(554.37, 0.09, 0.12, 'triangle', 0.15);
      this.tone(659.25, 0.18, 0.24, 'triangle', 0.18);
    }

    // Ding cristallin TV : Mot trouvé !
    playFound() {
      this.vibrate([18, 28, 22]);
      this.tone(659.25, 0, 0.14, 'triangle', 0.18);
      this.tone(987.77, 0.07, 0.28, 'sine', 0.2);
      this.tone(1318.5, 0.11, 0.22, 'sine', 0.08);
    }

    // Son neutre glissé : Passer
    playPass() {
      this.vibrate(15);
      this.tone(420, 0, 0.13, 'sine', 0.12, 310);
    }

    // Buzzer TV grave : Faute / Mot interdit
    playFault() {
      this.vibrate([90, 40, 120]);
      this.tone(148, 0, 0.34, 'sawtooth', 0.14, 122);
      this.tone(155, 0, 0.34, 'square', 0.08, 128);
    }

    // Tic-tac d'urgence (5 dernières secondes)
    playTick(urgent = false) {
      this.tone(urgent ? 920 : 720, 0, 0.055, 'triangle', urgent ? 0.14 : 0.08);
    }

    // Gong de fin de chrono
    playTimeUp() {
      this.vibrate([140, 50, 200]);
      this.tone(220, 0, 0.55, 'sawtooth', 0.13, 165);
      this.tone(185, 0.04, 0.52, 'triangle', 0.15, 140);
    }

    // Fanfare série complète / Palier validé / Victoire Finale
    playVictory() {
      this.vibrate([30, 40, 30, 40, 90]);
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, idx) => {
        this.tone(n, idx * 0.095, idx === 3 ? 0.45 : 0.16, 'triangle', 0.18);
      });
      this.tone(1046.5, 0.3, 0.5, 'sine', 0.12);
    }
  }

  window.StudioSound = new StudioSound();
})();
