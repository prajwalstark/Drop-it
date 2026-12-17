// @ts-nocheck: public/three.js is a minified bundle, so its types cannot be read.
import { useLayoutEffect, useRef } from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import * as THREE from "../../public/three.js";
import { buildGlobe, createPin, spot } from "../../public/globe.js";
import { createPaper, planeGeometry } from "../../public/paper.js";
import world from "../../public/world.json";

// The same paper, globe and planes as on the site, placed in pixels of this 1440 x 1080 picture.
export const LAPTOP = { x: 470, y: 480 };
export const PHONE = { x: 1205, y: 545 };
const GLOBE = { x: 760, y: 600, r: 345 };
const FROM = { city: "London", country: "United Kingdom", lat: 51.51, lon: -0.13 };
const TO = { city: "Bengaluru", country: "India", lat: 12.97, lon: 77.59 };
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const glide = { ...clamp, easing: Easing.bezier(0.45, 0, 0.2, 1) };
// The camera is 4200 away, so what stands closer or further is moved in or out to land on the same pixel.
const place = (x: number, y: number, z = 0) => new THREE.Vector3((x - 720) * (1 - z / 4200), (540 - y) * (1 - z / 4200), z);

function aim(forward: any, up: any, bank = 0) {
  const y = forward.clone().normalize(), x = new THREE.Vector3().crossVectors(y, up).normalize(), z = new THREE.Vector3().crossVectors(x, y);
  if (bank) { x.applyAxisAngle(y, bank); z.applyAxisAngle(y, bank); }
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

function build(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(1440, 1080, false);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(2 * Math.atan(540 / 4200) * 180 / Math.PI, 1440 / 1080, 10, 9000);
  camera.position.set(0, 0, 4200);
  const sun = new THREE.DirectionalLight(0xffffff, 1.7), blush = new THREE.DirectionalLight(0xffd3ea, 0.45);
  sun.position.set(-3, 4, 4);
  blush.position.set(4, -1, 2);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb4b0ea, 2.1), sun, blush);

  const { globe } = buildGlobe(world);
  globe.position.copy(place(GLOBE.x, GLOBE.y, -500));
  globe.scale.setScalar(GLOBE.r);
  const pins = [FROM, TO].map((where) => { const pin = createPin(); globe.add(pin.pin); pin.place(where); return pin; });
  scene.add(globe);

  const a = spot(FROM.lat, FROM.lon), b = spot(TO.lat, TO.lon), angle = a.angleTo(b), points = [];
  for (let i = 0; i <= 90; i++) {
    const t = i / 90;
    points.push(a.clone().multiplyScalar(Math.sin((1 - t) * angle)).addScaledVector(b, Math.sin(t * angle)).normalize().multiplyScalar(1.07 + Math.sin(t * Math.PI) * 0.24));
  }
  const route = new THREE.CatmullRomCurve3(points);
  const trail = new THREE.Mesh(new THREE.TubeGeometry(route, 200, 0.008, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  globe.add(trail);

  const flock = new THREE.InstancedMesh(planeGeometry(), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.12, roughness: 0.9, flatShading: true, side: THREE.DoubleSide }), 90);
  flock.frustumCulled = false;
  scene.add(flock);
  const letter = createPaper();
  scene.add(letter.paper);
  return { renderer, scene, camera, globe, pins, route, trail, flock, letter, printed: "" };
}

