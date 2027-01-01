/* ------------------------------------------------------------------
   Тихий эмбиент: мягкий синтезированный пэд + редкие искры-колокольчики
   ------------------------------------------------------------------ */
(function (global) {
  'use strict';

  var SCALE = [587.33, 659.25, 739.99, 880.0, 987.77, 1174.66];
  var PAD_VOICES = [
    { freq: 73.42, type: 'sine', gain: 0.040, lfo: 0.030 },
    { freq: 110.0, type: 'sine', gain: 0.030, lfo: 0.041 },
    { freq: 146.83, type: 'triangle', gain: 0.020, lfo: 0.052 },
    { freq: 220.0, type: 'sine', gain: 0.021, lfo: 0.062 },
    { freq: 329.63, type: 'sine', gain: 0.012, lfo: 0.073 },
    { freq: 369.99, type: 'sine', gain: 0.011, lfo: 0.047 },
    { freq: 440.0, type: 'sine', gain: 0.008, lfo: 0.084 }
  ];

  function AmbientAudio(opts) {
    opts = opts || {};
    this.onChange = opts.onChange || function () {};
    this.ctx = null;
    this.master = null;
    this.padBus = null;
    this.delay = null;
    this.enabled = false;
    this.voices = [];
    this.lfos = [];
    this.timer = 0;
    this._closing = false;
  }

  AmbientAudio.prototype.isSupported = function () {
    return !!(window.AudioContext || window.webkitAudioContext);
  };

  AmbientAudio.prototype.toggle = function () {
    if (this.enabled) this.disable();
    else this.enable();
  };

  AmbientAudio.prototype.enable = function () {
    if (this.enabled || !this.isSupported()) return Promise.resolve(false);
    var self = this;
    this._closing = false;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
    } catch (err) {
      return Promise.resolve(false);
    }
    var ctx = this.ctx;
    this.enabled = true;

    var master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    this.master = master;

    var bus = ctx.createGain();
    bus.gain.value = 1;
    var filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1050;
    filter.Q.value = 0.35;
    bus.connect(filter);
    filter.connect(master);

    // мягкое эхо
    var delay = ctx.createDelay(1.5);
    delay.delayTime.value = 0.46;
    var feedback = ctx.createGain();
    feedback.gain.value = 0.3;
    var wet = ctx.createGain();
    wet.gain.value = 0.24;
    filter.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(master);
    this.padBus = bus;
    this.delay = delay;

    // голоса пэда
    this.voices = [];
    this.lfos = [];
    PAD_VOICES.forEach(function (v) {
      var osc = ctx.createOscillator();
      osc.type = v.type;
      osc.frequency.value = v.freq;
      var g = ctx.createGain();
      g.gain.value = v.gain * 0.62;
      osc.connect(g);
      g.connect(bus);

      var lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = v.lfo;
      var lfoGain = ctx.createGain();
      lfoGain.gain.value = v.gain * 0.36;
      lfo.connect(lfoGain);
      lfoGain.connect(g.gain);
      lfo.start();
      osc.start();
      self.voices.push(osc);
      self.lfos.push(lfo);
    });

    var now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(0.82, now + 2.8);

    if (ctx.state === 'suspended') ctx.resume();
    this.onChange(true);
    this._scheduleTwinkle(9000 + Math.random() * 7000);
    return Promise.resolve(true);
  };

  AmbientAudio.prototype.disable = function () {
    if (!this.enabled) return;
    this.enabled = false;
    clearTimeout(this.timer);
    this.timer = 0;
    var ctx = this.ctx;
    var master = this.master;
    var self = this;
    if (ctx && master) {
      try {
        var now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
        master.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);
      } catch (err) {}
    }
    this._closing = true;
    setTimeout(function () {
      if (!self._closing) return;
      self._teardown();
    }, 780);
    this.onChange(false);
  };

  AmbientAudio.prototype._teardown = function () {
    this._closing = false;
    try {
      this.voices.forEach(function (o) { try { o.stop(); } catch (e) {} });
      this.lfos.forEach(function (o) { try { o.stop(); } catch (e) {} });
    } catch (err) {}
    this.voices = [];
    this.lfos = [];
    if (this.ctx) {
      try { this.ctx.close(); } catch (err) {}
    }
    this.ctx = null;
    this.master = null;
    this.padBus = null;
    this.delay = null;
  };

  AmbientAudio.prototype._scheduleTwinkle = function (ms) {
    var self = this;
    clearTimeout(this.timer);
    this.timer = setTimeout(function () {
      if (!self.enabled) return;
      self._playChime(0.55);
      self._scheduleTwinkle(14000 + Math.random() * 14000);
    }, ms);
  };

  AmbientAudio.prototype._playChime = function (volume, noteIndex) {
    if (!this.enabled || !this.ctx || !this.master) return;
    var ctx = this.ctx;
    var now = ctx.currentTime;
    var idx = noteIndex === undefined ? Math.floor(Math.random() * (SCALE.length - 1)) : noteIndex;
    var notes = [SCALE[idx % SCALE.length], SCALE[(idx + 2) % SCALE.length]];
    var self = this;
    notes.forEach(function (freq, i) {
      var t0 = now + i * 0.16;
      var osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.075 * (volume === undefined ? 1 : volume), t0 + 0.035);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.7);
      osc.connect(g);
      g.connect(self.master);
      if (self.delay) {
        var send = ctx.createGain();
        send.gain.value = 0.32;
        g.connect(send);
        send.connect(self.delay);
      }
      osc.start(t0);
      osc.stop(t0 + 2.9);
    });
  };

  /* Тихий отклик на выбор события */
  AmbientAudio.prototype.chime = function (index) {
    if (!this.enabled) return;
    var n = typeof index === 'number' ? ((index % 5) + 5) % 5 : Math.floor(Math.random() * 4);
    this._playChime(0.72, n);
  };

  global.AmbientAudio = AmbientAudio;
})(window);
