import * as THREE from 'three';

/**
 * Subtle brushed blush-gold (#E2B6A6) orbital ring(s) floating calmly around
 * `about-04.webp` (Section 2, 4th pillar). Gently accelerates & tilts toward
 * the pointer when its parent column is hovered.
 */
export function initAboutOrbit(stage) {
  const element = document.querySelector('[data-gl-scene="about-orbit"]');
  if (!element || !stage?.isSupported()) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
  camera.position.set(0, 0.15, 5.2);

  // Soft warm-ivory & blush-gold studio lighting
  const hemiLight = new THREE.HemisphereLight(0xfcf9f6, 0xf4e6e6, 2.2);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff6ee, 2.6);
  keyLight.position.set(4, 5, 4);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xe2b6a6, 2.0);
  rimLight.position.set(-4, -2, 3);
  scene.add(rimLight);

  const group = new THREE.Group();
  scene.add(group);

  // Primary brushed blush-gold orbital ring
  const primaryGeo = new THREE.TorusGeometry(1.18, 0.015, 20, 128);
  const primaryMat = new THREE.MeshStandardMaterial({
    color: 0xe2b6a6,
    emissive: 0x9e5e5e,
    emissiveIntensity: 0.16,
    metalness: 0.86,
    roughness: 0.28,
    transparent: true,
    opacity: 0.92,
  });
  const primaryRing = new THREE.Mesh(primaryGeo, primaryMat);
  primaryRing.rotation.x = Math.PI * 0.36;
  primaryRing.rotation.y = Math.PI * 0.14;
  group.add(primaryRing);

  // Secondary delicate counter-tilted hairline ring
  const secondaryGeo = new THREE.TorusGeometry(1.38, 0.006, 12, 128);
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: 0xd89d9d,
    emissive: 0xd89d9d,
    emissiveIntensity: 0.18,
    metalness: 0.72,
    roughness: 0.34,
    transparent: true,
    opacity: 0.52,
  });
  const secondaryRing = new THREE.Mesh(secondaryGeo, secondaryMat);
  secondaryRing.rotation.x = -Math.PI * 0.28;
  secondaryRing.rotation.y = -Math.PI * 0.22;
  group.add(secondaryRing);

  // Tiny rose-gold orbiting bead accents riding along the rings
  const beadGeo = new THREE.SphereGeometry(0.036, 16, 16);
  const beadMat = new THREE.MeshStandardMaterial({
    color: 0xfcf9f6,
    emissive: 0xe2b6a6,
    emissiveIntensity: 0.75,
    metalness: 0.4,
    roughness: 0.2,
  });

  const bead1 = new THREE.Mesh(beadGeo, beadMat);
  bead1.position.set(1.18, 0, 0);
  primaryRing.add(bead1);

  const bead2 = new THREE.Mesh(beadGeo, beadMat);
  bead2.scale.setScalar(0.7);
  bead2.position.set(-1.38, 0, 0);
  secondaryRing.add(bead2);

  // Detect hover on parent column for smooth acceleration
  const hoverTarget =
    element.closest('.about-pillar, .about-col, .pillar-col, .about-item, article') || element;

  let isHovered = false;
  let speedMultiplier = 1.0;
  let angle1 = 0;
  let angle2 = 0;

  const onEnter = () => { isHovered = true; };
  const onLeave = () => { isHovered = false; };
  hoverTarget.addEventListener('pointerenter', onEnter);
  hoverTarget.addEventListener('pointerleave', onLeave);

  element.setAttribute('data-gl-ready', 'true');

  const record = stage.add({
    id: 'about-orbit',
    element,
    scene,
    camera,
    onResize(w, h) {
      camera.aspect = w / Math.max(h, 1);
      // Scale framing gently so the ring hugs tall or square columns cleanly
      const dist = camera.aspect < 0.85 ? 5.9 : 5.05;
      camera.position.z = dist;
      camera.updateProjectionMatrix();
    },
    update(time, pointer) {
      const targetSpeed = isHovered || pointer.hovering ? 2.65 : 1.0;
      speedMultiplier += (targetSpeed - speedMultiplier) * 0.05;

      const dt = pointer.dt || 0.016;
      angle1 += dt * 0.42 * speedMultiplier;
      angle2 -= dt * 0.28 * speedMultiplier;

      primaryRing.rotation.z = angle1;
      secondaryRing.rotation.z = angle2;

      // Subtle floating levitation + pointer lean
      group.position.y = Math.sin(time * 0.95) * 0.06;
      group.rotation.y += (pointer.lx * 0.24 - group.rotation.y) * 0.06;
      group.rotation.x += (-pointer.ly * 0.16 - group.rotation.x) * 0.06;

      primaryMat.opacity = isHovered ? 1.0 : 0.86;
      secondaryMat.opacity = isHovered ? 0.72 : 0.46;
    },
    dispose() {
      hoverTarget.removeEventListener('pointerenter', onEnter);
      hoverTarget.removeEventListener('pointerleave', onLeave);
      primaryGeo.dispose();
      primaryMat.dispose();
      secondaryGeo.dispose();
      secondaryMat.dispose();
      beadGeo.dispose();
      beadMat.dispose();
    },
  });

  return record ? { destroy: () => stage.remove(record) } : null;
}