export const World: React.FC = () => {
  const ref = useRef<HTMLCanvasElement>(null);
  const kit = useRef<ReturnType<typeof build> | null>(null);
  const s = useCurrentFrame() / 60;

  useLayoutEffect(() => {
    const k = (kit.current ??= build(ref.current!));
    const turn = (s / 13) * Math.PI * 2; // everything that repeats fits the 13 seconds, so the loop has no jump

    const near = interpolate(s, [6.5, 7.3, 11.4, 12.1], [0, 1, 1, 0], glide); // the globe is there for the flight only
    k.globe.visible = near > 0.01;
    k.globe.scale.setScalar(GLOBE.r * Math.max(near, 0.01));
    k.globe.rotation.set(0.42, -0.72 + Math.sin(turn) * 0.12, 0);
    k.globe.updateMatrixWorld();
    const show = interpolate(s, [7.1, 7.6, 11.2, 11.6], [0, 1, 1, 0], clamp);
    for (const pin of k.pins) pin.update(s * (5 / 3) * (12 / 13), 1, show);

    const t = interpolate(s, [7.5, 10], [0, 1], clamp);
    k.trail.visible = show > 0.02 && t > 0;
    k.trail.geometry.setDrawRange(0, Math.floor(200 * t) * 36);

    const dummy = new THREE.Object3D();
    for (let i = 0; i < 90; i++) {
      const n = (j: number) => { const v = Math.sin((i + 1) * j) * 43758.5453; return v - Math.floor(v); };
      const lean = new THREE.Quaternion().setFromEuler(new THREE.Euler(...([[0.35, 0, 0.2], [-0.5, 0, 0.45], [1.15, 0, -0.25]][i % 3] as [number, number, number])));
      const at = Math.floor(n(12.9) * 3) * 2.1 + n(78.2) * 1.2 + turn + (i % 3), r = GLOBE.r * (1.4 + (i % 3) * 0.16 + n(5.7) * 0.3);
      const p = new THREE.Vector3(Math.cos(at) * r, (n(9.3) - 0.5) * 0.5 * GLOBE.r, Math.sin(at) * r).applyQuaternion(lean);
      const ahead = new THREE.Vector3(-Math.sin(at), 0, Math.cos(at)).applyQuaternion(lean);
      dummy.position.copy(p).add(k.globe.position);
      dummy.quaternion.copy(aim(ahead, p.clone().normalize(), Math.sin(turn * 3 + i) * 0.3));
      dummy.scale.setScalar(GLOBE.r * (0.02 + n(4.4) * 0.015));
      dummy.updateMatrix();
      k.flock.setMatrixAt(i, dummy.matrix);
    }
    k.flock.instanceMatrix.needsUpdate = true;

    // The letter: blank, written on, folded, flown, unfolded on the phone
    const written = s > 1.95 && s < 12.25, delivered = s > 10 && written;
    const key = `${written}${delivered}`;
    if (key !== k.printed) {
      k.printed = key;
      k.letter.print(written ? { from: FROM, files: [{ name: "holiday.mp4" }], creased: delivered, delivered } : { files: [] });
    }
    k.letter.fold(interpolate(s, [2.6, 4.8, 10.1, 11], [0, 1, 1, 0], clamp));

    const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.05, Math.sin(turn * 2) * 0.06, Math.sin(turn * 3) * 0.015));
    const resting = aim(new THREE.Vector3(0.8, 0.34, 0.3), new THREE.Vector3(-0.16, 0.62, 0.95), Math.sin(turn * 4) * 0.15);
    const desk = place(LAPTOP.x, LAPTOP.y + Math.sin(turn * 4) * 8, 260), palm = place(PHONE.x, PHONE.y + 10, 260);
    const path = k.globe.localToWorld(k.route.getPoint(t)), next = k.globe.localToWorld(k.route.getPoint(Math.min(1, t + 0.02)));
    if (t > 0.97) next.copy(path).multiplyScalar(2).sub(k.globe.localToWorld(k.route.getPoint(t - 0.02)));
    const up = path.clone().sub(k.globe.position).normalize();
    const flying = aim(next.sub(path), up, Math.sin(turn * 6) * 0.2);
    path.addScaledVector(up, 24);

    const { paper } = k.letter;
    const away = interpolate(s, [7.1, 7.8], [0, 1], glide), home = interpolate(s, [9.9, 10.6], [0, 1], glide);
    if (s > 12.25) {
      paper.position.copy(desk);
      paper.quaternion.copy(flat);
    } else {
      paper.position.copy(desk).lerp(path, away).lerp(palm, home);
      paper.quaternion.copy(flat).slerp(resting, interpolate(s, [3.6, 4.9], [0, 1], glide)).slerp(flying, away).slerp(flat, home);
    }
    const size = interpolate(s, [2.6, 4.8, 7.1, 7.8, 9.9, 10.8], [146, 108, 108, 68, 68, 116], glide);
    paper.scale.setScalar(s > 12.25 ? interpolate(s, [12.3, 12.95], [0.01, 146], { ...clamp, easing: Easing.spring({ damping: 13 }) }) : size * interpolate(s, [11.95, 12.24], [1, 0.01], glide));
    k.renderer.render(k.scene, k.camera);
  });

  return <canvas ref={ref} width={1440} height={1080} style={{ position: "absolute", inset: 0 }} />;
};
