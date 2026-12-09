// Deterministic, lint-safe Character Choreography Engine (v2)
// Targets scoped mount selectors (e.g. "#s0001-c0") using finite tl.fromTo / tl.to / tl.set segments.
// Backwards-compatible with v1 rigs lacking .part-forearm-*, .part-hair-back, or .part-pupils.
(function (global) {
  "use strict";

  function hasEl(mountSel, subSel) {
    return Boolean(document.querySelector(mountSel + " " + subSel));
  }

  /**
   * Ensures a late-entering character stays completely hidden at t=0 until `at`.
   */
  function hideUntil(tl, mountSel, at, fromX, fromY) {
    const rigSel = mountSel + " .rig-root";
    if (!document.querySelector(rigSel)) return;
    if (at > 0.001) {
      gsap.set(rigSel, { opacity: 0, x: fromX || 0, y: fromY || 0 });
    }
  }

  /**
   * Clean, calm entrance synced to narration timestamp `at`.
   * Guarantees opacity: 0 from t=0 until `at` whenever at > 0.
   */
  function reveal(tl, mountSel, at, opts) {
    const o = opts || {};
    const rigSel = mountSel + " .rig-root";
    if (!document.querySelector(rigSel)) return;
    const fromX = o.fromX || 0;
    const fromY = o.fromY || 0;
    const duration = o.duration || 0.8;
    const ease = o.ease || "power3.out";

    if (at > 0.001) {
      gsap.set(rigSel, { opacity: 0, x: fromX, y: fromY });
    }
    tl.fromTo(
      rigSel,
      { opacity: 0, x: fromX, y: fromY },
      {
        opacity: 1,
        x: 0,
        y: 0,
        duration: duration,
        ease: ease,
        immediateRender: !(at > 0.001),
        overwrite: "auto"
      },
      at
    );
  }

  /**
   * Subtle, dignified living stillness: calm breathing, gentle gaze shift,
   * soft sabai/hair breeze, forearm relaxation, and natural periodic blinks.
   */
  function idleLife(tl, mountSel, start, end, opts) {
    const o = opts || {};
    const phase = o.phase || 0;
    const amp = o.amp !== undefined ? o.amp : 0.72;
    const step = o.step || 2.5;
    const span = end - start;
    if (span <= 0.4) return;

    const torsoSel = mountSel + " .part-torso";
    const headSel = mountSel + " .part-head";
    const armLSel = mountSel + " .part-arm-l";
    const armRSel = mountSel + " .part-arm-r";
    const forearmLSel = mountSel + " .part-forearm-l";
    const forearmRSel = mountSel + " .part-forearm-r";
    const sabaiSel = mountSel + " .part-sabai-tail";
    const hairSel = mountSel + " .part-hair-back";
    const eyesSel = mountSel + " .part-eyes";
    const blinkSel = mountSel + " .part-eyes-blink";

    const hasTorso = hasEl(mountSel, ".part-torso");
    const hasHead = hasEl(mountSel, ".part-head");
    const hasArmL = hasEl(mountSel, ".part-arm-l");
    const hasArmR = hasEl(mountSel, ".part-arm-r");
    const hasForearmL = hasEl(mountSel, ".part-forearm-l");
    const hasForearmR = hasEl(mountSel, ".part-forearm-r");
    const hasSabai = hasEl(mountSel, ".part-sabai-tail");
    const hasHair = hasEl(mountSel, ".part-hair-back");
    const hasBlink = hasEl(mountSel, ".part-eyes-blink") && hasEl(mountSel, ".part-eyes");

    let t = start + (phase % 0.6);
    if (t >= end - 0.25) return;
    let beat = 0;

    const firstDur = Math.min(step * 0.6, Math.max(0.2, end - t));
    if (hasTorso) {
      tl.fromTo(
        torsoSel,
        { y: 0, svgOrigin: "160 320" },
        { y: -1.6 * amp, duration: firstDur, ease: "sine.inOut", immediateRender: false, overwrite: "auto" },
        t
      );
    }
    if (hasHead) {
      tl.fromTo(
        headSel,
        { rotation: -0.9 * amp, svgOrigin: "160 185" },
        { rotation: 1.6 * amp, duration: Math.min(step * 0.7, Math.max(0.2, end - t)), ease: "sine.inOut", immediateRender: false, overwrite: "auto" },
        Math.min(end - 0.1, t + 0.08)
      );
    }
    if (hasArmL && !o.lockArmL) {
      tl.fromTo(
        armLSel,
        { rotation: -1.2 * amp, svgOrigin: "118 220" },
        { rotation: 2.5 * amp, duration: Math.min(step * 0.75, Math.max(0.2, end - t)), ease: "sine.inOut", immediateRender: false, overwrite: "auto" },
        Math.min(end - 0.1, t + 0.12)
      );
    }
    if (hasArmR && !o.lockArmR) {
      tl.fromTo(
        armRSel,
        { rotation: 1.2 * amp, svgOrigin: "202 220" },
        { rotation: -2.5 * amp, duration: Math.min(step * 0.75, Math.max(0.2, end - t)), ease: "sine.inOut", immediateRender: false, overwrite: "auto" },
        Math.min(end - 0.1, t + 0.18)
      );
    }
    if (hasForearmL && !o.lockArmL) {
      tl.fromTo(
        forearmLSel,
        { rotation: -1.5 * amp, svgOrigin: "104 256" },
        { rotation: 2.2 * amp, duration: Math.min(step * 0.8, Math.max(0.2, end - t)), ease: "sine.inOut", immediateRender: false, overwrite: "auto" },
        Math.min(end - 0.1, t + 0.16)
      );
    }
    if (hasForearmR && !o.lockArmR) {
      tl.fromTo(
        forearmRSel,
        { rotation: 1.5 * amp, svgOrigin: "216 256" },
        { rotation: -2.2 * amp, duration: Math.min(step * 0.8, Math.max(0.2, end - t)), ease: "sine.inOut", immediateRender: false, overwrite: "auto" },
        Math.min(end - 0.1, t + 0.2)
      );
    }
    if (hasSabai) {
      tl.fromTo(
        sabaiSel,
        { rotation: -1.5 * amp, svgOrigin: "126 212" },
        { rotation: 3.5 * amp, duration: Math.min(step * 0.85, Math.max(0.2, end - t)), ease: "sine.inOut", immediateRender: false, overwrite: "auto" },
        Math.min(end - 0.1, t + 0.1)
      );
    }
    if (hasHair) {
      tl.fromTo(
        hairSel,
        { rotation: -1.2 * amp, svgOrigin: "160 150" },
        { rotation: 2.2 * amp, duration: Math.min(step * 0.9, Math.max(0.2, end - t)), ease: "sine.inOut", immediateRender: false, overwrite: "auto" },
        Math.min(end - 0.1, t + 0.14)
      );
    }

    t += step * 0.8;
    while (t < end - 0.45) {
      beat += 1;
      const dir = beat % 2 === 1 ? -1 : 1;
      const d = Math.min(step, end - t - 0.05);
      if (d < 0.3) break;

      if (hasTorso) {
        tl.to(torsoSel, { y: dir > 0 ? -1.6 * amp : 0.4, duration: d, ease: "sine.inOut", overwrite: "auto" }, t);
      }
      if (hasHead) {
        tl.to(headSel, { rotation: dir * 1.6 * amp, duration: d, ease: "sine.inOut", overwrite: "auto" }, Math.min(end - 0.1, t + 0.08));
      }
      if (hasArmL && !o.lockArmL) {
        tl.to(armLSel, { rotation: -dir * 2.5 * amp, duration: d, ease: "sine.inOut", overwrite: "auto" }, Math.min(end - 0.1, t + 0.12));
      }
      if (hasArmR && !o.lockArmR) {
        tl.to(armRSel, { rotation: dir * 2.5 * amp, duration: d, ease: "sine.inOut", overwrite: "auto" }, Math.min(end - 0.1, t + 0.16));
      }
      if (hasForearmL && !o.lockArmL) {
        tl.to(forearmLSel, { rotation: -dir * 2.2 * amp, duration: d, ease: "sine.inOut", overwrite: "auto" }, Math.min(end - 0.1, t + 0.16));
      }
      if (hasForearmR && !o.lockArmR) {
        tl.to(forearmRSel, { rotation: dir * 2.2 * amp, duration: d, ease: "sine.inOut", overwrite: "auto" }, Math.min(end - 0.1, t + 0.2));
      }
      if (hasSabai) {
        tl.to(sabaiSel, { rotation: dir * 3.5 * amp, duration: d, ease: "sine.inOut", overwrite: "auto" }, Math.min(end - 0.1, t + 0.1));
      }
      if (hasHair) {
        tl.to(hairSel, { rotation: dir * 2.2 * amp, duration: d, ease: "sine.inOut", overwrite: "auto" }, Math.min(end - 0.1, t + 0.14));
      }

      // Natural eye blink roughly every ~4.4s
      if (hasBlink && !o.noBlink && beat % 2 === 1 && t + 0.25 < end) {
        tl.to(eyesSel, { opacity: 0, duration: 0.04, overwrite: "auto" }, t + 0.08);
        tl.to(blinkSel, { opacity: 1, duration: 0.04, overwrite: "auto" }, t + 0.08);
        tl.to(eyesSel, { opacity: 1, duration: 0.04, overwrite: "auto" }, t + 0.22);
        tl.to(blinkSel, { opacity: 0, duration: 0.04, overwrite: "auto" }, t + 0.22);
      }

      t += step;
    }
  }

  /**
   * Grounded, natural locomotion: horizontal travel, subtle step rise, alternating leg strides,
   * natural opposing arm swing, and smooth grounded settle.
   */
  function walkCycle(tl, mountSel, start, end, fromX, toX, opts) {
    const o = opts || {};
    const dur = end - start;
    if (dur <= 0.25) return;

    const rigSel = mountSel + " .rig-root";
    const legLSel = mountSel + " .part-leg-l";
    const legRSel = mountSel + " .part-leg-r";
    const armLSel = mountSel + " .part-arm-l";
    const armRSel = mountSel + " .part-arm-r";
    const forearmLSel = mountSel + " .part-forearm-l";
    const forearmRSel = mountSel + " .part-forearm-r";
    const torsoSel = mountSel + " .part-torso";
    const headSel = mountSel + " .part-head";
    const hairSel = mountSel + " .part-hair-back";

    const hasLegs = hasEl(mountSel, ".part-leg-l") && hasEl(mountSel, ".part-leg-r");
    const hasArmL = hasEl(mountSel, ".part-arm-l");
    const hasArmR = hasEl(mountSel, ".part-arm-r");
    const hasForearmL = hasEl(mountSel, ".part-forearm-l");
    const hasForearmR = hasEl(mountSel, ".part-forearm-r");
    const hasTorso = hasEl(mountSel, ".part-torso");
    const hasHead = hasEl(mountSel, ".part-head");
    const hasHair = hasEl(mountSel, ".part-hair-back");

    const steps = Math.max(2, Math.round(dur / (o.stepDur || 0.56)));
    const travelDur = Math.max(0.2, dur - 0.16);
    const stepDur = travelDur / steps;
    const legAmp = o.legAmp !== undefined ? o.legAmp : 12;
    const armAmp = o.armAmp !== undefined ? o.armAmp : 13;
    const bounce = o.bounce !== undefined ? o.bounce : 2.2;
    const lean = o.waddle ? 3.5 : 1.5;

    if (o.fadeIn) {
      if (start > 0.001) {
        gsap.set(rigSel, { opacity: 0, x: fromX, y: 0 });
      }
      tl.fromTo(
        rigSel,
        { opacity: 0 },
        {
          opacity: 1,
          duration: Math.min(0.55, travelDur * 0.55),
          ease: "power2.out",
          immediateRender: !(start > 0.001),
          overwrite: "auto"
        },
        start
      );
    }

    tl.fromTo(
      rigSel,
      { x: fromX, y: 0, svgOrigin: "160 455" },
      {
        x: toX,
        duration: travelDur,
        ease: "power1.inOut",
        immediateRender: !(start > 0.001),
        overwrite: "auto"
      },
      start
    );

    for (let i = 0; i < steps; i++) {
      const t0 = start + i * stepDur;
      const dir = i % 2 === 0 ? 1 : -1;
      const half = stepDur * 0.5;

      tl.to(rigSel, { y: -bounce, duration: half, ease: "sine.out", overwrite: "auto" }, t0);
      tl.to(rigSel, { y: 0, duration: half, ease: "sine.in", overwrite: "auto" }, t0 + half);

      if (hasLegs) {
        tl.to(legLSel, { rotation: dir * legAmp, svgOrigin: "144 345", duration: stepDur, ease: "sine.inOut", overwrite: "auto" }, t0);
        tl.to(legRSel, { rotation: -dir * legAmp, svgOrigin: "176 345", duration: stepDur, ease: "sine.inOut", overwrite: "auto" }, t0);
      }
      if (hasArmL && !o.lockArmL) {
        tl.to(armLSel, { rotation: -dir * armAmp, svgOrigin: "118 220", duration: stepDur, ease: "sine.inOut", overwrite: "auto" }, t0);
      }
      if (hasArmR && !o.lockArmR) {
        tl.to(armRSel, { rotation: dir * armAmp, svgOrigin: "202 220", duration: stepDur, ease: "sine.inOut", overwrite: "auto" }, t0);
      }
      if (hasForearmL && !o.lockArmL) {
        tl.to(forearmLSel, { rotation: dir > 0 ? 4 : -10, svgOrigin: "104 256", duration: stepDur, ease: "sine.inOut", overwrite: "auto" }, t0);
      }
      if (hasForearmR && !o.lockArmR) {
        tl.to(forearmRSel, { rotation: dir > 0 ? 10 : -4, svgOrigin: "216 256", duration: stepDur, ease: "sine.inOut", overwrite: "auto" }, t0);
      }
      if (hasTorso) {
        tl.to(torsoSel, { rotation: dir * lean, svgOrigin: "160 320", duration: stepDur, ease: "sine.inOut", overwrite: "auto" }, t0);
      }
      if (hasHead) {
        tl.to(headSel, { rotation: -dir * 1.5, svgOrigin: "160 185", duration: stepDur, ease: "sine.inOut", overwrite: "auto" }, t0);
      }
      if (hasHair) {
        tl.to(hairSel, { rotation: -dir * 3.5, svgOrigin: "160 150", duration: stepDur, ease: "sine.inOut", overwrite: "auto" }, t0);
      }
    }

    const settleAt = end - 0.16;
    tl.to(rigSel, { y: 0, duration: 0.16, ease: "power2.out", overwrite: "auto" }, settleAt);
    if (hasLegs) {
      tl.to(legLSel, { rotation: 0, duration: 0.16, ease: "power2.out", overwrite: "auto" }, settleAt);
      tl.to(legRSel, { rotation: 0, duration: 0.16, ease: "power2.out", overwrite: "auto" }, settleAt);
    }
    if (hasArmL && !o.lockArmL) {
      tl.to(armLSel, { rotation: 0, duration: 0.16, ease: "power2.out", overwrite: "auto" }, settleAt);
    }
    if (hasArmR && !o.lockArmR) {
      tl.to(armRSel, { rotation: 0, duration: 0.16, ease: "power2.out", overwrite: "auto" }, settleAt);
    }
    if (hasForearmL && !o.lockArmL) {
      tl.to(forearmLSel, { rotation: 0, duration: 0.16, ease: "power2.out", overwrite: "auto" }, settleAt);
    }
    if (hasForearmR && !o.lockArmR) {
      tl.to(forearmRSel, { rotation: 0, duration: 0.16, ease: "power2.out", overwrite: "auto" }, settleAt);
    }
    if (hasTorso) {
      tl.to(torsoSel, { rotation: 0, duration: 0.16, ease: "power2.out", overwrite: "auto" }, settleAt);
    }
    if (hasHead) {
      tl.to(headSel, { rotation: 0, duration: 0.16, ease: "power2.out", overwrite: "auto" }, settleAt);
    }
    if (hasHair) {
      tl.to(hairSel, { rotation: 0, duration: 0.16, ease: "power2.out", overwrite: "auto" }, settleAt);
    }
  }

  /**
   * Calm contextual speaking / preaching / persuading beat.
   * Includes periodic eye blinks (~4.2s), secondary sabai/hair sway, and forearm bend when present.
   */
  function talkGesture(tl, mountSel, start, end, opts) {
    const o = opts || {};
    const step = o.step || 1.2;
    const armLSel = mountSel + " .part-arm-l";
    const armRSel = mountSel + " .part-arm-r";
    const forearmLSel = mountSel + " .part-forearm-l";
    const forearmRSel = mountSel + " .part-forearm-r";
    const headSel = mountSel + " .part-head";
    const torsoSel = mountSel + " .part-torso";
    const sabaiSel = mountSel + " .part-sabai-tail";
    const hairSel = mountSel + " .part-hair-back";
    const eyesSel = mountSel + " .part-eyes";
    const blinkSel = mountSel + " .part-eyes-blink";

    const hasArmL = hasEl(mountSel, ".part-arm-l");
    const hasArmR = hasEl(mountSel, ".part-arm-r");
    const hasForearmL = hasEl(mountSel, ".part-forearm-l");
    const hasForearmR = hasEl(mountSel, ".part-forearm-r");
    const hasHead = hasEl(mountSel, ".part-head");
    const hasTorso = hasEl(mountSel, ".part-torso");
    const hasSabai = hasEl(mountSel, ".part-sabai-tail");
    const hasHair = hasEl(mountSel, ".part-hair-back");
    const hasBlink = hasEl(mountSel, ".part-eyes-blink") && hasEl(mountSel, ".part-eyes");

    let t = start;
    let i = 0;
    let nextBlink = start + 2.1;

    while (t < end - 0.35) {
      i += 1;
      const d = Math.min(step, end - t);
      const side = i % 2 === 0 ? 1 : -1;
      if (hasArmL && !o.lockArmL) {
        tl.to(armLSel, { rotation: side > 0 ? 12 : 4, svgOrigin: "118 220", duration: d, ease: "sine.inOut", overwrite: "auto" }, t);
      }
      if (hasArmR && !o.lockArmR) {
        tl.to(armRSel, { rotation: side < 0 ? -14 : -5, svgOrigin: "202 220", duration: d, ease: "sine.inOut", overwrite: "auto" }, t);
      }
      if (hasForearmL && !o.lockArmL) {
        tl.to(forearmLSel, { rotation: side > 0 ? -14 : -4, svgOrigin: "104 256", duration: d, ease: "sine.inOut", overwrite: "auto" }, Math.min(end - 0.1, t + 0.08));
      }
      if (hasForearmR && !o.lockArmR) {
        tl.to(forearmRSel, { rotation: side < 0 ? 16 : 5, svgOrigin: "216 256", duration: d, ease: "sine.inOut", overwrite: "auto" }, Math.min(end - 0.1, t + 0.08));
      }
      if (hasHead) {
        tl.to(headSel, { rotation: side * 3, svgOrigin: "160 185", duration: d, ease: "sine.inOut", overwrite: "auto" }, t);
      }
      if (hasTorso) {
        tl.to(torsoSel, { rotation: side * 1.2, y: i % 2 === 0 ? -1 : 0, svgOrigin: "160 320", duration: d, ease: "sine.inOut", overwrite: "auto" }, t);
      }
      if (hasSabai) {
        tl.to(sabaiSel, { rotation: side * 3.2, svgOrigin: "126 212", duration: d, ease: "sine.inOut", overwrite: "auto" }, Math.min(end - 0.1, t + 0.1));
      }
      if (hasHair) {
        tl.to(hairSel, { rotation: -side * 2.4, svgOrigin: "160 150", duration: d, ease: "sine.inOut", overwrite: "auto" }, Math.min(end - 0.1, t + 0.12));
      }

      // Periodic eye blink roughly every ~4.2s
      if (hasBlink && !o.noBlink && t >= nextBlink && t + 0.25 < end) {
        tl.to(eyesSel, { opacity: 0, duration: 0.04, overwrite: "auto" }, t + 0.06);
        tl.to(blinkSel, { opacity: 1, duration: 0.04, overwrite: "auto" }, t + 0.06);
        tl.to(eyesSel, { opacity: 1, duration: 0.04, overwrite: "auto" }, t + 0.20);
        tl.to(blinkSel, { opacity: 0, duration: 0.04, overwrite: "auto" }, t + 0.20);
        nextBlink = t + 4.2;
      }

      t += step;
    }
  }

  /**
   * Dignified classical storytelling beat (12 action types with optional forearm articulation).
   * Types: slash, thrust, point, shock-take, laugh-bounce, bow, stagger, celebrate, wai, recoil, sob, whisper.
   */
  function actionBeat(tl, mountSel, at, type) {
    const rigSel = mountSel + " .rig-root";
    const armLSel = mountSel + " .part-arm-l";
    const armRSel = mountSel + " .part-arm-r";
    const forearmLSel = mountSel + " .part-forearm-l";
    const forearmRSel = mountSel + " .part-forearm-r";
    const torsoSel = mountSel + " .part-torso";
    const headSel = mountSel + " .part-head";

    const hasArmL = hasEl(mountSel, ".part-arm-l");
    const hasArmR = hasEl(mountSel, ".part-arm-r");
    const hasForearmL = hasEl(mountSel, ".part-forearm-l");
    const hasForearmR = hasEl(mountSel, ".part-forearm-r");
    const hasTorso = hasEl(mountSel, ".part-torso");
    const hasHead = hasEl(mountSel, ".part-head");

    if (type === "slash" || type === "thrust") {
      if (hasArmR) tl.to(armRSel, { rotation: 16, svgOrigin: "202 220", duration: 0.18, ease: "power2.out", overwrite: "auto" }, at);
      if (hasForearmR) tl.to(forearmRSel, { rotation: 22, svgOrigin: "216 256", duration: 0.18, ease: "power2.out", overwrite: "auto" }, at);
      if (hasTorso) tl.to(torsoSel, { rotation: -3, svgOrigin: "160 320", duration: 0.18, ease: "power2.out", overwrite: "auto" }, at);
      if (hasArmR) tl.to(armRSel, { rotation: -58, svgOrigin: "202 220", duration: 0.24, ease: "power3.out", overwrite: "auto" }, at + 0.18);
      if (hasForearmR) tl.to(forearmRSel, { rotation: type === "thrust" ? -12 : -26, svgOrigin: "216 256", duration: 0.24, ease: "power3.out", overwrite: "auto" }, at + 0.18);
      if (hasTorso) tl.to(torsoSel, { rotation: 3, svgOrigin: "160 320", duration: 0.24, ease: "power2.out", overwrite: "auto" }, at + 0.18);
      tl.to(rigSel, { x: type === "thrust" ? 16 : 10, duration: 0.24, ease: "power2.out", overwrite: "auto" }, at + 0.18);
      if (hasArmR) tl.to(armRSel, { rotation: -18, duration: 0.45, ease: "power2.out", overwrite: "auto" }, at + 0.44);
      if (hasForearmR) tl.to(forearmRSel, { rotation: 0, duration: 0.45, ease: "power2.out", overwrite: "auto" }, at + 0.44);
      if (hasTorso) tl.to(torsoSel, { rotation: 0, duration: 0.45, ease: "power2.out", overwrite: "auto" }, at + 0.44);
    } else if (type === "point") {
      if (hasArmR) tl.to(armRSel, { rotation: -52, svgOrigin: "202 220", duration: 0.42, ease: "power2.out", overwrite: "auto" }, at);
      if (hasForearmR) tl.to(forearmRSel, { rotation: -10, svgOrigin: "216 256", duration: 0.42, ease: "power2.out", overwrite: "auto" }, at);
      if (hasHead) tl.to(headSel, { rotation: 4, svgOrigin: "160 185", duration: 0.42, ease: "power2.out", overwrite: "auto" }, at);
      if (hasTorso) tl.to(torsoSel, { rotation: 3, svgOrigin: "160 320", duration: 0.42, ease: "power2.out", overwrite: "auto" }, at);
    } else if (type === "shock-take") {
      tl.to(rigSel, { y: -6, svgOrigin: "160 455", duration: 0.16, ease: "power2.out", overwrite: "auto" }, at);
      if (hasArmL) tl.to(armLSel, { rotation: 24, svgOrigin: "118 220", duration: 0.16, ease: "power2.out", overwrite: "auto" }, at);
      if (hasArmR) tl.to(armRSel, { rotation: -24, svgOrigin: "202 220", duration: 0.16, ease: "power2.out", overwrite: "auto" }, at);
      if (hasForearmL) tl.to(forearmLSel, { rotation: -28, svgOrigin: "104 256", duration: 0.16, ease: "power2.out", overwrite: "auto" }, at);
      if (hasForearmR) tl.to(forearmRSel, { rotation: 28, svgOrigin: "216 256", duration: 0.16, ease: "power2.out", overwrite: "auto" }, at);
      tl.to(rigSel, { y: 3, duration: 0.2, ease: "power2.in", overwrite: "auto" }, at + 0.16);
      tl.to(rigSel, { y: 0, duration: 0.35, ease: "power2.out", overwrite: "auto" }, at + 0.36);
      if (hasArmL) tl.to(armLSel, { rotation: 4, duration: 0.4, ease: "power2.out", overwrite: "auto" }, at + 0.36);
      if (hasArmR) tl.to(armRSel, { rotation: -4, duration: 0.4, ease: "power2.out", overwrite: "auto" }, at + 0.36);
      if (hasForearmL) tl.to(forearmLSel, { rotation: -6, duration: 0.4, ease: "power2.out", overwrite: "auto" }, at + 0.36);
      if (hasForearmR) tl.to(forearmRSel, { rotation: 6, duration: 0.4, ease: "power2.out", overwrite: "auto" }, at + 0.36);
    } else if (type === "laugh-bounce") {
      tl.to(rigSel, { y: -1.5, svgOrigin: "160 455", duration: 0.22, ease: "sine.out", overwrite: "auto" }, at);
      if (hasHead) tl.to(headSel, { rotation: -5, svgOrigin: "160 185", duration: 0.22, ease: "sine.out", overwrite: "auto" }, at);
      if (hasForearmL) tl.to(forearmLSel, { rotation: -16, svgOrigin: "104 256", duration: 0.22, ease: "sine.out", overwrite: "auto" }, at);
      if (hasForearmR) tl.to(forearmRSel, { rotation: 16, svgOrigin: "216 256", duration: 0.22, ease: "sine.out", overwrite: "auto" }, at);
      tl.to(rigSel, { y: 0, duration: 0.22, ease: "sine.in", overwrite: "auto" }, at + 0.22);
      tl.to(rigSel, { y: -1, duration: 0.22, ease: "sine.out", overwrite: "auto" }, at + 0.44);
      tl.to(rigSel, { y: 0, duration: 0.25, ease: "sine.out", overwrite: "auto" }, at + 0.66);
      if (hasHead) tl.to(headSel, { rotation: 0, duration: 0.3, ease: "power2.out", overwrite: "auto" }, at + 0.66);
      if (hasForearmL) tl.to(forearmLSel, { rotation: 0, duration: 0.3, ease: "power2.out", overwrite: "auto" }, at + 0.66);
      if (hasForearmR) tl.to(forearmRSel, { rotation: 0, duration: 0.3, ease: "power2.out", overwrite: "auto" }, at + 0.66);
    } else if (type === "bow") {
      if (hasTorso) tl.to(torsoSel, { rotation: 12, svgOrigin: "160 320", duration: 0.6, ease: "power2.inOut", overwrite: "auto" }, at);
      if (hasHead) tl.to(headSel, { rotation: 6, svgOrigin: "160 185", duration: 0.6, ease: "power2.inOut", overwrite: "auto" }, at);
      if (hasArmL) tl.to(armLSel, { rotation: 8, svgOrigin: "118 220", duration: 0.6, ease: "power2.inOut", overwrite: "auto" }, at);
      if (hasArmR) tl.to(armRSel, { rotation: -8, svgOrigin: "202 220", duration: 0.6, ease: "power2.inOut", overwrite: "auto" }, at);
      if (hasForearmL) tl.to(forearmLSel, { rotation: -18, svgOrigin: "104 256", duration: 0.6, ease: "power2.inOut", overwrite: "auto" }, at);
      if (hasForearmR) tl.to(forearmRSel, { rotation: 18, svgOrigin: "216 256", duration: 0.6, ease: "power2.inOut", overwrite: "auto" }, at);
    } else if (type === "stagger") {
      tl.to(rigSel, { x: 34, rotation: 6, svgOrigin: "160 455", duration: 0.35, ease: "power2.out", overwrite: "auto" }, at);
      if (hasArmL) tl.to(armLSel, { rotation: 32, svgOrigin: "118 220", duration: 0.35, ease: "power2.out", overwrite: "auto" }, at);
      if (hasForearmL) tl.to(forearmLSel, { rotation: -24, svgOrigin: "104 256", duration: 0.35, ease: "power2.out", overwrite: "auto" }, at);
      if (hasHead) tl.to(headSel, { rotation: -8, svgOrigin: "160 185", duration: 0.35, ease: "power2.out", overwrite: "auto" }, at);
      tl.to(rigSel, { x: 26, rotation: 3, duration: 0.45, ease: "power2.out", overwrite: "auto" }, at + 0.38);
    } else if (type === "celebrate") {
      tl.to(rigSel, { y: -1.5, svgOrigin: "160 455", duration: 0.3, ease: "sine.out", overwrite: "auto" }, at);
      if (hasArmL) tl.to(armLSel, { rotation: 22, svgOrigin: "118 220", duration: 0.35, ease: "power2.out", overwrite: "auto" }, at);
      if (hasArmR) tl.to(armRSel, { rotation: -22, svgOrigin: "202 220", duration: 0.35, ease: "power2.out", overwrite: "auto" }, at);
      if (hasForearmL) tl.to(forearmLSel, { rotation: -20, svgOrigin: "104 256", duration: 0.35, ease: "power2.out", overwrite: "auto" }, at);
      if (hasForearmR) tl.to(forearmRSel, { rotation: 20, svgOrigin: "216 256", duration: 0.35, ease: "power2.out", overwrite: "auto" }, at);
      tl.to(rigSel, { y: 0, duration: 0.35, ease: "power2.out", overwrite: "auto" }, at + 0.3);
      if (hasArmL) tl.to(armLSel, { rotation: 6, duration: 0.45, ease: "power2.out", overwrite: "auto" }, at + 0.7);
      if (hasArmR) tl.to(armRSel, { rotation: -6, duration: 0.45, ease: "power2.out", overwrite: "auto" }, at + 0.7);
      if (hasForearmL) tl.to(forearmLSel, { rotation: -4, duration: 0.45, ease: "power2.out", overwrite: "auto" }, at + 0.7);
      if (hasForearmR) tl.to(forearmRSel, { rotation: 4, duration: 0.45, ease: "power2.out", overwrite: "auto" }, at + 0.7);
    } else if (type === "wai") {
      if (hasTorso) tl.to(torsoSel, { rotation: 5, svgOrigin: "160 320", duration: 0.45, ease: "power2.inOut", overwrite: "auto" }, at);
      if (hasHead) tl.to(headSel, { rotation: 7, svgOrigin: "160 185", duration: 0.45, ease: "power2.inOut", overwrite: "auto" }, at);
      if (hasArmL) tl.to(armLSel, { rotation: -14, svgOrigin: "118 220", duration: 0.45, ease: "power2.inOut", overwrite: "auto" }, at);
      if (hasArmR) tl.to(armRSel, { rotation: 14, svgOrigin: "202 220", duration: 0.45, ease: "power2.inOut", overwrite: "auto" }, at);
      if (hasForearmL) tl.to(forearmLSel, { rotation: -42, svgOrigin: "104 256", duration: 0.45, ease: "power2.inOut", overwrite: "auto" }, at);
      if (hasForearmR) tl.to(forearmRSel, { rotation: 42, svgOrigin: "216 256", duration: 0.45, ease: "power2.inOut", overwrite: "auto" }, at);
      if (hasTorso) tl.to(torsoSel, { rotation: 2, duration: 0.55, ease: "sine.inOut", overwrite: "auto" }, at + 0.9);
      if (hasHead) tl.to(headSel, { rotation: 2, duration: 0.55, ease: "sine.inOut", overwrite: "auto" }, at + 0.9);
    } else if (type === "recoil") {
      tl.to(rigSel, { x: -24, y: -3, svgOrigin: "160 455", duration: 0.22, ease: "power3.out", overwrite: "auto" }, at);
      if (hasTorso) tl.to(torsoSel, { rotation: -8, svgOrigin: "160 320", duration: 0.22, ease: "power3.out", overwrite: "auto" }, at);
      if (hasHead) tl.to(headSel, { rotation: -6, svgOrigin: "160 185", duration: 0.22, ease: "power2.out", overwrite: "auto" }, at);
      if (hasArmL) tl.to(armLSel, { rotation: 26, svgOrigin: "118 220", duration: 0.22, ease: "power2.out", overwrite: "auto" }, at);
      if (hasArmR) tl.to(armRSel, { rotation: -26, svgOrigin: "202 220", duration: 0.22, ease: "power2.out", overwrite: "auto" }, at);
      if (hasForearmL) tl.to(forearmLSel, { rotation: -34, svgOrigin: "104 256", duration: 0.22, ease: "power2.out", overwrite: "auto" }, at);
      if (hasForearmR) tl.to(forearmRSel, { rotation: 34, svgOrigin: "216 256", duration: 0.22, ease: "power2.out", overwrite: "auto" }, at);
      tl.to(rigSel, { x: -12, y: 0, duration: 0.48, ease: "power2.out", overwrite: "auto" }, at + 0.26);
      if (hasTorso) tl.to(torsoSel, { rotation: -2, duration: 0.48, ease: "power2.out", overwrite: "auto" }, at + 0.26);
      if (hasHead) tl.to(headSel, { rotation: 0, duration: 0.48, ease: "power2.out", overwrite: "auto" }, at + 0.26);
    } else if (type === "sob") {
      if (hasTorso) tl.to(torsoSel, { rotation: 7, y: 4, svgOrigin: "160 320", duration: 0.35, ease: "sine.inOut", overwrite: "auto" }, at);
      if (hasHead) tl.to(headSel, { rotation: 9, svgOrigin: "160 185", duration: 0.35, ease: "sine.inOut", overwrite: "auto" }, at);
      if (hasArmL) tl.to(armLSel, { rotation: -12, svgOrigin: "118 220", duration: 0.35, ease: "sine.inOut", overwrite: "auto" }, at);
      if (hasArmR) tl.to(armRSel, { rotation: 12, svgOrigin: "202 220", duration: 0.35, ease: "sine.inOut", overwrite: "auto" }, at);
      if (hasForearmL) tl.to(forearmLSel, { rotation: -48, svgOrigin: "104 256", duration: 0.35, ease: "sine.inOut", overwrite: "auto" }, at);
      if (hasForearmR) tl.to(forearmRSel, { rotation: 48, svgOrigin: "216 256", duration: 0.35, ease: "sine.inOut", overwrite: "auto" }, at);
      if (hasTorso) {
        tl.to(torsoSel, { y: 1, duration: 0.22, ease: "sine.out", overwrite: "auto" }, at + 0.38);
        tl.to(torsoSel, { y: 5, duration: 0.26, ease: "sine.in", overwrite: "auto" }, at + 0.60);
        tl.to(torsoSel, { y: 2, duration: 0.22, ease: "sine.out", overwrite: "auto" }, at + 0.86);
        tl.to(torsoSel, { y: 4, duration: 0.26, ease: "sine.in", overwrite: "auto" }, at + 1.08);
      }
    } else if (type === "whisper") {
      if (hasTorso) tl.to(torsoSel, { rotation: 7, svgOrigin: "160 320", duration: 0.4, ease: "power2.out", overwrite: "auto" }, at);
      if (hasHead) tl.to(headSel, { rotation: 5, svgOrigin: "160 185", duration: 0.4, ease: "power2.out", overwrite: "auto" }, at);
      if (hasArmR) tl.to(armRSel, { rotation: -26, svgOrigin: "202 220", duration: 0.4, ease: "power2.out", overwrite: "auto" }, at);
      if (hasForearmR) tl.to(forearmRSel, { rotation: 44, svgOrigin: "216 256", duration: 0.4, ease: "power2.out", overwrite: "auto" }, at);
      if (hasTorso) tl.to(torsoSel, { rotation: 4, duration: 0.55, ease: "sine.inOut", overwrite: "auto" }, at + 0.9);
      if (hasArmR) tl.to(armRSel, { rotation: -10, duration: 0.55, ease: "sine.inOut", overwrite: "auto" }, at + 0.9);
      if (hasForearmR) tl.to(forearmRSel, { rotation: 16, duration: 0.55, ease: "sine.inOut", overwrite: "auto" }, at + 0.9);
    }
  }

  /**
   * Shifts .part-pupils deterministically in rig coordinates ("left"|"right"|"center"|"up"|"down").
   * Safe no-op on v1 rigs without .part-pupils.
   */
  function applyGaze(tl, mountSel, at, dir) {
    const pupilsSel = mountSel + " .part-pupils";
    if (!hasEl(mountSel, ".part-pupils")) return;
    let gx = 0, gy = 0;
    if (dir === "left") gx = -2.5;
    else if (dir === "right") gx = 2.5;
    else if (dir === "up") gy = -1.8;
    else if (dir === "down") gy = 1.8;
    tl.to(pupilsSel, { x: gx, y: gy, duration: 0.24, ease: "power2.out", overwrite: "auto" }, at);
  }

  /**
   * Static/specialized poses: "sit", "sleep" (closed .part-eyes-blink), and "run" (fast walkCycle).
   */
  function setPoseStatic(tl, mountSel, pose, at, end, opts) {
    const o = opts || {};
    const rigSel = mountSel + " .rig-root";
    if (!document.querySelector(rigSel)) return;

    if (pose === "sit") {
      const legLSel = mountSel + " .part-leg-l";
      const legRSel = mountSel + " .part-leg-r";
      const forearmLSel = mountSel + " .part-forearm-l";
      const forearmRSel = mountSel + " .part-forearm-r";
      tl.fromTo(rigSel, { y: 0 }, { y: 48, duration: 0.45, ease: "power2.inOut", immediateRender: false, overwrite: "auto" }, at);
      if (hasEl(mountSel, ".part-leg-l")) {
        tl.to(legLSel, { rotation: 16, svgOrigin: "144 345", duration: 0.45, ease: "power2.inOut", overwrite: "auto" }, at);
      }
      if (hasEl(mountSel, ".part-leg-r")) {
        tl.to(legRSel, { rotation: -16, svgOrigin: "176 345", duration: 0.45, ease: "power2.inOut", overwrite: "auto" }, at);
      }
      if (hasEl(mountSel, ".part-forearm-l")) {
        tl.to(forearmLSel, { rotation: -18, svgOrigin: "104 256", duration: 0.45, ease: "power2.inOut", overwrite: "auto" }, at);
      }
      if (hasEl(mountSel, ".part-forearm-r")) {
        tl.to(forearmRSel, { rotation: 18, svgOrigin: "216 256", duration: 0.45, ease: "power2.inOut", overwrite: "auto" }, at);
      }
      if (end - at > 0.9) {
        idleLife(tl, mountSel, at + 0.48, end, { phase: o.phase || 0, amp: 0.65 });
      }
    } else if (pose === "sleep") {
      const headSel = mountSel + " .part-head";
      const eyesSel = mountSel + " .part-eyes";
      const blinkSel = mountSel + " .part-eyes-blink";
      tl.fromTo(rigSel, { y: 0 }, { y: 34, duration: 0.4, ease: "power2.inOut", immediateRender: false, overwrite: "auto" }, at);
      if (hasEl(mountSel, ".part-head")) {
        tl.to(headSel, { rotation: 10, svgOrigin: "160 185", duration: 0.45, ease: "sine.inOut", overwrite: "auto" }, at);
      }
      if (hasEl(mountSel, ".part-eyes")) {
        tl.set(eyesSel, { opacity: 0 }, at);
      }
      if (hasEl(mountSel, ".part-eyes-blink")) {
        tl.set(blinkSel, { opacity: 1 }, at);
      }
      if (end - at > 0.8) {
        idleLife(tl, mountSel, at + 0.45, end, { phase: o.phase || 0, amp: 0.5, step: 3.0, noBlink: true });
      }
    } else if (pose === "run") {
      const fromX = o.fromX !== undefined ? o.fromX : 0;
      const toX = o.toX !== undefined ? o.toX : 0;
      walkCycle(tl, mountSel, at, end, fromX, toX, Object.assign({
        stepDur: 0.30,
        legAmp: 18,
        armAmp: 22,
        bounce: 6
      }, o));
    }
  }

  global.AnimHelpers = {
    hideUntil: hideUntil,
    reveal: reveal,
    idleLife: idleLife,
    walkCycle: walkCycle,
    talkGesture: talkGesture,
    actionBeat: actionBeat,
    applyGaze: applyGaze,
    setPoseStatic: setPoseStatic
  };
})(typeof window !== "undefined" ? window : globalThis);
