// action-macros.js — HD-2D v3 Motion Choreography, SwapPose, 2D VFX Planes & Camera Presets
// Deterministic 100% (GSAP Nested Timelines + Zero requestAnimationFrame + Zero Math.random()).
// Safe to import in Node.js (for QA / unit tests) and in browser Three.js runtime.

export const ACTION_MACRO_NAMES = [
  "strike_clash",
  "throw_prop",
  "recoil_fall",
  "kneel_plead",
  "grab_prop",
  "pass_prop"
];

export const CAMERA_SHOT_PRESETS = [
  "over_shoulder",
  "dutch_tilt",
  "whip_pan",
  "insert_prop",
  "push_in",
  "wide_parallax"
];

export const DEFAULT_POSE_META = {
  idle:   { heightRatio: 1.0,  handAnchor: [0.68, 0.48], baselineY: 0.95 },
  talk:   { heightRatio: 1.0,  handAnchor: [0.70, 0.50], baselineY: 0.95 },
  action: { heightRatio: 1.0,  handAnchor: [0.84, 0.58], baselineY: 0.95 },
  kneel:  { heightRatio: 0.65, handAnchor: [0.66, 0.44], baselineY: 0.95 },
  react:  { heightRatio: 1.0,  handAnchor: [0.58, 0.52], baselineY: 0.95 },
  fallen: { heightRatio: 0.35, handAnchor: [0.74, 0.28], baselineY: 0.95 }
};

const FRAME_60 = 1 / 60;

function getGsap(opts = {}) {
  if (opts.gsap) return opts.gsap;
  if (typeof globalThis !== "undefined" && globalThis.gsap) return globalThis.gsap;
  return null;
}

/**
 * Create an isolated mutable proxy state for a character rig driven by GSAP nested timelines.
 */
export function createRigAnimState(basePose = "idle", poseMetaMap = {}) {
  const meta = poseMetaMap[basePose] || DEFAULT_POSE_META[basePose] || DEFAULT_POSE_META.idle;
  return {
    pose: basePose,
    dx: 0,
    dy: 0,
    dz: 0,
    scaleX: 1,
    scaleY: 1,
    rotZ: 0,
    bowDelta: 0,
    heightRatio: meta.heightRatio ?? 1.0,
    handAnchorX: meta.handAnchor?.[0] ?? 0.68,
    handAnchorY: meta.handAnchor?.[1] ?? 0.48
  };
}

/**
 * Resolve pose metadata with automatic fallback to "idle" if pose texture is missing.
 */
export function resolvePoseWithFallback(charRig, poseName) {
  const requested = poseName || "idle";
  const hasPose = typeof charRig?.hasPose === "function" ? charRig.hasPose(requested) : true;
  const resolvedPose = hasPose ? requested : "idle";
  const meta =
    charRig?.poseMeta?.[resolvedPose] ||
    DEFAULT_POSE_META[resolvedPose] ||
    DEFAULT_POSE_META.idle;
  return {
    pose: resolvedPose,
    fellBack: !hasPose && requested !== "idle",
    heightRatio: Number(meta.heightRatio ?? 1.0),
    handAnchor: Array.isArray(meta.handAnchor) ? meta.handAnchor : [0.68, 0.48]
  };
}

/**
 * swapPose(tl, charRig, poseName, atTime, opts)
 * Disney 12 Principles:
 *   1. Anticipation (2 frames @ 60fps: crouch squash + slight lean anchored at feet y=0)
 *   2. Snap-Cut (texture swap + Feet-Baseline heightRatio + held-prop handAnchor update)
 *   3. Follow-Through recovery bounce with back.out(1.6)
 * Auto-falls back to "idle" if target pose file does not exist.
 */
