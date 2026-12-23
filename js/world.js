// Builds the Three.js scene for a map.
(() => {
  const G1 = (window.G1 = window.G1 || {});

  // Developer-texture look: one texture tile is 128 units with a 32 unit grid.
  const STYLES = {
    floor: ['#8a8f98', '#c9ced6'],
    crate: ['#d9822b', '#ffc27a'],
    concrete: ['#6f7682', '#aab2bf'],
    surf: ['#2f6fb5', '#8cc4ff'],
    distant: ['#54606f', '#7d8999'],
    arena: ['#c7ccd6', '#ffffff'],
  };

  function gridTexture(THREE, [base, line], anisotropy) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const g = canvas.getContext('2d');
    g.fillStyle = base;
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillRect(0, 0, 128, 128);
    g.fillRect(128, 128, 128, 128);
    g.strokeStyle = line;
    g.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) {
      g.globalAlpha = i % 256 === 0 ? 1 : 0.25;
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, 256);
      g.moveTo(0, i);
      g.lineTo(256, i);
      g.stroke();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(1 / 128, 1 / 128);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = anisotropy;
    return texture;
  }

  function createSky(THREE) {
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 dir;
        void main() {
          dir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec3 dir;
        void main() {
          float h = normalize(dir).y;
          vec3 horizon = vec3(0.48, 0.66, 0.89);
          vec3 color = h > 0.0
            ? mix(horizon, vec3(0.02, 0.11, 0.48), pow(h, 0.6))
            : mix(horizon, vec3(0.01, 0.015, 0.04), pow(-h, 0.5));
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(10000, 32, 16), material);
    sky.renderOrder = -1;
    return sky;
  }

  // The volleyball net (posts, tape and mesh) and painted court lines.
  function buildCourt(THREE, arena) {
    const group = new THREE.Group();
    const { center, half, net } = arena;
    const height = net.top - center.y;
    const width = half * 2;

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const g = canvas.getContext('2d');
    g.strokeStyle = '#1d2430';
    g.lineWidth = 5;
    g.strokeRect(0, 0, 64, 64);
    const weave = new THREE.CanvasTexture(canvas);
    weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
    weave.colorSpace = THREE.SRGBColorSpace;
    weave.repeat.set(width / 14, (height - 30) / 14);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height - 30), new THREE.MeshBasicMaterial({
      map: weave, transparent: true, side: THREE.DoubleSide, depthWrite: false,
    }));
    mesh.rotation.y = Math.PI / 2;
    mesh.position.set(net.x, center.y + 30 + (height - 30) / 2, center.z);

    const solid = (w, h, d, color, x, y, z) => {
      const part = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
      part.position.set(x, y, z);
      part.castShadow = true;
      group.add(part);
    };
    solid(5, 10, width, 0xffffff, net.x, net.top - 5, center.z); // top tape
    solid(3, 3, width, 0x1d2430, net.x, center.y + 30, center.z);
    for (const z of [center.z - half, center.z + half]) solid(10, height + 10, 10, 0x39465c, net.x, center.y + (height + 10) / 2, z);

    // Lines sit just above the floor.
    const paint = new THREE.MeshBasicMaterial({ color: 0x2f7fd1 });
    const line = (x, z, w, d) => {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(w, d), paint);
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(center.x + x, center.y + 0.4, center.z + z);
      group.add(stripe);
    };
    const edge = half - 8;
    for (const s of [-1, 1]) {
      line(s * edge, 0, 10, edge * 2);
      line(0, s * edge, edge * 2, 10);
      line(s * 230, 0, 6, edge * 2);
    }
    line(0, 0, 10, edge * 2);
    group.add(mesh);
    return group;
  }

  function buildWorld(THREE, renderer, map) {
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xb8d4f2, 3000, 11000);
    scene.add(buildCourt(THREE, map.arena));

    const anisotropy = renderer.capabilities.getMaxAnisotropy();
    const materials = {};
    for (const [name, style] of Object.entries(STYLES)) {
      materials[name] = new THREE.MeshLambertMaterial({ map: gridTexture(THREE, style, anisotropy) });
    }
    const edgeMaterial = new THREE.LineBasicMaterial({ color: 0x1c222c });

    const addBrush = ({ profile, z0, z1, material }, shadows = true) => {
      const shape = new THREE.Shape(profile.map(([x, y]) => new THREE.Vector2(x, y)));
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false });
      geometry.translate(0, 0, z0);
      const mesh = new THREE.Mesh(geometry, materials[material]);
      mesh.castShadow = mesh.receiveShadow = shadows;
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry), edgeMaterial));
      scene.add(mesh);
    };
    map.brushes.filter((brush) => brush.material !== 'hidden').forEach((brush) => addBrush(brush));

    // Far-off slabs give a sense of altitude and speed.
    const { box } = G1.movement;
    for (const [x, y, z, w, d] of [
      [-3200, -500, -2400, 900, 600], [2900, 300, -3300, 600, 800], [3800, -900, 1900, 1000, 700],
      [-2500, 500, 3100, 500, 500], [600, -1600, -600, 700, 900], [-4600, 100, 600, 800, 400],
    ]) {
      addBrush(box(x, y - 120, z, x + w, y, z + d, 'distant'), false);
    }

    scene.add(new THREE.HemisphereLight(0xdcebff, 0x4a4238, 1.7));
    const sun = new THREE.DirectionalLight(0xfff1d6, 1.9);
    sun.position.set(1100, 1800, 700);
    sun.target.position.set(300, 0, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -1100, right: 1100, top: 1100, bottom: -1100, near: 100, far: 4500 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 2;
    scene.add(sun, sun.target);

    // Shadows cover the area around the player, on whichever map they're on.
    const followShadows = (at) => {
      sun.target.position.set(at.x, at.y - 64, at.z);
      sun.position.copy(sun.target.position).add(new THREE.Vector3(800, 1800, 700));
    };

    const sky = createSky(THREE);
    scene.add(sky);

    return { scene, sky, followShadows };
  }

  G1.buildWorld = buildWorld;
  G1.createSky = createSky;
})();
