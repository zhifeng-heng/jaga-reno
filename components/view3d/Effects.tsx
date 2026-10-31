"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";

// Ambient occlusion darkens corners, skirting lines and the floor under furniture — the contact
// shading that makes a real-time interior stop looking like floating boxes.
// Glass and other transparent surfaces are left out so windows don't get a dark halo.
class InteriorAO extends GTAOPass {
  _overrideVisibility() {
    // @ts-expect-error -- private in the typings
    super._overrideVisibility();
    // @ts-expect-error -- private in the typings
    const hidden: THREE.Object3D[] = this._visibilityCache;
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && mesh.visible && (mesh.material as THREE.Material).transparent) {
        mesh.visible = false;
        hidden.push(mesh);
      }
    });
  }
}

export function Effects({ enabled }: { enabled: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);

  const composer = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    const c = new EffectComposer(gl, target);
    c.addPass(new RenderPass(scene, camera));
    const ao = new InteriorAO(scene, camera, 1, 1);
    ao.updateGtaoMaterial({ radius: 0.28, distanceExponent: 1.6, thickness: 0.5, scale: 1, samples: 16, distanceFallOff: 1 });
    ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 4, normalPhi: 4, radius: 8, rings: 2, samples: 24 });
    c.addPass(ao);
    c.addPass(new OutputPass());
    return c;
  }, [gl, scene, camera]);

  useEffect(() => {
    composer.setPixelRatio(dpr);
    composer.setSize(size.width, size.height);
  }, [composer, size, dpr]);
  useEffect(() => () => composer.dispose(), [composer]);

  useFrame(() => {
    if (enabled) composer.render();
  }, 1);
  return null;
}
