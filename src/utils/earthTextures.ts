import * as THREE from 'three';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import landAtlas from 'world-atlas/land-110m.json';

const MOUNTAIN_RANGES: Array<{ lon: number; lat: number; rLon: number; rLat: number; h: number }> = [
  { lon: -112, lat: 46, rLon: 9, rLat: 16, h: 0.34 }, // Rockies
  { lon: -69, lat: -18, rLon: 4, rLat: 20, h: 0.38 }, // Andes
  { lon: 84, lat: 32, rLon: 18, rLat: 7, h: 0.44 },  // Himalayas & Tibetan Plateau
  { lon: 11, lat: 46, rLon: 8, rLat: 3, h: 0.28 },   // Alps
  { lon: 39, lat: 9, rLon: 6, rLat: 6, h: 0.28 },    // Ethiopian Highlands
  { lon: 44, lat: 42, rLon: 6, rLat: 3, h: 0.26 },   // Caucasus
];

function hash2(ix: number, iy: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function noise2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2(x: number, y: number, octaves = 5): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    v += amp * noise2(x * freq, y * freq);
    freq *= 2.04;
    amp *= 0.5;
  }
  return v;
}

function drawPolygonRings(
  ctx: CanvasRenderingContext2D,
  rings: number[][][],
  W: number,
  H: number
) {
  ctx.beginPath();
  for (const ring of rings) {
    let prevLon: number | null = null;
    for (let i = 0; i < ring.length; i++) {
      const [lon, lat] = ring[i];
      const x = ((lon + 180) / 360) * W;
      const y = ((90 - lat) / 180) * H;
      if (i === 0 || (prevLon !== null && Math.abs(lon - prevLon) > 180)) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
      prevLon = lon;
    }
    ctx.closePath();
  }
  ctx.fill('evenodd');
}

export interface EarthProceduralMaps {
  dataMap: THREE.CanvasTexture;
  cloudMap: THREE.CanvasTexture;
}

let cachedMaps: EarthProceduralMaps | null = null;

