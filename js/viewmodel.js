// First-person sword and arms, drawn over the world so they never clip into walls.
// Everything here is in view space: +x right, +y up, -z forward.
(() => {
  const G1 = (window.G1 = window.G1 || {});

  function buildViewmodel(THREE, renderer) {
    const { progress, TIMING, WEIGHTS, HOLDS } = G1.sword;
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    // How far the cut cocks back and follows through, per weight.
    const COCKED = [0, -0.07, -0.15];
    const FOLLOW = [1.08, 1.12, 1.18];

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(68, 1, 0.5, 500);

    // Reflect the sky so the steel reads as metal.
    const pmrem = new THREE.PMREMGenerator(renderer);
    const skyScene = new THREE.Scene();
    skyScene.add(G1.createSky(THREE));
    scene.environment = pmrem.fromScene(skyScene, 0, 1, 20000).texture;
    pmrem.dispose();

    scene.add(new THREE.HemisphereLight(0xeaf2ff, 0x5a4a3a, 1.2));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2);
    scene.add(sun);
    const sunDirection = V(1100, 1800, 700).normalize();

    const material = (color, metalness, roughness) =>
      new THREE.MeshStandardMaterial({ color, metalness, roughness, flatShading: true });
    const steel = material(0xdfe3ea, 0.85, 0.26);
    const iron = material(0x666a73, 0.8, 0.42);
    const brass = material(0xb8914a, 0.8, 0.35);
    const leather = material(0x4a2c18, 0, 0.85);
    const glove = material(0x33271f, 0, 0.8);
    const sleeve = material(0x34435c, 0, 0.95);

    const mesh = (geometry, mat, x = 0, y = 0, z = 0, parent) => {
      const m = new THREE.Mesh(geometry, mat);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };

    /* ---------- Sword: blade along +y, edges along x, origin in the upper hand ---------- */

    const tipSteel = material(0xffffff, 0.55, 0.15);
    tipSteel.emissive.set(0x66707c);

    // Diamond cross-sections: [height, half width, half thickness]
    function bladeGeometry(sections) {
      const ring = ([y, w, t]) => [V(w, y, 0), V(0, y, t), V(-w, y, 0), V(0, y, -t)];
      const points = [];
      for (let i = 0; i + 1 < sections.length; i++) {
        const a = ring(sections[i]);
        const b = ring(sections[i + 1]);
        for (let j = 0; j < 4; j++) {
          const k = (j + 1) % 4;
          points.push(a[j], b[j], a[k], a[k], b[j], b[k]);
        }
      }
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      geometry.computeVertexNormals();
      return geometry;
    }

    const sword = new THREE.Group();
    mesh(bladeGeometry([[2.6, 3.4, 0.6], [6, 3.1, 0.56], [36, 2.6, 0.44], [43, 2.2, 0.34]]), steel, 0, 0, 0, sword);
    // A bright point and a wrapped base make the length easy to read.
    mesh(bladeGeometry([[43, 2.2, 0.34], [45, 2, 0.32], [52, 0, 0]]), tipSteel, 0, 0, 0, sword);
    mesh(new THREE.BoxGeometry(7, 6, 1.5), leather, 0, 6, 0, sword);
    mesh(new THREE.BoxGeometry(16, 1.5, 1.7), iron, 0, 2.3, 0, sword);
    for (const x of [-8.2, 8.2]) mesh(new THREE.IcosahedronGeometry(1.2, 0), brass, x, 2.3, 0, sword);
    mesh(new THREE.BoxGeometry(3.4, 2.4, 2.1), iron, 0, 2.4, 0, sword);
    mesh(new THREE.CylinderGeometry(0.85, 0.95, 11.5, 10), leather, 0, -3.8, 0, sword);
    for (let y = -9; y <= 1; y += 1.1) {
      mesh(new THREE.TorusGeometry(0.93, 0.13, 5, 12), leather, 0, y, 0, sword).rotation.set(Math.PI / 2 + 0.25, 0, 0);
    }
    mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.6, 12), brass, 0, -9.7, 0, sword);
    mesh(new THREE.IcosahedronGeometry(1.75, 1), iron, 0, -11.2, 0, sword).scale.set(1, 0.95, 0.75);
    mesh(new THREE.IcosahedronGeometry(0.6, 0), brass, 0, -12.9, 0, sword);

    /* ---------- Arms ---------- */

    // A gloved fist wrapped around the grip, with the palm facing +z.
    function fist() {
      const hand = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const finger = mesh(new THREE.TorusGeometry(1.35, 0.55, 7, 14, Math.PI * 1.65), glove, 0, i * 1.02 - 1.55, 0, hand);
        finger.rotation.set(Math.PI / 2, 0, Math.PI * 0.68);
      }
      mesh(new THREE.IcosahedronGeometry(1.7, 1), glove, 0.25, -0.1, 1.05, hand).scale.set(1.05, 1.3, 0.75);
      const thumb = mesh(new THREE.CapsuleGeometry(0.55, 1.6, 4, 8), glove, -1.2, 1.5, 0.6, hand);
      thumb.rotation.set(0, 0, 1.0);
      return hand;
    }

    const rig = new THREE.Group();
    scene.add(rig);
    rig.add(sword);

    const along = (geometry) => geometry.translate(0, 0.5, 0); // unit length, starting at the origin
    const arms = [
      // grip position on the sword, and the elbow for a hand at the swing anchor
      { grip: 0, elbow: V(20, -25, -14) },
      { grip: -6.2, elbow: V(-4, -30, -14) },
    ].map(({ grip, elbow }) => {
      const hand = fist();
      hand.position.y = grip;
      sword.add(hand);
      const forearm = new THREE.Group();
      mesh(along(new THREE.CylinderGeometry(2.3, 1.45, 1, 10)), sleeve, 0, 0, 0, forearm);
      const cuff = new THREE.Group();
      mesh(new THREE.CylinderGeometry(1.95, 1.5, 3.4, 10), leather, 0, 1.7, 0, cuff);
      mesh(new THREE.TorusGeometry(1.95, 0.22, 5, 14), brass, 0, 3.4, 0, cuff).rotation.x = Math.PI / 2;
      rig.add(forearm, cuff);
      return { grip, elbow, hand, forearm, cuff };
    });

    /* ---------- Poses ---------- */

    const basis = new THREE.Matrix4();
    function pose(position, blade, flat) {
      const y = blade.clone().normalize();
      const z = flat.clone().addScaledVector(y, -flat.dot(y)).normalize();
      const x = V(0, 0, 0).crossVectors(y, z);
      return { position, quaternion: new THREE.Quaternion().setFromRotationMatrix(basis.makeBasis(x, y, z)) };
    }

    // At rest only the blade shows: the hands sit below the screen, near its right edge.
    const rest = pose(V(27, -23, -28), V(-0.1, 0.93, -0.34), V(0.25, 0.05, 1));
    // Parry: the blade raised across the lower view, edge on to the incoming ball.
    const guard = pose(V(14, -17, -34), V(-0.9, 0.38, -0.2), V(0.2, 0.3, 1));
    // Elbows move relative to where the hands are mid-swing.
    const anchor = pose(V(8.6, -5.6, -23), V(-0.36, 0.86, -0.36), V(0.35, 0.1, 1));

    function resize(aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      const halfWidth = 28 * Math.tan((camera.fov * Math.PI) / 360) * aspect;
      rest.position.x = halfWidth * 0.95;
    }

    // The cut as a curve from cocked (s = 0) through straight ahead to follow-through (s = 1).
    function cut(angle, s) {
      const d = V(Math.cos(angle), Math.sin(angle), 0);
      const p = V(-d.y, d.x, 0); // across the swing: up for slashes, right for overheads
      if (p.y < -1e-3 || (Math.abs(p.y) <= 1e-3 && p.x < 0)) p.negate();
      const forward = V(0, 0, -1);
      const mix = (...terms) => terms.reduce((sum, [v, k]) => sum.addScaledVector(v, k), V(0, 0, 0));
      const center = V(2, -11, -25);
      const down = Math.max(0, -d.y);
      const upward = Math.max(0, d.y);
      // Vertical cuts run down the right side so the arms don't cover the middle of the view.
      const aside = 9 * Math.abs(d.y);
      const curve = (start, middle, end) => {
        const control = mix([middle, 2], [start, -0.5], [end, -0.5]);
        return mix([start, (1 - s) * (1 - s)], [control, 2 * s * (1 - s)], [end, s * s]);
      };
      const position = curve(
        mix([center, 1], [d, -(12 - 6 * upward)], [p, 3 + aside]),
        mix([center, 1], [forward, 2], [p, 1 + aside * 0.5]),
        mix([center, 1], [d, 11 + 2 * upward - 11 * down], [p, aside - 1]),
      );
      // A flat sweep that points into the screen mid-cut, so you can see it run from guard to tip.
      const upAxis = V(0, 1, 0);
      const blade = curve(
        mix([d, -0.85], [p, 0.3 + 0.2 * upward], [forward, 0.35 - 0.55 * down + 0.5 * upward]).normalize(),
        mix([p, 0.12], [upAxis, 0.45], [forward, 1]).normalize(),
        mix([d, 0.85 - 0.6 * down], [p, 0.05], [forward, 0.45 + 0.55 * down]).normalize(),
      );
      // The flat of the blade always turns toward the eyes, so its width shows in every swing.
      const toEye = position.clone().addScaledVector(blade, 26 / blade.length()).normalize().negate();
      return pose(position, blade, mix([toEye, 1], [p, 0.3], [upAxis, 0.2]));
    }

    const alongFor = (weight, t) => COCKED[weight] + (FOLLOW[weight] - COCKED[weight]) * t;

    // Guard and tip of the blade as drawn (including sway), in view space, at a point t (0..1) through the cut.
    function bladeSegment(angle, weight, t) {
      const { position, quaternion } = cut(angle, alongFor(weight, t));
      const at = (y) => V(0, y, 0).applyQuaternion(quaternion).add(position).add(rig.position);
      return { base: at(2.6), tip: at(52) };
    }

    const smooth = (t) => t * t * (3 - 2 * t);
    const easeOut = (t) => 1 - (1 - t) * (1 - t);
    const current = { position: rest.position.clone(), quaternion: rest.quaternion.clone() };
    const from = { position: rest.position.clone(), quaternion: rest.quaternion.clone() };
    const cocking = { position: rest.position.clone(), quaternion: rest.quaternion.clone() };
    const blend = (a, b, t) => {
      current.position.lerpVectors(a.position, b.position, t);
      current.quaternion.slerpQuaternions(a.quaternion, b.quaternion, t);
    };

    /* ---------- Swing trail: a ribbon along the stretch of the cut just covered ---------- */

    const TRAIL_STEPS = 16;
    const TRAIL_TIME = 0.09; // seconds
    const trailGeometry = new THREE.BufferGeometry();
    const trailPoints = new THREE.BufferAttribute(new Float32Array((TRAIL_STEPS + 1) * 2 * 3), 3);
    const trailColors = new THREE.BufferAttribute(new Float32Array((TRAIL_STEPS + 1) * 2 * 4).fill(1), 4);
    trailGeometry.setAttribute('position', trailPoints);
    trailGeometry.setAttribute('color', trailColors);
    trailGeometry.setIndex(Array.from({ length: TRAIL_STEPS }, (_, i) => i * 2)
      .flatMap((a) => [a, a + 1, a + 2, a + 2, a + 1, a + 3]));
    const trail = new THREE.Mesh(trailGeometry, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    trail.frustumCulled = false;
    rig.add(trail);
    let history = []; // { time, along, angle, strength }

    function updateTrail() {
      history = history.filter((h) => time - h.time <= TRAIL_TIME);
      const tail = history[0];
      const head = history[history.length - 1];
      trail.visible = history.length > 1;
      if (!trail.visible) return;
      for (let i = 0; i <= TRAIL_STEPS; i++) {
        const k = i / TRAIL_STEPS;
        const { position, quaternion } = cut(head.angle, head.along + (tail.along - head.along) * k);
        [16, 51].forEach((y, edge) => {
          const point = V(0, y, 0).applyQuaternion(quaternion).add(position);
          trailPoints.setXYZ(i * 2 + edge, point.x, point.y, point.z);
          trailColors.setW(i * 2 + edge, head.strength * (1 - k) ** 1.2 * (edge ? 1 : 0.35));
        });
      }
      trailPoints.needsUpdate = true;
      trailColors.needsUpdate = true;
    }

    let lastSwing = 0;
    let lastPhase = 'idle';
    let bobPhase = 0;
    let lower = 0;
    let time = 0;
    const sway = new THREE.Vector2();
    const elbow = V(0, 0, 0);
    const wrist = V(0, 0, 0);
    const up = V(0, 1, 0);
    const toView = new THREE.Quaternion();

    // motion: { speed, velY, onGround, mantling, impact, freeze, turnX, turnY, cameraQuaternion }
    function update(state, motion, dt) {
      time += dt;
      const newSwing = state.swings !== lastSwing;
      if (newSwing || (state.phase !== lastPhase && (state.phase === 'recovery' || state.phase === 'parry'))) {
        from.position.copy(current.position);
        from.quaternion.copy(current.quaternion);
      }
      if (newSwing) history = [];
      lastSwing = state.swings;
      lastPhase = state.phase;

      const t = progress(state);
      const { weight } = state;
      if (state.phase === 'windup') {
        const windup = TIMING[WEIGHTS[weight]].windup;
        const charged = Math.max(0, Math.min(1, (state.time - HOLDS[1]) / (windup - HOLDS[1])));
        const goal = cut(state.angle, COCKED[weight] * charged);
        // Ease toward the goal so that re-aiming just after the click stays smooth.
        const follow = newSwing ? 1 : 1 - Math.exp(-28 * dt);
        cocking.position.lerp(goal.position, follow);
        cocking.quaternion.slerp(goal.quaternion, follow);
        blend(from, cocking, easeOut(t));
      } else if (state.phase === 'recovery') {
        blend(from, rest, smooth(t));
      } else if (state.phase === 'parry') {
        blend(from, guard, easeOut(Math.min(1, state.time / 0.07)));
      } else if (state.phase === 'release') {
        // During hit-stop the blade is shown where it struck.
        const along = alongFor(weight, motion.freeze ?? t);
        const target = cut(state.angle, along);
        blend(target, target, 0);
        if (dt > 0) history.push({ time, along, angle: state.angle, strength: [0.65, 0.8, 0.95][weight] });
      } else {
        blend(rest, rest, 0);
      }
      updateTrail();
      sword.position.copy(current.position);
      sword.quaternion.copy(current.quaternion);
      // A charged heavy trembles with effort.
      if (weight === 2 && state.phase === 'windup') sword.position.x += Math.sin(time * 70) * 0.14 * t;

      // Weight: the arms lag behind the view, bob with each stride and dip when climbing.
      sway.x += motion.turnX * 2.5;
      sway.y += motion.turnY * 2.5;
      sway.multiplyScalar(Math.exp(-9 * dt)).clampLength(0, 2.5);
      const stride = motion.onGround ? Math.min(1, motion.speed / 320) : 0;
      bobPhase += dt * (6 + 6 * stride) * (stride > 0.05 ? 1 : 0);
      lower += ((motion.mantling ? 9 : 0) - lower) * Math.min(1, dt * 12);
      const airLift = motion.onGround ? 0 : Math.max(-1.5, Math.min(1.5, -motion.velY * 0.004));
      rig.position.set(
        sway.x + Math.sin(bobPhase) * 0.7 * stride,
        // Capped so the resting hands never bob into view.
        Math.min(0.8, sway.y - Math.abs(Math.cos(bobPhase)) * 0.8 * stride + Math.sin(time * 1.7) * 0.12 + airLift)
          - lower - motion.impact * 5,
        0,
      );

      for (const arm of arms) {
        const handPosition = V(0, arm.grip, 0).applyQuaternion(sword.quaternion).add(sword.position);
        const anchorPosition = V(0, arm.grip, 0).applyQuaternion(anchor.quaternion).add(anchor.position);
        elbow.copy(handPosition).sub(anchorPosition).multiplyScalar(0.55).add(arm.elbow);

        // Turn the palm toward the elbow so the wrist joins up.
        const local = elbow.clone().sub(sword.position).applyQuaternion(sword.quaternion.clone().invert());
        arm.hand.rotation.y = Math.atan2(local.x, local.z);
        wrist.set(Math.sin(arm.hand.rotation.y) * 1.8, arm.grip - 0.2, Math.cos(arm.hand.rotation.y) * 1.8)
          .applyQuaternion(sword.quaternion).add(sword.position);

        const toElbow = elbow.clone().sub(wrist);
        const length = toElbow.length();
        toElbow.normalize();
        arm.forearm.position.copy(wrist);
        arm.forearm.quaternion.setFromUnitVectors(up, toElbow);
        arm.forearm.scale.y = length;
        arm.cuff.position.copy(wrist);
        arm.cuff.quaternion.copy(arm.forearm.quaternion);
      }

      // Keep the sunlight fixed in the world as the view turns.
      toView.copy(motion.cameraQuaternion).invert();
      sun.position.copy(sunDirection).applyQuaternion(toView);
    }

    return { scene, camera, update, resize, bladeSegment };
  }

  G1.buildViewmodel = buildViewmodel;
})();
