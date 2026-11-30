import { DoubleSide, MeshBasicMaterial } from 'three';

export function aimConeRenderBounds(range: number, halfAngle: number) {
  if (!Number.isFinite(range) || range <= 0) throw new RangeError('Aim cone range must be positive');
  if (!Number.isFinite(halfAngle) || halfAngle <= 0 || halfAngle >= Math.PI) throw new RangeError('Aim cone half-angle is invalid');
  const feather = Math.max(0.12, Math.min(0.24, range * 0.022));
  return { range: range + feather, halfAngle: halfAngle + Math.atan(feather / range), feather };
}

export function createAimConeMaterial(range: number, halfAngle: number, color: string) {
  const bounds = aimConeRenderBounds(range, halfAngle);
  const material = new MeshBasicMaterial({ color, transparent: true, opacity: 1, side: DoubleSide, depthWrite: false });
  material.onBeforeCompile = shader => {
    shader.uniforms.aimRange = { value: range };
    shader.uniforms.aimHalfAngle = { value: halfAngle };
    shader.uniforms.aimFeather = { value: bounds.feather };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aimLocalPosition;\nvarying vec2 vAimLocalPosition;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAimLocalPosition = aimLocalPosition.xy;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vAimLocalPosition;\nuniform float aimRange;\nuniform float aimHalfAngle;\nuniform float aimFeather;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float aimRadius = length(vAimLocalPosition);
        float aimAngle = abs(atan(vAimLocalPosition.x, vAimLocalPosition.y));
        float aimOuterDistance = aimRange - aimRadius;
        float aimSideDistance = (aimHalfAngle - aimAngle) * max(aimRadius, 0.001);
        float aimEdgeDistance = min(aimOuterDistance, aimSideDistance);
        float aimFill = smoothstep(-aimFeather, 0.0, aimEdgeDistance);
        float aimGlowWindow = smoothstep(-aimFeather, -aimFeather * 0.55, aimEdgeDistance);
        float aimGlow = aimGlowWindow * exp(-abs(aimEdgeDistance) / (aimFeather * 0.58));
        diffuseColor.a *= min(0.94, aimFill * 0.20 + aimGlow * 0.72);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), aimFill * 0.32);
        diffuseColor.rgb *= 1.0 + aimGlow * 0.45;`);
  };
  material.customProgramCacheKey = () => 'aim-cone-soft-edge-v1';
  return material;
}
