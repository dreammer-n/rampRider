import * as THREE from 'three';
import { Rng } from '../core/rng';

/** Concrete look v1: grey slabs with joints, hairline cracks, stains and skid marks. One 512² canvas texture. */
function concreteCanvas(seed: number): HTMLCanvasElement {
  const N = 512;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const r = new Rng(seed);

  g.fillStyle = '#b4b4af';
  g.fillRect(0, 0, N, N);
  // slab-to-slab tone variation (2x2 slabs per tile = 2 m slabs on a 4 m texture repeat)
  for (let y = 0; y < 2; y++)
    for (let x = 0; x < 2; x++) {
      const v = 176 + r.int(-12, 12);
      g.fillStyle = `rgb(${v},${v},${v - 4})`;
      g.fillRect(x * 256, y * 256, 256, 256);
    }
  // soft stains
  for (let i = 0; i < 40; i++) {
    const x = r.next() * N, y = r.next() * N, rad = 10 + r.next() * 70;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    const dark = r.next() < 0.7;
    gr.addColorStop(0, dark ? 'rgba(60,58,52,0.18)' : 'rgba(200,198,190,0.14)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) { g.save(); g.translate(ox, oy); g.fillRect(x - rad, y - rad, 2 * rad, 2 * rad); g.restore(); }
  }
  // skid marks (long dark streaks along v)
  for (let i = 0; i < 4; i++) {
    const x = 120 + r.next() * 270, w = 6 + r.next() * 8;
    const gr = g.createLinearGradient(x - w, 0, x + w, 0);
    gr.addColorStop(0, 'rgba(25,25,25,0)'); gr.addColorStop(0.5, `rgba(25,25,25,${0.08 + r.next() * 0.1})`); gr.addColorStop(1, 'rgba(25,25,25,0)');
    g.fillStyle = gr;
    g.fillRect(x - w, 0, 2 * w, N);
  }
  // fine grain
  const img = g.getImageData(0, 0, N, N), p = img.data;
  for (let i = 0; i < p.length; i += 4) {
    const n = (r.next() - 0.5) * 26 + (r.next() < 0.01 ? -40 : 0);
    p[i] += n; p[i + 1] += n; p[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  // hairline cracks (random walks)
  g.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    let x = r.next() * N, y = r.next() * N, a = r.next() * Math.PI * 2;
    g.strokeStyle = `rgba(35,35,33,${0.35 + r.next() * 0.3})`;
    g.lineWidth = 0.8 + r.next() * 1.2;
    g.beginPath(); g.moveTo(x, y);
    const steps = 10 + r.int(0, 25);
    for (let k = 0; k < steps; k++) { a += (r.next() - 0.5) * 1.1; x += Math.cos(a) * 6; y += Math.sin(a) * 6; g.lineTo(x, y); }
    g.stroke();
  }
  // expansion joints between slabs (dark groove + light edge)
  for (const t of [0, 256]) {
    g.fillStyle = 'rgba(40,40,40,0.75)'; g.fillRect(t, 0, 3, N); g.fillRect(0, t, N, 3);
    g.fillStyle = 'rgba(220,220,215,0.25)'; g.fillRect(t + 3, 0, 1, N); g.fillRect(0, t + 3, N, 1);
  }
  return c;
}

export interface TrackMaterials {
  concrete: THREE.MeshStandardMaterial;
  stripe: THREE.MeshStandardMaterial;
}

export function createTrackMaterials(maxAniso: number): TrackMaterials {
  const tex = new THREE.CanvasTexture(concreteCanvas(1234));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, maxAniso);
  tex.generateMipmaps = true;
  const concrete = new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, roughness: 0.92, metalness: 0, vertexColors: true });
  concrete.name = 'concrete';
  const stripe = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, vertexColors: true });
  stripe.name = 'stripe';
  return { concrete, stripe };
}
