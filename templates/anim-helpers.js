// Deterministic, lint-safe Calm Contextual Character Choreography Engine
// Targets scoped mount selectors (e.g. "#s3-plai-mount") using finite tl.fromTo / tl.to / tl.set segments.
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
   * soft sabai breeze, and natural periodic blinks (no rubber scaling or arm flapping).
   */
  function idleLife(tl, mountSel, start, end, opts) {
    const o = opts || {};
    const phase = o.phase || 0;
    const amp = o.amp !== undefined ? o.amp : 0.8;
    const step = o.step || 2.2;
    const span = end - start;
    if (span <= 0.4) return;

    const torsoSel = mountSel + " .part-torso";
    const headSel = mountSel + " .part-head";
    const armLSel = mountSel + " .part-arm-l";
    const armRSel = mountSel + " .part-arm-r";
    const sabaiSel = mountSel + " .part-sabai-tail";
    const eyesSel = mountSel + " .part-eyes";
    const blinkSel = mountSel + " .part-eyes-blink";

    const hasTorso = hasEl(mountSel, ".part-torso");
    const hasHead = hasEl(mountSel, ".part-head");
    const hasArmL = hasEl(mountSel, ".part-arm-l");
    const hasArmR = hasEl(mountSel, ".part-arm-r");
    const hasSabai = hasEl(mountSel, ".part-sabai-tail");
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
    if (hasSabai) {
      tl.fromTo(
        sabaiSel,
        { rotation: -1.5 * amp, svgOrigin: "126 212" },
        { rotation: 3.5 * amp, duration: Math.min(step * 0.85, Math.max(0.2, end - t)), ease: "sine.inOut", immediateRender: false, overwrite: "auto" },
        Math.min(end - 0.1, t + 0.1)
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
      if (hasSabai) {
        tl.to(sabaiSel, { rotation: dir * 3.5 * amp, duration: d, ease: "sine.inOut", overwrite: "auto" }, Math.min(end - 0.1, t + 0.1));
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
   * natural opposing arm swing, and smooth grounded settle (no cartoon hopping or rubber scaling).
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
    const torsoSel = mountSel + " .part-torso";
    const headSel = mountSel + " .part-head";

    const hasLegs = hasEl(mountSel, ".part-leg-l") && hasEl(mountSel, ".part-leg-r");
    const hasArmL = hasEl(mountSel, ".part-arm-l");
    const hasArmR = hasEl(mountSel, ".part-arm-r");
    const hasTorso = hasEl(mountSel, ".part-torso");
    const hasHead = hasEl(mountSel, ".part-head");

    const steps = Math.max(2, Math.round(dur / (o.stepDur || 0.52)));
    const travelDur = Math.max(0.2, dur - 0.16);
    const stepDur = travelDur / steps;
    const legAmp = o.legAmp !== undefined ? o.legAmp : 12;
    const armAmp = o.armAmp !== undefined ? o.armAmp : 13;
    const bounce = o.bounce !== undefined ? o.bounce : 4;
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
      if (hasTorso) {
        tl.to(torsoSel, { rotation: dir * lean, svgOrigin: "160 320", duration: stepDur, ease: "sine.inOut", overwrite: "auto" }, t0);
      }
      if (hasHead) {
        tl.to(headSel, { rotation: -dir * 1.5, svgOrigin: "160 185", duration: stepDur, ease: "sine.inOut", overwrite: "auto" }, t0);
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
    if (hasTorso) {
      tl.to(torsoSel, { rotation: 0, duration: 0.16, ease: "power2.out", overwrite: "auto" }, settleAt);
    }
    if (hasHead) {
      tl.to(headSel, { rotation: 0, duration: 0.16, ease: "power2.out", overwrite: "auto" }, settleAt);
    }
  }

  /**
   * Calm contextual speaking / preaching / persuading beat.
   */
  function talkGesture(tl, mountSel, start, end, opts) {
    const o = opts || {};
    const step = o.step || 1.2;
    const armLSel = mountSel + " .part-arm-l";
    const armRSel = mountSel + " .part-arm-r";
    const headSel = mountSel + " .part-head";
    const torsoSel = mountSel + " .part-torso";

    const hasArmL = hasEl(mountSel, ".part-arm-l");
    const hasArmR = hasEl(mountSel, ".part-arm-r");
    const hasHead = hasEl(mountSel, ".part-head");
    const hasTorso = hasEl(mountSel, ".part-torso");

    let t = start;
    let i = 0;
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
      if (hasHead) {
        tl.to(headSel, { rotation: side * 3, svgOrigin: "160 185", duration: d, ease: "sine.inOut", overwrite: "auto" }, t);
      }
      if (hasTorso) {
        tl.to(torsoSel, { rotation: side * 1.2, y: i % 2 === 0 ? -1 : 0, svgOrigin: "160 320", duration: d, ease: "sine.inOut", overwrite: "auto" }, t);
      }
      t += step;
    }
  }

  /**
   * Dignified classical storytelling beat (subtle anticipation -> controlled action -> settle).
   */
  function actionBeat(tl, mountSel, at, type) {
    const rigSel = mountSel + " .rig-root";
    const armLSel = mountSel + " .part-arm-l";
    const armRSel = mountSel + " .part-arm-r";
    const torsoSel = mountSel + " .part-torso";
    const headSel = mountSel + " .part-head";

    if (type === "slash" || type === "thrust") {
      tl.to(armRSel, { rotation: 16, svgOrigin: "202 220", duration: 0.18, ease: "power2.out", overwrite: "auto" }, at);
      tl.to(torsoSel, { rotation: -3, svgOrigin: "160 320", duration: 0.18, ease: "power2.out", overwrite: "auto" }, at);
      tl.to(armRSel, { rotation: -58, svgOrigin: "202 220", duration: 0.24, ease: "power3.out", overwrite: "auto" }, at + 0.18);
      tl.to(torsoSel, { rotation: 3, svgOrigin: "160 320", duration: 0.24, ease: "power2.out", overwrite: "auto" }, at + 0.18);
      tl.to(rigSel, { x: type === "thrust" ? 16 : 10, duration: 0.24, ease: "power2.out", overwrite: "auto" }, at + 0.18);
      tl.to(armRSel, { rotation: -18, duration: 0.45, ease: "power2.out", overwrite: "auto" }, at + 0.44);
      tl.to(torsoSel, { rotation: 0, duration: 0.45, ease: "power2.out", overwrite: "auto" }, at + 0.44);
    } else if (type === "point") {
      tl.to(armRSel, { rotation: -52, svgOrigin: "202 220", duration: 0.42, ease: "power2.out", overwrite: "auto" }, at);
      tl.to(headSel, { rotation: 4, svgOrigin: "160 185", duration: 0.42, ease: "power2.out", overwrite: "auto" }, at);
      tl.to(torsoSel, { rotation: 3, svgOrigin: "160 320", duration: 0.42, ease: "power2.out", overwrite: "auto" }, at);
    } else if (type === "shock-take") {
      tl.to(rigSel, { y: -6, svgOrigin: "160 455", duration: 0.16, ease: "power2.out", overwrite: "auto" }, at);
      tl.to(armLSel, { rotation: 24, svgOrigin: "118 220", duration: 0.16, ease: "power2.out", overwrite: "auto" }, at);
      tl.to(armRSel, { rotation: -24, svgOrigin: "202 220", duration: 0.16, ease: "power2.out", overwrite: "auto" }, at);
      tl.to(rigSel, { y: 3, duration: 0.2, ease: "power2.in", overwrite: "auto" }, at + 0.16);
      tl.to(rigSel, { y: 0, duration: 0.35, ease: "power2.out", overwrite: "auto" }, at + 0.36);
      tl.to(armLSel, { rotation: 4, duration: 0.4, ease: "power2.out", overwrite: "auto" }, at + 0.36);
      tl.to(armRSel, { rotation: -4, duration: 0.4, ease: "power2.out", overwrite: "auto" }, at + 0.36);
    } else if (type === "laugh-bounce") {
      tl.to(rigSel, { y: -4, svgOrigin: "160 455", duration: 0.22, ease: "sine.out", overwrite: "auto" }, at);
      tl.to(headSel, { rotation: -5, svgOrigin: "160 185", duration: 0.22, ease: "sine.out", overwrite: "auto" }, at);
      tl.to(rigSel, { y: 0, duration: 0.22, ease: "sine.in", overwrite: "auto" }, at + 0.22);
      tl.to(rigSel, { y: -3, duration: 0.22, ease: "sine.out", overwrite: "auto" }, at + 0.44);
      tl.to(rigSel, { y: 0, duration: 0.25, ease: "sine.out", overwrite: "auto" }, at + 0.66);
      tl.to(headSel, { rotation: 0, duration: 0.3, ease: "power2.out", overwrite: "auto" }, at + 0.66);
    } else if (type === "bow") {
      tl.to(torsoSel, { rotation: 12, svgOrigin: "160 320", duration: 0.6, ease: "power2.inOut", overwrite: "auto" }, at);
      tl.to(headSel, { rotation: 6, svgOrigin: "160 185", duration: 0.6, ease: "power2.inOut", overwrite: "auto" }, at);
      tl.to(armLSel, { rotation: 8, svgOrigin: "118 220", duration: 0.6, ease: "power2.inOut", overwrite: "auto" }, at);
      tl.to(armRSel, { rotation: -8, svgOrigin: "202 220", duration: 0.6, ease: "power2.inOut", overwrite: "auto" }, at);
    } else if (type === "stagger") {
      tl.to(rigSel, { x: 34, rotation: 6, svgOrigin: "160 455", duration: 0.35, ease: "power2.out", overwrite: "auto" }, at);
      tl.to(armLSel, { rotation: 32, svgOrigin: "118 220", duration: 0.35, ease: "power2.out", overwrite: "auto" }, at);
      tl.to(headSel, { rotation: -8, svgOrigin: "160 185", duration: 0.35, ease: "power2.out", overwrite: "auto" }, at);
      tl.to(rigSel, { x: 26, rotation: 3, duration: 0.45, ease: "power2.out", overwrite: "auto" }, at + 0.38);
    } else if (type === "celebrate") {
      tl.to(rigSel, { y: -4, svgOrigin: "160 455", duration: 0.3, ease: "sine.out", overwrite: "auto" }, at);
      tl.to(armLSel, { rotation: 22, svgOrigin: "118 220", duration: 0.35, ease: "power2.out", overwrite: "auto" }, at);
      tl.to(armRSel, { rotation: -22, svgOrigin: "202 220", duration: 0.35, ease: "power2.out", overwrite: "auto" }, at);
      tl.to(rigSel, { y: 0, duration: 0.35, ease: "power2.out", overwrite: "auto" }, at + 0.3);
      tl.to(armLSel, { rotation: 6, duration: 0.45, ease: "power2.out", overwrite: "auto" }, at + 0.7);
      tl.to(armRSel, { rotation: -6, duration: 0.45, ease: "power2.out", overwrite: "auto" }, at + 0.7);
    }
  }

  global.AnimHelpers = {
    hideUntil: hideUntil,
    reveal: reveal,
    idleLife: idleLife,
    walkCycle: walkCycle,
    talkGesture: talkGesture,
    actionBeat: actionBeat
  };
})(typeof window !== "undefined" ? window : globalThis);