export function swapPose(tl, charRig, poseName, atTime = 0, opts = {}) {
  const g = getGsap(opts);
  const anim = charRig?.animState;
  if (!anim) return null;

  const resolved = resolvePoseWithFallback(charRig, poseName);
  const antDur = opts.anticipationDur ?? FRAME_60 * 2;
  const settleDur = opts.settleDur ?? 0.22;

  if (!g || !tl || typeof tl.add !== "function") {
    anim.pose = resolved.pose;
    anim.heightRatio = resolved.heightRatio;
    anim.handAnchorX = resolved.handAnchor[0];
    anim.handAnchorY = resolved.handAnchor[1];
    if (typeof charRig?.syncHeldProp === "function") charRig.syncHeldProp(anim);
    return resolved;
  }

  const sub = g.timeline({ defaults: { overwrite: "auto" } });
  sub.addLabel("anticipate", 0);
  sub.to(
    anim,
    {
      scaleY: 0.93,
      scaleX: 1.05,
      bowDelta: -0.05,
      duration: antDur,
      ease: "power2.in"
    },
    "anticipate"
  );

  sub.addLabel("snap", antDur);
  sub.set(
    anim,
    {
      pose: resolved.pose,
      heightRatio: resolved.heightRatio,
      handAnchorX: resolved.handAnchor[0],
      handAnchorY: resolved.handAnchor[1],
      scaleY: 1.04,
      scaleX: 0.96,
      bowDelta: 0.04
    },
    "snap"
  );

  sub.to(
    anim,
    {
      scaleY: 1.0,
      scaleX: 1.0,
      bowDelta: 0,
      duration: settleDur,
      ease: "back.out(1.6)"
    },
    "snap"
  );

  tl.add(sub, atTime);
  return resolved;
}

/**
 * Deterministic Camera Rig modifier (shake, punchZoom, trackTo) — zero Math.random().
 */
export function createCameraRig() {
  const state = {
    dx: 0,
    dy: 0,
    dz: 0,
    lookDx: 0,
    lookDy: 0,
    fovDelta: 0,
    rollZ: 0
  };

  return {
    state,
    reset() {
      state.dx = 0;
      state.dy = 0;
      state.dz = 0;
      state.lookDx = 0;
      state.lookDy = 0;
      state.fovDelta = 0;
      state.rollZ = 0;
    },
    shake(tl, atTime = 0, opts = {}) {
      const g = getGsap(opts);
      if (!g || !tl) return;
      const amp = Number(opts.intensity ?? 0.14);
      const dur = Number(opts.duration ?? 0.34);
      const step = dur / 6;
      const sub = g.timeline({ defaults: { duration: step, ease: "sine.inOut", overwrite: "auto" } });
      // 3 damped oscillations (LottieFiles motion-design rule: 300-400ms, 2-3 oscillations)
      sub
        .to(state, { dx: amp, dy: amp * 0.55, rollZ: amp * 0.08 })
        .to(state, { dx: -amp * 0.85, dy: -amp * 0.45, rollZ: -amp * 0.06 })
        .to(state, { dx: amp * 0.55, dy: amp * 0.3, rollZ: amp * 0.04 })
        .to(state, { dx: -amp * 0.3, dy: -amp * 0.18, rollZ: -amp * 0.02 })
        .to(state, { dx: amp * 0.12, dy: amp * 0.08, rollZ: 0.005 })
        .to(state, { dx: 0, dy: 0, rollZ: 0, ease: "power2.out" });
      tl.add(sub, atTime);
    },
    punchZoom(tl, atTime = 0, opts = {}) {
      const g = getGsap(opts);
      if (!g || !tl) return;
      const fovDelta = Number(opts.fovDelta ?? -4.5);
      const zDelta = Number(opts.zDelta ?? -0.45);
      const inDur = Number(opts.inDur ?? 0.10);
      const outDur = Number(opts.outDur ?? 0.36);
      const sub = g.timeline({ defaults: { overwrite: "auto" } });
      sub
        .to(state, { fovDelta, dz: zDelta, duration: inDur, ease: "power3.out" }, 0)
        .to(state, { fovDelta: 0, dz: 0, duration: outDur, ease: "expo.out" }, inDur + 0.04);
      tl.add(sub, atTime);
    },
    trackTo(tl, targetPos = [0, 1.35, 0], atTime = 0, opts = {}) {
      const g = getGsap(opts);
      if (!g || !tl) return;
      const tx = Number(targetPos[0] || 0);
      const ty = Number(targetPos[1] || 1.35);
      const dur = Number(opts.duration ?? 0.75);
      const hold = Number(opts.hold ?? 0.25);
      const sub = g.timeline({ defaults: { overwrite: "auto" } });
      sub
        .to(state, { dx: tx * 0.35, lookDx: tx * 0.45, lookDy: (ty - 1.35) * 0.3, duration: dur, ease: opts.ease || "power2.inOut" }, 0)
        .to(state, { dx: 0, lookDx: 0, lookDy: 0, duration: dur * 0.8, ease: "expo.out" }, dur + hold);
      tl.add(sub, atTime);
    }
  };
}

