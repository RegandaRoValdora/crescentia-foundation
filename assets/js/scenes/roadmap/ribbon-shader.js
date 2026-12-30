/**
 * Silk serpentine ribbon shaders for `/roadmap.html`.
 *
 * Expected uniforms:
 * - `uTime`         (float): elapsed seconds
 * - `uDrawProgress` (float): scroll-draw reveal in [0, 1]
 * - `uCurrentU`     (float): arc-length u parameter of island 05 (`CURRENT`)
 * - `uActiveU`      (float): hovered/focused island u in [0, 1], or -1.0 when none
 */

export const ribbonVertex = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const ribbonFragment = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uDrawProgress;
  uniform float uCurrentU;
  uniform float uActiveU;

  varying vec2 vUv;

  void main() {
    float u = clamp(vUv.x, 0.0, 1.0);
    float v = clamp(vUv.y, 0.0, 1.0);

    // Smooth anti-aliased cross-section (v=0.5 is ribbon centerline)
    float dist = abs(v - 0.5) * 2.0;
    float edgeMask = 1.0 - smoothstep(0.56, 1.0, dist);
    if (edgeMask < 0.004) discard;

    // Delicate inner satin core thread for tactile silk finish
    float coreThread = 1.0 - smoothstep(0.0, 0.34, dist);

    // Soft Blush (#F4E6E6) -> Blush Gold (#E2B6A6) -> Dusty Rose (#D89D9D)
    vec3 colBlush     = vec3(0.957, 0.902, 0.902);
    vec3 colBlushGold = vec3(0.886, 0.714, 0.651);
    vec3 colDustyRose = vec3(0.847, 0.616, 0.616);
    vec3 colIvory     = vec3(1.000, 0.978, 0.955);

    vec3 gradCol = u < 0.48
      ? mix(colBlush, colBlushGold, smoothstep(0.0, 0.48, u))
      : mix(colBlushGold, colDustyRose, smoothstep(0.48, 1.0, u));

    // Gentle moving silk sheen along the ribbon
    float sheen = 0.5 + 0.5 * sin(u * 26.0 - uTime * 0.85);
    gradCol = mix(gradCol, colIvory, coreThread * (0.28 + sheen * 0.14));

    // Scroll-draw reveal with delicate luminous nib right at the draw head
    float drawEdge = clamp(uDrawProgress, 0.0, 1.0);
    float drawMask = smoothstep(drawEdge + 0.016, drawEdge - 0.004, u);
    float nibActive = step(0.008, drawEdge) * (1.0 - smoothstep(0.992, 1.0, drawEdge));
    float nibGlow = exp(-pow((u - drawEdge) / 0.018, 2.0)) * nibActive;

    // Gentle fade past uCurrentU (05) so planned steps read lighter & airier
    float futureFade = smoothstep(uCurrentU - 0.012, uCurrentU + 0.055, u);
    vec3 futureTint = mix(gradCol, vec3(0.945, 0.906, 0.896), 0.36);
    vec3 baseCol = mix(gradCol, futureTint, futureFade);

    // Traveling ivory light bead looping smoothly from 01 (u=0) -> 05 (uCurrentU)
    float spanEnd = max(uCurrentU, 0.08);
    float beadPhase = fract(uTime * 0.16);
    float beadPos = beadPhase * spanEnd;
    float beadFadeEnds = smoothstep(0.0, 0.09, beadPhase) * (1.0 - smoothstep(0.88, 1.0, beadPhase));
    float beadDist = u - beadPos;
    float beadCore = exp(-pow(beadDist / 0.016, 2.0));
    float beadTail = exp(-pow(max(0.0, -beadDist) / 0.052, 2.0)) * step(beadDist, 0.0);
    float beadClip = 1.0 - smoothstep(spanEnd - 0.004, spanEnd + 0.014, u);
    float bead = (beadCore * 0.92 + beadTail * 0.34) * beadFadeEnds * beadClip * (0.45 + 0.55 * coreThread);

    // Hover / focus segment highlight around uActiveU
    float hoverOn = step(0.0, uActiveU);
    float hoverBand = exp(-pow((u - uActiveU) / 0.052, 2.0)) * hoverOn;
    float hoverCore = exp(-pow((u - uActiveU) / 0.022, 2.0)) * hoverOn * coreThread;

    // Softly lighten future segments while preserving completed richness
    float baseAlpha = mix(0.88, 0.42, futureFade);
    float alpha = edgeMask * drawMask * clamp(baseAlpha + hoverBand * 0.44 + bead * 0.40 + nibGlow * 0.35, 0.0, 0.98);

    // Taper smoothly at the very start & very end caps
    float endCaps = smoothstep(0.0, 0.006, u) * smoothstep(1.0, 0.994, u);
    alpha *= endCaps;
    if (alpha < 0.004) discard;

    vec3 finalCol = baseCol;
    finalCol = mix(finalCol, colIvory, bead * 0.85);
    finalCol += vec3(0.14, 0.09, 0.07) * hoverBand + colIvory * (hoverCore * 0.45 + nibGlow * 0.42);

    gl_FragColor = vec4(clamp(finalCol, 0.0, 1.0), alpha);
  }
`;