export function getEarthProceduralMaps(): EarthProceduralMaps {
  if (cachedMaps) return cachedMaps;

  const W = 2048;
  const H = 1024;

  // 1. Rasterize authentic Natural Earth 110m world coastlines
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = W;
  maskCanvas.height = H;
  const mctx = maskCanvas.getContext('2d')!;
  mctx.fillStyle = '#000000';
  mctx.fillRect(0, 0, W, H);
  mctx.fillStyle = '#C4C4C4';

  const topology = landAtlas as unknown as Topology<{ land: GeometryCollection }>;
  const geo = feature(topology, topology.objects.land);

  for (const feat of geo.features) {
    if (feat.geometry.type === 'Polygon') {
      drawPolygonRings(mctx, feat.geometry.coordinates, W, H);
    } else if (feat.geometry.type === 'MultiPolygon') {
      for (const poly of feat.geometry.coordinates) {
        drawPolygonRings(mctx, poly, W, H);
      }
    }
  }

  // Soft 1.5px coastal feather for crisp anti-aliased continental shelves
  const blurCanvas = document.createElement('canvas');
  blurCanvas.width = W;
  blurCanvas.height = H;
  const bctx = blurCanvas.getContext('2d')!;
  bctx.filter = 'blur(1.5px)';
  bctx.drawImage(maskCanvas, 0, 0);
  const maskPixels = bctx.getImageData(0, 0, W, H).data;

  // 2. Build 2048x1024 Data Map (R = Elevation/Coast, G = Aridity, B = Fine Noise)
  const dataCanvas = document.createElement('canvas');
  dataCanvas.width = W;
  dataCanvas.height = H;
  const dctx = dataCanvas.getContext('2d')!;
  const img = dctx.createImageData(W, H);
  const out = img.data;

  for (let y = 0; y < H; y++) {
    const v = y / H;
    const latDeg = 90 - v * 180;
    const absLat = Math.abs(latDeg);

    for (let x = 0; x < W; x++) {
      const u = x / W;
      const lonDeg = u * 360 - 180;
      const idx = (y * W + x) * 4;

      const angle = u * Math.PI * 2;
      const nx = Math.cos(angle) * 4.5 + 5.0;
      const nz = Math.sin(angle) * 4.5 + 5.0;
      const ny = v * 9.0;

      const coastDetail = fbm2(nx * 2.8 + ny * 0.7, nz * 2.8 - ny * 0.6, 4);
      const ridgeDetail = 1 - Math.abs(fbm2(nx * 5.2, nz * 5.2 + ny * 3.0, 4) * 2 - 1);
      const fine = fbm2(nx * 10.0 + 3, nz * 10.0 + ny * 6.0, 3);

      const baseMask = maskPixels[idx] / 255;
      // Preserve real Natural Earth coastlines while adding micro-relief
      const landSignal = baseMask + (coastDetail - 0.5) * 0.08;

      let mtnBoost = 0;
      if (landSignal > 0.36) {
        for (const m of MOUNTAIN_RANGES) {
          const dLon = (lonDeg - m.lon) / m.rLon;
          const dLat = (latDeg - m.lat) / m.rLat;
          mtnBoost = Math.max(mtnBoost, m.h * Math.exp(-(dLon * dLon + dLat * dLat)));
        }
      }

      const elev = Math.max(
        0,
        Math.min(1, landSignal * 0.68 + (landSignal > 0.4 ? ridgeDetail * 0.22 + mtnBoost : 0))
      );

      // Biome aridity factor
      let aridity = 0.44;
      if (absLat < 13) {
        aridity = 0.1 + fine * 0.14;
      }
      const sahara = Math.exp(-Math.pow((latDeg - 23) / 10, 2) - Math.pow((lonDeg - 15) / 26, 2));
      const arabia = Math.exp(-Math.pow((latDeg - 23) / 8, 2) - Math.pow((lonDeg - 47) / 12, 2));
      const gobi = Math.exp(-Math.pow((latDeg - 42) / 6, 2) - Math.pow((lonDeg - 98) / 16, 2));
      const outback = Math.exp(-Math.pow((latDeg + 24) / 7, 2) - Math.pow((lonDeg - 133) / 13, 2));
      const swUs = Math.exp(-Math.pow((latDeg - 32) / 6, 2) - Math.pow((lonDeg + 111) / 9, 2));
      const desertWeight = Math.min(1, sahara * 1.15 + arabia + gobi * 0.9 + outback + swUs * 0.85);
      aridity = Math.min(1, aridity * (1 - desertWeight) + desertWeight * (0.85 + fine * 0.15));

      out[idx] = Math.round(elev * 255);
      out[idx + 1] = Math.round(aridity * 255);
      out[idx + 2] = Math.round(fine * 255);
      out[idx + 3] = 255;
    }
  }
  dctx.putImageData(img, 0, 0);

  const dataMap = new THREE.CanvasTexture(dataCanvas);
  dataMap.wrapS = THREE.RepeatWrapping;
  dataMap.wrapT = THREE.ClampToEdgeWrapping;
  dataMap.minFilter = THREE.LinearMipmapLinearFilter;
  dataMap.magFilter = THREE.LinearFilter;
  dataMap.needsUpdate = true;

  // 3. Wispy Trade-Wind & Storm-Track Cloud Map (2048x1024)
  const cloudCanvas = document.createElement('canvas');
  cloudCanvas.width = 2048;
  cloudCanvas.height = 1024;
  const cctx = cloudCanvas.getContext('2d')!;
  const cImg = cctx.createImageData(2048, 1024);
  const cOut = cImg.data;

  for (let y = 0; y < 1024; y++) {
    const v = y / 1024;
    const latRad = (0.5 - v) * Math.PI;
    const stormBelt = 0.78 + 0.22 * Math.cos(latRad * 4.5);

    for (let x = 0; x < 2048; x++) {
      const u = x / 2048;
      const angle = u * Math.PI * 2;
      const nx = Math.cos(angle) * 4.6 + 11.0;
      const nz = Math.sin(angle) * 4.6 + 7.0;
      const swirl = fbm2(nx * 1.4 + v * 3.0, nz * 1.4 - v * 2.2, 4);
      const wispy = fbm2(nx * 3.8 + swirl * 3.2, nz * 3.8 + v * 7.5, 5) * stormBelt;
      const alpha = Math.max(0, Math.min(1, (wispy - 0.50) * 3.4));

      const i = (y * 2048 + x) * 4;
      cOut[i] = 255;
      cOut[i + 1] = 250;
      cOut[i + 2] = 240;
      cOut[i + 3] = Math.round(alpha * 195);
    }
  }
  cctx.putImageData(cImg, 0, 0);

  const cloudMap = new THREE.CanvasTexture(cloudCanvas);
  cloudMap.wrapS = THREE.RepeatWrapping;
  cloudMap.wrapT = THREE.ClampToEdgeWrapping;
  cloudMap.minFilter = THREE.LinearMipmapLinearFilter;
  cloudMap.magFilter = THREE.LinearFilter;
  cloudMap.needsUpdate = true;

  cachedMaps = { dataMap, cloudMap };
  return cachedMaps;
}