/**
 * Procedural 2D VFX Planes in Three.js (0 AI Images):
 *   - SmearGhost (3 trailing ghost planes)
 *   - SlashArc (glowing crescent arc)
 *   - ImpactFlash (2-frame radial starburst)
 *   - GroundDustPuff (expanding ground dust cloud)
 */
export function createVfxSystem(THREE, parentGroup) {
  if (!THREE || !parentGroup || typeof document === "undefined") {
    return {
      state: {
        smearOpacity: 0, smearX: 0, smearY: 1.2, smearZ: 0.2, smearDir: 1,
        slashOpacity: 0, slashX: 0, slashY: 1.3, slashZ: 0.45, slashRot: 0, slashScale: 1,
        flashOpacity: 0, flashX: 0, flashY: 1.3, flashZ: 0.52, flashScale: 1,
        dustOpacity: 0, dustX: 0, dustY: 0.14, dustZ: 0.35, dustScale: 0.5
      },
      sync() {}
    };
  }

  function makeCanvasTex(w, h, drawFn) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    drawFn(ctx, w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  const smearTex = makeCanvasTex(128, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0.0, "rgba(255,244,214,0.0)");
    g.addColorStop(0.45, "rgba(255,232,190,0.42)");
    g.addColorStop(0.85, "rgba(255,250,235,0.72)");
    g.addColorStop(1.0, "rgba(255,250,235,0.0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.5, w * 0.46, h * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
  });

  const slashTex = makeCanvasTex(256, 256, (ctx) => {
    ctx.save();
    ctx.translate(128, 128);
    ctx.strokeStyle = "rgba(255, 248, 210, 0.96)";
    ctx.shadowColor = "rgba(255, 168, 60, 0.95)";
    ctx.shadowBlur = 18;
    ctx.lineWidth = 18;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, 0, 92, -Math.PI * 0.68, Math.PI * 0.22);
    ctx.stroke();
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(4, 0, 88, -Math.PI * 0.62, Math.PI * 0.18);
    ctx.stroke();
    ctx.restore();
  });

  const flashTex = makeCanvasTex(256, 256, (ctx) => {
    const g = ctx.createRadialGradient(128, 128, 6, 128, 128, 120);
    g.addColorStop(0.0, "rgba(255,255,255,1.0)");
    g.addColorStop(0.28, "rgba(255,238,168,0.92)");
    g.addColorStop(0.62, "rgba(255,148,54,0.42)");
    g.addColorStop(1.0, "rgba(255,100,20,0.0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 5;
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(ang) * 18, 128 + Math.sin(ang) * 18);
      ctx.lineTo(128 + Math.cos(ang) * 116, 128 + Math.sin(ang) * 116);
      ctx.stroke();
    }
  });

  const dustTex = makeCanvasTex(256, 128, (ctx) => {
    const puffs = [
      [78, 76, 44], [128, 64, 52], [178, 78, 42], [104, 86, 36], [154, 86, 36]
    ];
    for (const [cx, cy, r] of puffs) {
      const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
      g.addColorStop(0.0, "rgba(222,206,182,0.82)");
      g.addColorStop(0.55, "rgba(196,178,154,0.46)");
      g.addColorStop(1.0, "rgba(176,158,136,0.0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  const group = new THREE.Group();
  parentGroup.add(group);

  const smearPlanes = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 2.0),
      new THREE.MeshBasicMaterial({ map: smearTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    m.renderOrder = 1400;
    group.add(m);
    return m;
  });

  const slashPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(1.85, 1.85),
    new THREE.MeshBasicMaterial({ map: slashTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  slashPlane.renderOrder = 1450;
  group.add(slashPlane);

  const flashPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.1, 2.1),
    new THREE.MeshBasicMaterial({ map: flashTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  flashPlane.renderOrder = 1480;
  group.add(flashPlane);

  const dustPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.2, 1.05),
    new THREE.MeshBasicMaterial({ map: dustTex, transparent: true, opacity: 0, depthWrite: false })
  );
  dustPlane.renderOrder = 1420;
  group.add(dustPlane);

  const state = {
    smearOpacity: 0, smearX: 0, smearY: 1.15, smearZ: 0.25, smearDir: 1,
    slashOpacity: 0, slashX: 0, slashY: 1.35, slashZ: 0.48, slashRot: 0, slashScale: 1,
    flashOpacity: 0, flashX: 0, flashY: 1.35, flashZ: 0.55, flashScale: 1,
    dustOpacity: 0, dustX: 0, dustY: 0.22, dustZ: 0.42, dustScale: 0.55
  };

  return {
    group,
    state,
    sync() {
      smearPlanes.forEach((m, idx) => {
        const op = state.smearOpacity * (1 - idx * 0.28);
        m.visible = op > 0.01;
        m.material.opacity = Math.max(0, op);
        m.position.set(state.smearX - state.smearDir * (idx + 1) * 0.24, state.smearY, state.smearZ - 0.04 * (idx + 1));
      });
      slashPlane.visible = state.slashOpacity > 0.01;
      slashPlane.material.opacity = Math.max(0, state.slashOpacity);
      slashPlane.position.set(state.slashX, state.slashY, state.slashZ);
      slashPlane.rotation.z = state.slashRot;
      slashPlane.scale.setScalar(Math.max(0.1, state.slashScale));

      flashPlane.visible = state.flashOpacity > 0.01;
      flashPlane.material.opacity = Math.max(0, state.flashOpacity);
      flashPlane.position.set(state.flashX, state.flashY, state.flashZ);
      flashPlane.scale.setScalar(Math.max(0.1, state.flashScale));

      dustPlane.visible = state.dustOpacity > 0.01;
      dustPlane.material.opacity = Math.max(0, state.dustOpacity);
      dustPlane.position.set(state.dustX, state.dustY, state.dustZ);
      dustPlane.scale.set(Math.max(0.2, state.dustScale), Math.max(0.2, state.dustScale * 0.78), 1);
    }
  };
}

function getActorWorldPos(actorRig) {
  const p = actorRig?.basePos || [0, 0, 0.25];
  return [Number(p[0] || 0), Number(p[1] || 0), Number(p[2] || 0.25)];
}

/**
 * ACTION_MACROS — 6 cross-character Disney 12 Principles choreography presets (0 token authoring cost).
 */
export const ACTION_MACROS = {
  strike_clash(tl, ctx, beat) {
    const g = getGsap(ctx);
    const actor = ctx.getActor(beat.actor);
    const target = ctx.getActor(beat.target);
    if (!actor || !g || !tl) return;

    const aPos = getActorWorldPos(actor);
    const tPos = target ? getActorWorldPos(target) : [aPos[0] + 1.8, aPos[1], aPos[2]];
    const dir = tPos[0] >= aPos[0] ? 1 : -1;
    const dist = Math.min(1.65, Math.max(0.65, Math.abs(tPos[0] - aPos[0]) * 0.62));
    const at = Number(beat.at || 0);
    const intensity = Number(beat.intensity ?? 1.0);
    const hitTime = 0.26;
    const hitstopDur = FRAME_60 * 3; // 3 frames @ 60fps

    const sub = g.timeline({ defaults: { overwrite: "auto" } });
    // 1. Anticipation wind-up
    sub.to(actor.animState, { dx: -dir * 0.22, scaleY: 0.92, scaleX: 1.06, bowDelta: -0.22 * dir, duration: 0.12, ease: "power2.in" }, 0);
    // 2. High-speed lunge + pose swap + smear ghost
    swapPose(sub, actor, "action", 0.11, { gsap: g });
    sub.to(actor.animState, { dx: dir * dist, scaleX: 1.08, scaleY: 0.96, bowDelta: 0.28 * dir, duration: 0.15, ease: "power3.in" }, 0.12);

    if (ctx.vfx?.state) {
      const midX = (aPos[0] + tPos[0]) * 0.5;
      sub.set(ctx.vfx.state, { smearX: aPos[0] + dir * dist * 0.7, smearY: 1.15, smearZ: aPos[2] + 0.05, smearDir: dir, smearOpacity: 0.75 }, 0.15);
      sub.to(ctx.vfx.state, { smearOpacity: 0, duration: 0.14, ease: "power2.out" }, 0.22);

      // 3. Hitstop + Slash Arc + 2-frame Impact Flash
      sub.set(ctx.vfx.state, { slashX: midX, slashY: 1.32, slashZ: aPos[2] + 0.28, slashRot: dir > 0 ? -0.4 : 0.4, slashScale: 0.65, slashOpacity: 0.95 }, hitTime);
      sub.to(ctx.vfx.state, { slashRot: dir > 0 ? 0.55 : -0.55, slashScale: 1.25, slashOpacity: 0, duration: 0.18, ease: "expo.out" }, hitTime);

      sub.set(ctx.vfx.state, { flashX: midX, flashY: 1.32, flashZ: aPos[2] + 0.34, flashScale: 1.1 * intensity, flashOpacity: 1.0 }, hitTime);
      sub.set(ctx.vfx.state, { flashOpacity: 0 }, hitTime + FRAME_60 * 2);
    }

    // 4. Camera punchZoom + shake + target recoil
    if (ctx.cameraRig) {
      ctx.cameraRig.punchZoom(sub, hitTime, { gsap: g, fovDelta: -4.2 * intensity, zDelta: -0.38 * intensity });
      ctx.cameraRig.shake(sub, hitTime, { gsap: g, intensity: 0.14 * intensity, duration: 0.34 });
    }
    if (target) {
      swapPose(sub, target, "react", hitTime, { gsap: g });
      sub.to(target.animState, { dx: dir * 0.42 * intensity, bowDelta: -0.26 * dir, duration: 0.18, ease: "power3.out" }, hitTime + hitstopDur);
      sub.to(target.animState, { dx: 0, bowDelta: 0, duration: 0.42, ease: "expo.out" }, hitTime + hitstopDur + 0.24);
    }

    // 5. Recovery settle back to balance
    sub.to(actor.animState, { dx: 0, scaleX: 1, scaleY: 1, bowDelta: 0, duration: 0.48, ease: "expo.out" }, hitTime + hitstopDur + 0.16);
    tl.add(sub, at);
  },

  throw_prop(tl, ctx, beat) {
    const g = getGsap(ctx);
    const actor = ctx.getActor(beat.actor);
    const target = ctx.getActor(beat.target);
    const prop = ctx.propRig;
    if (!g || !tl) return;

    const at = Number(beat.at || 0);
    const aPos = actor ? getActorWorldPos(actor) : [-1.2, 0, 0.3];
    const tPos = beat.toPos || (target ? getActorWorldPos(target) : [1.4, 0.2, 0.3]);
    const dir = tPos[0] >= aPos[0] ? 1 : -1;
    const flightDur = Number(beat.duration ?? 0.65);

    const sub = g.timeline({ defaults: { overwrite: "auto" } });
    if (actor) {
      sub.to(actor.animState, { bowDelta: -0.22 * dir, scaleY: 0.94, duration: 0.14, ease: "power2.in" }, 0);
      swapPose(sub, actor, "action", 0.13, { gsap: g });
      sub.to(actor.animState, { bowDelta: 0.24 * dir, scaleY: 1.02, duration: 0.14, ease: "power3.out" }, 0.14);
      sub.to(actor.animState, { bowDelta: 0, scaleY: 1, duration: 0.32, ease: "expo.out" }, 0.36);
    }

    if (prop?.animState) {
      const startX = aPos[0] + dir * 0.45;
      const startY = 1.15;
      const apexY = Math.max(startY, Number(tPos[1] || 0.2) + 1.15) + 0.65;
      sub.set(prop.animState, { active: 1, x: startX, y: startY, z: aPos[2] + 0.22, rotZ: 0 }, 0.15);
      // Parabolic arc: linear X, ease-out up / ease-in down Y, continuous spin
      sub.to(prop.animState, { x: tPos[0], z: (tPos[2] ?? 0.3) + 0.18, rotZ: -dir * Math.PI * 3.5, duration: flightDur, ease: "none" }, 0.15);
      sub.to(prop.animState, { y: apexY, duration: flightDur * 0.46, ease: "power2.out" }, 0.15);
      sub.to(prop.animState, { y: Number(tPos[1] || 0.22), duration: flightDur * 0.54, ease: "power2.in" }, 0.15 + flightDur * 0.46);
    }

    if (ctx.cameraRig) {
      ctx.cameraRig.trackTo(sub, [tPos[0], 1.35, tPos[2] ?? 0.3], 0.15, { gsap: g, duration: flightDur, hold: 0.25 });
    }
    if (target) {
      swapPose(sub, target, "react", 0.15 + flightDur - 0.05, { gsap: g });
    }
    tl.add(sub, at);
  },

  recoil_fall(tl, ctx, beat) {
    const g = getGsap(ctx);
    const actor = ctx.getActor(beat.actor);
    if (!actor || !g || !tl) return;

    const at = Number(beat.at || 0);
    const aPos = getActorWorldPos(actor);
    const intensity = Number(beat.intensity ?? 1.0);
    const backDir = beat.dir ?? (aPos[0] >= 0 ? 1 : -1);

    const sub = g.timeline({ defaults: { overwrite: "auto" } });
    // Knockback stagger
    swapPose(sub, actor, "react", 0, { gsap: g });
    sub.to(actor.animState, { dx: backDir * 0.55 * intensity, bowDelta: -0.32 * backDir, duration: 0.22, ease: "power3.out" }, 0);
    // Swap to fallen pose (heightRatio 0.35 anchored to floor y=0)
    swapPose(sub, actor, "fallen", 0.24, { gsap: g });
    sub.to(actor.animState, { dx: backDir * 0.72 * intensity, bowDelta: 0, duration: 0.24, ease: "power2.in" }, 0.24);

    if (ctx.cameraRig) {
      ctx.cameraRig.shake(sub, 0.26, { gsap: g, intensity: 0.16 * intensity, duration: 0.38 });
    }
    if (ctx.vfx?.state) {
      const dustX = aPos[0] + backDir * 0.65 * intensity;
      sub.set(ctx.vfx.state, { dustX, dustY: 0.18, dustZ: aPos[2] + 0.18, dustScale: 0.45, dustOpacity: 0.88 }, 0.28);
      sub.to(ctx.vfx.state, { dustScale: 1.55, dustY: 0.36, dustOpacity: 0, duration: 0.52, ease: "power2.out" }, 0.28);
    }
    tl.add(sub, at);
  },

  kneel_plead(tl, ctx, beat) {
    const g = getGsap(ctx);
    const actor = ctx.getActor(beat.actor);
    if (!actor || !g || !tl) return;

    const at = Number(beat.at || 0);
    const aPos = getActorWorldPos(actor);
    const sub = g.timeline({ defaults: { overwrite: "auto" } });

    swapPose(sub, actor, "kneel", 0, { gsap: g });
    sub.to(actor.animState, { bowDelta: 0.22, duration: 0.45, ease: "power2.inOut" }, 0.12);
    if (ctx.cameraRig) {
      sub.to(
        ctx.cameraRig.state,
        { dx: aPos[0] * 0.28, dy: 0.18, dz: -0.55, lookDx: aPos[0] * 0.35, lookDy: -0.18, duration: 0.85, ease: "power2.inOut" },
        0.05
      );
    }
    tl.add(sub, at);
  },

  grab_prop(tl, ctx, beat) {
    const g = getGsap(ctx);
    const actor = ctx.getActor(beat.actor);
    const prop = ctx.propRig;
    if (!actor || !g || !tl) return;

    const at = Number(beat.at || 0);
    const aPos = getActorWorldPos(actor);
    const pPos = prop?.basePos || [0, 0.2, 0.65];
    const moveX = (pPos[0] - aPos[0]) * 0.55;

    const sub = g.timeline({ defaults: { overwrite: "auto" } });
    sub.to(actor.animState, { dx: moveX, bowDelta: 0.18, duration: 0.32, ease: "power2.inOut" }, 0);
    swapPose(sub, actor, "action", 0.30, { gsap: g });
    if (prop?.animState) {
      const handX = aPos[0] + moveX + (actor.animState.handAnchorX - 0.5) * 1.1;
      const handY = actor.animState.handAnchorY * 2.1;
      sub.set(prop.animState, { active: 1, x: pPos[0], y: pPos[1], z: pPos[2] }, 0.28);
      sub.to(prop.animState, { x: handX, y: handY, z: aPos[2] + 0.16, duration: 0.24, ease: "back.out(1.4)" }, 0.32);
    }
    sub.to(actor.animState, { bowDelta: 0, duration: 0.34, ease: "expo.out" }, 0.56);
    tl.add(sub, at);
  },

  pass_prop(tl, ctx, beat) {
    const g = getGsap(ctx);
    const giver = ctx.getActor(beat.actor);
    const receiver = ctx.getActor(beat.target);
    const prop = ctx.propRig;
    if (!giver || !g || !tl) return;

    const at = Number(beat.at || 0);
    const gPos = getActorWorldPos(giver);
    const rPos = receiver ? getActorWorldPos(receiver) : [gPos[0] + 1.4, gPos[1], gPos[2]];
    const dir = rPos[0] >= gPos[0] ? 1 : -1;

    const sub = g.timeline({ defaults: { overwrite: "auto" } });
    swapPose(sub, giver, "talk", 0, { gsap: g });
    sub.to(giver.animState, { dx: dir * 0.26, bowDelta: 0.14 * dir, duration: 0.30, ease: "power2.out" }, 0.04);

    if (prop?.animState) {
      const fromX = gPos[0] + dir * 0.45;
      const toX = rPos[0] - dir * 0.42;
      sub.set(prop.animState, { active: 1, x: fromX, y: 1.18, z: gPos[2] + 0.18 }, 0.12);
      sub.to(prop.animState, { x: toX, y: 1.24, z: rPos[2] + 0.18, duration: 0.48, ease: "power2.inOut" }, 0.14);
    }
    if (receiver) {
      swapPose(sub, receiver, "talk", 0.52, { gsap: g });
      sub.to(receiver.animState, { bowDelta: 0.12, duration: 0.26, ease: "power2.out" }, 0.54);
      sub.to(receiver.animState, { bowDelta: 0, duration: 0.32, ease: "expo.out" }, 0.82);
    }
    sub.to(giver.animState, { dx: 0, bowDelta: 0, duration: 0.38, ease: "expo.out" }, 0.65);
    tl.add(sub, at);
  }
};

/**
 * Evaluate v3 Camera Choreography Presets (shot field) deterministically at time t.
 */
export function resolveShotCamera(shotName, s, actorEntries, propObj, t, THREE) {
  const Vec3 = THREE ? THREE.Vector3 : class { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } };
  const start = Number(s?.start || 0);
  const dur = Math.max(0.25, Number(s?.end || start + 6) - start);
  const p = Math.max(0, Math.min(1, (t - start) / dur));
  const smooth = p * p * (3 - 2 * p);

  const actors = actorEntries ? [...actorEntries.values()] : [];
  const primary = actors[0]?.standee?.grp?.position || { x: 0, y: 0, z: 0.25 };
  const secondary = actors[1]?.standee?.grp?.position || { x: primary.x + 1.2, y: 0, z: 0.25 };

  let camPos = new Vec3(0, 1.48, 6.4);
  let lookAt = new Vec3(0, 1.36, -0.6);
  let fov = 36;
  let dofBlur = 0.0014;
  let rollZ = 0;

  if (shotName === "over_shoulder") {
    const side = primary.x <= secondary.x ? -1 : 1;
    camPos = new Vec3(primary.x + side * 0.95, 1.56, primary.z + 3.85);
    lookAt = new Vec3(secondary.x * 0.82, 1.38, secondary.z);
    fov = 34;
    dofBlur = 0.0028;
  } else if (shotName === "dutch_tilt") {
    camPos = new Vec3(primary.x * 0.45, 1.44, 4.65 - 0.32 * smooth);
    lookAt = new Vec3(primary.x * 0.55, 1.34, 0.0);
    fov = 35;
    dofBlur = 0.0022;
    rollZ = 0.11;
  } else if (shotName === "whip_pan") {
    const whipP = Math.min(1, (t - start) / 0.38);
    const easeWhip = 1 - Math.pow(1 - whipP, 3);
    const xPos = -1.65 + 1.65 * easeWhip + 0.18 * smooth;
    camPos = new Vec3(xPos, 1.46, 5.15);
    lookAt = new Vec3(xPos * 0.65, 1.36, -0.2);
    fov = 35;
    dofBlur = whipP < 0.85 ? 0.0038 : 0.0016;
  } else if (shotName === "insert_prop") {
    const pp = propObj?.grp?.position || { x: 0, y: 0.35, z: 0.72 };
    camPos = new Vec3(pp.x * 0.55, Math.max(1.32, pp.y + 0.96), pp.z + 3.85 - 0.35 * smooth);
    lookAt = new Vec3(pp.x * 0.65, Math.max(1.18, pp.y + 0.72), pp.z - 0.2);
    fov = 33;
    dofBlur = 0.0030;
  } else if (shotName === "push_in") {
    camPos = new Vec3(primary.x * 0.35, 1.46, 6.2 - 1.45 * smooth);
    lookAt = new Vec3(primary.x * 0.5, 1.36, 0.0);
    fov = 36 - 2.0 * smooth;
    dofBlur = 0.0014 + 0.0014 * smooth;
  } else if (shotName === "wide_parallax") {
    camPos = new Vec3(-0.75 + 1.5 * smooth, 1.50, 7.15);
    lookAt = new Vec3(-0.25 + 0.5 * smooth, 1.36, -0.6);
    fov = 36;
    dofBlur = 0.0010;
  }

  camPos.z = Math.min(8.0, Math.max(3.75, camPos.z));
  lookAt.y = Math.max(1.18, lookAt.y);
  return { camPos, lookAt, fov, dofBlur, rollZ };
}

/**
 * Compile all v3 scene beats (macros, swapPose, camera modifiers) into a paused GSAP Nested Timeline.
 */
export function buildSceneMacroTimeline(gsapLib, sceneSpec, ctx) {
  if (!gsapLib || !sceneSpec || !Array.isArray(sceneSpec.beats) || sceneSpec.beats.length === 0) {
    return null;
  }
  const tl = gsapLib.timeline({ paused: true });
  const sceneStart = Number(sceneSpec.start || 0);
  const fullCtx = { ...ctx, gsap: gsapLib };

  for (const beat of sceneSpec.beats) {
    if (!beat || typeof beat !== "object") continue;
    const rawAt = Number(beat.at ?? sceneStart);
    const localAt = rawAt >= sceneStart ? rawAt - sceneStart : rawAt;
    const clampedAt = Math.max(0, localAt);

    if (beat.macro && typeof ACTION_MACROS[beat.macro] === "function") {
      ACTION_MACROS[beat.macro](tl, fullCtx, { ...beat, at: clampedAt });
    } else if (beat.pose && beat.actor) {
      const actorRig = fullCtx.getActor?.(beat.actor);
      if (actorRig) swapPose(tl, actorRig, beat.pose, clampedAt, { gsap: gsapLib });
    }

    if (beat.cam === "shake" && fullCtx.cameraRig) {
      fullCtx.cameraRig.shake(tl, clampedAt, { gsap: gsapLib, intensity: beat.intensity });
    } else if (beat.cam === "punch_zoom" && fullCtx.cameraRig) {
      fullCtx.cameraRig.punchZoom(tl, clampedAt, { gsap: gsapLib });
    }
  }

  return tl;
}
