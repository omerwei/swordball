// World props: the ball and the practice dummy.
(() => {
  const G1 = (window.G1 = window.G1 || {});

  // The ball squashes on bounces, stretches when fast and glows hotter the faster it goes.
  function buildBall(THREE, radius) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const g = canvas.getContext('2d');
    g.fillStyle = '#f4efe6';
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#d8362f';
    for (let x = 0; x < 256; x += 64) g.fillRect(x, 0, 32, 128);
    g.fillStyle = '#1d2733';
    g.fillRect(0, 58, 256, 12);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshLambertMaterial({ map: texture });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 20), material);
    ball.castShadow = true;
    const shape = new THREE.Group(); // its y axis is the squash/stretch direction
    const group = new THREE.Group();
    shape.add(ball);
    group.add(shape);

    const trail = buildTrail(THREE);
    const spin = new THREE.Quaternion();
    const turn = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const axis = new THREE.Vector3(0, 1, 0);
    const squashAxis = new THREE.Vector3(0, 1, 0);
    let squash = 0;
    let age = 0;

    const heat = (speed) => new THREE.Color(0xffffff)
      .lerp(new THREE.Color(0xffa022), Math.min(1, Math.max(0, (speed - 600) / 400)))
      .lerp(new THREE.Color(0xff2a1a), Math.min(1, Math.max(0, (speed - 1100) / 600)));

    return {
      group,
      trail: trail.mesh,
      bounce(normal, impact) {
        squash = Math.min(0.4, impact / 1400);
        squashAxis.set(normal.x, normal.y, normal.z);
        age = 0;
      },
      // state: { position, velocity, onGround, curving, held }
      update(state, camera, dt) {
        const { position, velocity } = state;
        group.position.set(position.x, position.y, position.z);
        const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
        if (speed > 1) {
          axis.set(velocity.z, 0, -velocity.x).normalize();
          const rate = state.curving ? 3 : state.onGround ? 1 : 0.4;
          spin.premultiply(turn.setFromAxisAngle(axis, (speed / radius) * dt * rate));
        }

        age += dt;
        const jelly = squash * Math.cos(age * 32) * Math.exp(-age * 11);
        let stretch = 1 - jelly;
        if (Math.abs(jelly) > 0.02) {
          axis.copy(squashAxis);
        } else if (speed > 700) {
          axis.set(velocity.x, velocity.y, velocity.z).normalize();
          stretch = 1 + Math.min(0.28, (speed - 700) / 3500);
        } else {
          axis.copy(up);
          stretch = 1;
        }
        shape.quaternion.setFromUnitVectors(up, axis);
        shape.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch));
        ball.quaternion.copy(shape.quaternion).invert().multiply(spin);

        const color = state.curving ? new THREE.Color(0xa45cff) : heat(speed);
        if (state.held) material.emissive.set(0xff8a1f).multiplyScalar(0.3);
        else material.emissive.copy(color).multiplyScalar(speed > 600 ? 0.35 : 0);
        trail.update(position, camera.position, color, radius * 0.9, dt, speed > 450);
      },
      clear: trail.clear,
    };
  }

  // A tapering ribbon through the last fraction of a second of positions.
  function buildTrail(THREE) {
    const COUNT = 40;
    const LIFE = 0.25; // seconds
    const geometry = new THREE.BufferGeometry();
    const positions = new THREE.BufferAttribute(new Float32Array(COUNT * 2 * 3), 3);
    const colors = new THREE.BufferAttribute(new Float32Array(COUNT * 2 * 4), 4);
    geometry.setAttribute('position', positions);
    geometry.setAttribute('color', colors);
    geometry.setIndex(Array.from({ length: COUNT - 1 }, (_, i) => i * 2)
      .flatMap((a) => [a, a + 1, a + 2, a + 2, a + 1, a + 3]));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    mesh.frustumCulled = false;
    let points = [];
    let clock = 0;
    const side = new THREE.Vector3();
    const view = new THREE.Vector3();

    return {
      mesh,
      clear() { points = []; mesh.visible = false; },
      update(position, eye, color, width, dt, active) {
        clock += dt;
        if (active && dt > 0) points.unshift({ at: new THREE.Vector3(position.x, position.y, position.z), time: clock });
        points = points.filter((p) => clock - p.time <= LIFE).slice(0, COUNT);
        mesh.visible = points.length > 1;
        if (!mesh.visible) return;
        for (let i = 0; i < COUNT; i++) {
          const k = Math.min(i, points.length - 1);
          const { at, time } = points[k];
          const fade = 1 - (clock - time) / LIFE;
          side.subVectors(points[Math.max(0, k - 1)].at, points[Math.min(points.length - 1, k + 1)].at)
            .cross(view.subVectors(eye, at)).normalize().multiplyScalar(width * fade);
          positions.setXYZ(i * 2, at.x + side.x, at.y + side.y, at.z + side.z);
          positions.setXYZ(i * 2 + 1, at.x - side.x, at.y - side.y, at.z - side.z);
          for (const j of [i * 2, i * 2 + 1]) colors.setXYZW(j, color.r, color.g, color.b, 0.7 * fade);
        }
        positions.needsUpdate = true;
        colors.needsUpdate = true;
      },
    };
  }

  // A straw dummy on a post. hit() rocks it; update() lets it spring back upright.
  function buildDummy(THREE, at) {
    const group = new THREE.Group();
    group.position.set(at.x, at.y, at.z);
    const lambert = (color) => new THREE.MeshLambertMaterial({ color });
    const wood = lambert(0x6b4a2b);
    const straw = lambert(0xd9b86c);
    const rope = lambert(0x8a6a3d);
    const red = lambert(0xc0392b);
    const add = (geometry, material, x, y, z, parent = group) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    add(new THREE.CylinderGeometry(20, 24, 5, 20), wood, 0, 2.5, 0);

    const body = new THREE.Group();
    group.add(body);
    add(new THREE.CylinderGeometry(4, 4, 30, 8), wood, 0, 17, 0, body);
    add(new THREE.CylinderGeometry(13, 10, 30, 16), straw, 0, 45, 0, body);
    add(new THREE.CylinderGeometry(3, 3, 52, 8), wood, 0, 52, 0, body).rotation.x = Math.PI / 2;
    add(new THREE.SphereGeometry(10, 20, 14), straw, 0, 70, 0, body);
    for (const y of [34, 56, 62]) add(new THREE.TorusGeometry(y === 62 ? 6 : 12, 1.2, 6, 24), rope, 0, y, 0, body).rotation.x = Math.PI / 2;
    // A target on the chest, facing the spawn point (-x).
    for (const [r, material, x] of [[8, red, -12.6], [5, straw, -12.9], [2.2, red, -13.2]]) {
      add(new THREE.CircleGeometry(r, 24), material, x, 45, 0, body).rotation.y = -Math.PI / 2;
    }

    let tiltX = 0;
    let tiltZ = 0;
    let spinX = 0;
    let spinZ = 0;
    return {
      group,
      hit(direction, strength) {
        spinX += direction.z * strength;
        spinZ -= direction.x * strength;
      },
      update(dt) {
        for (let left = Math.min(dt, 0.1); left > 0; left -= 0.008) {
          const step = Math.min(left, 0.008);
          spinX += (-220 * tiltX - 6 * spinX) * step;
          spinZ += (-220 * tiltZ - 6 * spinZ) * step;
          tiltX += spinX * step;
          tiltZ += spinZ * step;
        }
        body.rotation.set(tiltX, 0, tiltZ);
      },
    };
  }

  // A glowing teleporter pad with a floating sign.
  function buildPad(THREE, at, color, text) {
    const group = new THREE.Group();
    group.position.set(at.x, at.y, at.z);
    const glow = (opacity) => new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide,
    });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(34, 38, 3, 32), new THREE.MeshLambertMaterial({ color: 0x2a3040 }));
    disc.position.y = 1.5;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(30, 2.5, 8, 40), glow(1));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 3.5;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(28, 28, 90, 32, 1, true), glow(0.18));
    beam.position.y = 48;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const g = canvas.getContext('2d');
    g.textAlign = 'center';
    g.lineWidth = 6;
    g.strokeStyle = '#000c';
    g.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    for (const [line, size, y] of [['ARENA', 30, 36], [text, 44, 82]]) {
      g.font = `bold ${size}px Segoe UI, sans-serif`;
      g.strokeText(line, 128, y);
      g.fillText(line, 128, y);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true }));
    sign.scale.set(80, 30, 1);
    sign.position.y = 115;
    group.add(disc, ring, beam, sign);
    return {
      group,
      update(time) {
        ring.scale.setScalar(1 + Math.sin(time * 3) * 0.04);
        beam.material.opacity = 0.14 + Math.sin(time * 4) * 0.05;
      },
    };
  }

  // The AI knight. Its sword arm winds back and sweeps across as it swings.
  function buildBot(THREE) {
    const group = new THREE.Group();
    const lambert = (color) => new THREE.MeshLambertMaterial({ color });
    const armor = lambert(0x8b93a3);
    const dark = lambert(0x2b303b);
    const accent = lambert(0x46d96b);
    const steel = lambert(0xe6ebf2);
    const add = (geometry, material, x, y, z, parent = group) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    // Faces -z, like the player at yaw 0.
    const body = new THREE.Group();
    group.add(body);
    for (const x of [-7, 7]) add(new THREE.BoxGeometry(9, 28, 10), dark, x, 14, 0, body);
    add(new THREE.BoxGeometry(26, 26, 16), armor, 0, 41, 0, body);
    add(new THREE.BoxGeometry(27, 6, 17), accent, 0, 34, 0, body);
    add(new THREE.SphereGeometry(10, 16, 12), armor, 0, 64, 0, body);
    add(new THREE.BoxGeometry(14, 3, 2), dark, 0, 65, -9.5, body);
    add(new THREE.ConeGeometry(4, 12, 8), accent, 0, 77, 0, body);
    for (const x of [-17, 17]) add(new THREE.SphereGeometry(6, 10, 8), accent, x, 52, 0, body);

    const arm = new THREE.Group();
    arm.position.set(14, 46, -4);
    body.add(arm);
    add(new THREE.BoxGeometry(5, 5, 18), armor, 0, 0, -8, arm);
    add(new THREE.BoxGeometry(3, 3, 10), dark, 0, 0, -20, arm);
    add(new THREE.BoxGeometry(14, 3, 3), dark, 0, 0, -26, arm);
    add(new THREE.BoxGeometry(4, 1.5, 46), steel, 0, 0, -50, arm);

    let lean = 0;
    return {
      group,
      setColor(color) { accent.color.set(color); },
      // swing: the AI's current swing or null; windup: its length in seconds.
      update(bot, yaw, swing, windup, dt) {
        group.position.set(bot.pos.x, bot.pos.y, bot.pos.z);
        group.rotation.y = yaw;
        const moving = Math.min(1, Math.hypot(bot.vel.x, bot.vel.z) / 300);
        lean += (-(bot.knocked > 0 ? -0.6 : moving * 0.15) - lean) * Math.min(1, dt * 8);
        body.rotation.x = lean;
        let sweep = -0.3;
        let lift = 0.5;
        if (swing) {
          const side = swing.side;
          if (swing.t < windup) {
            const k = Math.min(1, swing.t / windup);
            sweep = -0.3 + side * 2.1 * k;
            lift = 0.5 - 0.3 * k;
          } else {
            const k = Math.min(1, (swing.t - windup) / 0.15);
            sweep = side * (1.8 - 3.6 * k);
            lift = 0.1;
          }
        }
        arm.rotation.set(lift, sweep, 0);
        accent.emissive.setScalar(swing && swing.t < windup && Math.sin(swing.t * 30) > 0 ? 0.25 : 0);
      },
    };
  }

  G1.props = { buildBall, buildDummy, buildPad, buildBot };
})();
