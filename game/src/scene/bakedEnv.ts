import * as THREE from 'three';

/**
 * The sky's PBR environment map, baked by scripts/bake_env.mjs (three.js PMREM output: a cube map with prefiltered
 * mip levels) instead of running PMREM at startup (≈ 1 s of shader compiling on Windows, a stall on phones).
 * Atlas layout: one row per mip level, the six faces side by side, rows in GL order, sRGB 8-bit (see the script).
 * The result is flagged as a PMREM texture, so materials sample it exactly like the generator's own output.
 */
export async function loadBakedEnv(url: string): Promise<THREE.CompressedCubeTexture> {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const size = bmp.width / 6;
  // a CPU-backed canvas (willReadFrequently): reading the pixels back is a plain copy, no GPU readback
  const cv = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const faces = Array.from({ length: 6 }, () => ({ width: size, height: size, mipmaps: [] as { data: Uint8Array; width: number; height: number }[] }));
  for (let s = size, y = 0; s >= 1 && y + s <= cv.height; y += s, s >>= 1) {
    for (let f = 0; f < 6; f++) {
      const px = ctx.getImageData(f * s, y, s, s).data;
      faces[f].mipmaps.push({ data: new Uint8Array(px.buffer, px.byteOffset, px.byteLength), width: s, height: s });
    }
  }
  const tex = new THREE.CompressedCubeTexture(faces as unknown as THREE.CompressedTexture[], THREE.RGBAFormat as unknown as THREE.CompressedPixelFormat, THREE.UnsignedByteType);
  // (RGBA with plain bytes: three uploads it with texSubImage2D, not as a compressed format)
  tex.colorSpace = THREE.SRGBColorSpace;          // sampled as linear (SRGB8_ALPHA8), like the half-float original
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.isPMREMTexture = true;
  tex.name = 'PMREM';
  tex.needsUpdate = true;
  return tex;
}
