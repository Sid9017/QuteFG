export function randomStream(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// All edges are painted in whole scanlines, including the sloping roof tiles.
export function pixelSurface(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  function rect(color, x, y, w, h) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function polygon(color, points) {
    const top = Math.max(0, Math.floor(Math.min(...points.map(p => p[1]))));
    const bottom = Math.min(height, Math.ceil(Math.max(...points.map(p => p[1]))));
    for (let y = top; y < bottom; y++) {
      const hits = [];
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length];
        const scan = y + 0.5;
        if ((a[1] > scan) === (b[1] > scan)) continue;
        hits.push(a[0] + (scan - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
      }
      hits.sort((a, b) => a - b);
      for (let i = 0; i < hits.length; i += 2) {
        const start = Math.round(hits[i]);
        rect(color, start, y, Math.round(hits[i + 1]) - start, 1);
      }
    }
  }
  return { canvas, rect, polygon };
}

export function sunsetCanvas() {
  const { canvas, rect, polygon } = pixelSurface(480, 270);
  const random = randomStream(31983);
  const sky = [[0, 71, 65, 105], [35, 137, 93, 132], [70, 215, 133, 133],
    [108, 251, 176, 125], [145, 253, 215, 148], [180, 218, 163, 144]];
  for (let y = 0; y < 270; y++) {
    const level = Math.min(180, Math.floor(y / 2) * 2);
    const upper = sky.findIndex(s => s[0] >= level);
    const a = sky[Math.max(0, upper - 1)], b = sky[upper];
    const t = (level - a[0]) / (b[0] - a[0] || 1);
    const rgb = [1, 2, 3].map(i => Math.round(a[i] + (b[i] - a[i]) * t));
    rect(`rgb(${rgb.join(',')})`, 0, y, 480, 1);
  }

  for (let dy = -27; dy <= 27; dy++) {
    const reach = Math.round(Math.sqrt(27 * 27 - dy * dy));
    const color = dy < 5 ? '#ffedbb' : dy < 17 ? '#ffe3a6' : '#ffd199';
    rect(color, 344 - reach, 76 + dy, 2 * reach + 1, 1);
  }

  // Separate cloud shelves leave long stretches of luminous open sky.
  function cloud(x, y, scale, colors) {
    const body = [[-54, 1], [-43, 0], [-38, -3], [-29, -3], [-24, -6], [-16, -5],
      [-9, -10], [-3, -11], [3, -8], [7, -9], [14, -13], [23, -14], [30, -11],
      [34, -6], [41, -6], [47, -3], [56, -3], [61, 0], [78, 1], [56, 3],
      [37, 3], [28, 5], [9, 4], [-2, 6], [-18, 5], [-25, 3], [-39, 3]];
    const paint = (color, points) => polygon(color, points.map(([u, v]) => [x + u * scale, y + v * scale]));
    paint(colors[0], body);
    paint(colors[1], [[-46, 2], [-26, 1], [-18, 3], [-4, 3], [7, 1], [20, 2], [33, -1],
      [49, 0], [63, 1], [46, 3], [30, 3], [21, 5], [5, 4], [-4, 6], [-18, 5], [-27, 3]]);
    paint(colors[2], [[-21, 5], [-6, 5], [9, 3], [22, 4], [12, 5], [-5, 7]]);
    paint(colors[1], [[-33, -2], [-22, -3], [-15, -2], [-6, -5], [2, -4], [-5, -3], [-12, 0], [-23, -1]]);
    paint(colors[1], [[2, -7], [10, -8], [17, -11], [25, -11], [29, -8], [22, -10], [17, -9], [10, -6]]);
    paint(colors[1], [[24, -4], [31, -4], [35, -2], [50, -2], [41, 0], [32, -1]]);
    rect(colors[1], x - 49 * scale, y + 7 * scale, 30 * scale, 1);
    rect(colors[2], x + 32 * scale, y + 6 * scale, 22 * scale, 1);
  }
  cloud(68, 19, 1.56, ['#645779', '#8c698a', '#b17e98']);
  cloud(224, 34, 0.73, ['#98728e', '#b68397', '#da9a9b']);
  cloud(429, 29, 1.28, ['#785f82', '#a07691', '#c78a98']);
  cloud(23, 76, 1.05, ['#ac7f94', '#c88c99', '#eca69c']);
  cloud(282, 91, 0.55, ['#e4a295', '#f4b197', '#fac69c']);
  cloud(408, 85, 0.97, ['#c68d97', '#e49e94', '#f6b494']);

  function ridge(color, profile) {
    polygon(color, [...profile, [480, 205], [0, 205]]);
  }
  ridge('#c7949e', [[0, 111], [17, 116], [38, 99], [55, 108], [73, 93], [84, 96],
    [93, 90], [121, 106], [137, 103], [160, 119], [196, 123], [216, 115], [228, 118],
    [251, 101], [260, 99], [275, 86], [287, 96], [300, 103], [312, 98], [330, 105],
    [357, 100], [374, 91], [396, 111], [417, 105], [442, 116], [468, 99], [480, 104]]);
  polygon('#e7afaa', [[233, 115], [257, 100], [275, 86], [271, 96], [265, 98], [264, 101], [252, 105]]);
  polygon('#dca7a5', [[344, 104], [361, 98], [374, 91], [369, 98], [364, 99], [361, 102]]);
  ridge('#a58296', [[0, 107], [22, 112], [47, 117], [77, 113], [108, 126], [142, 133],
    [174, 126], [203, 139], [232, 135], [254, 125], [271, 127], [298, 114], [324, 122],
    [341, 115], [363, 124], [397, 102], [413, 98], [427, 81], [438, 77], [457, 90], [480, 86]]);
  polygon('#b78d9a', [[378, 116], [398, 102], [413, 98], [427, 81], [438, 77], [429, 85], [428, 90], [421, 93], [419, 99], [410, 103], [407, 107], [395, 108]]);
  polygon('#957a90', [[439, 81], [443, 87], [450, 92], [447, 95], [453, 99], [455, 107], [450, 100], [441, 95], [444, 93]]);
  polygon('#af8999', [[267, 127], [280, 121], [298, 114], [289, 120], [289, 122], [280, 124], [275, 128]]);
  ridge('#806e88', [[0, 121], [31, 128], [62, 117], [99, 136], [125, 139], [151, 147],
    [208, 150], [251, 145], [284, 140], [316, 135], [346, 140], [382, 127], [405, 125],
    [427, 111], [450, 110], [480, 94]]);

  // Stepped building crowns, rooftop machinery and window strips in the basin.
  function city(base, small, wall, side, glass, light) {
    for (let x = -8; x < 480;) {
      const w = Math.round(small * (5 + random() * 12));
      const h = Math.round(small * (5 + random() * 21));
      const y = base - h;
      rect(wall, x, y, w, h + 4);
      rect(side, x, y, Math.max(2, w * 0.22), h);
      rect(wall, x + w * 0.28, y - 2, w * 0.48, 2);
      if (random() < 0.23) rect(side, x + 3, y - 5, 1, 5);
      for (let row = y + 3; row < base; row += 4) {
        for (let col = x + 3; col < x + w - 1; col += 4) {
          const n = random();
          if (n > 0.5) rect(n > 0.93 ? light : glass, col, row, 2, 1);
        }
      }
      x += w + Math.round(random() * 2);
    }
  }
  city(154, 0.8, '#9c8799', '#927f94', '#b69aa2', '#ddada7');
  city(176, 1.32, '#726b82', '#685f79', '#8c8192', '#c0a398');

  // Timber galleries under flared ceramic eaves, with individual ridge caps.
  function pavilion(cx, y, width, tiers, palette) {
    const [outline, tile, glaze, timber, plaster] = palette;
    rect(outline, cx, y - 14, 1, 15);
    rect(glaze, cx - 1, y - 10, 3, 1);
    rect(tile, cx - 2, y - 6, 5, 2);
    for (let i = 0; i < tiers; i++) {
      const r = width * (0.49 + 0.25 * i);
      const eave = y + 13;
      rect(outline, cx - r * 0.62, eave, r * 1.24, 13);
      rect(timber, cx - r * 0.55, eave + 3, r * 1.1, 7);
      for (let k = 0; k < 5; k++) rect(plaster, cx + (k - 2.35) * r * 0.19, eave + 4, r * 0.12, 4);
      polygon(outline, [[cx - r, eave - 5], [cx - r * 0.86, eave - 3], [cx - r * 0.31, y + 4],
        [cx - r * 0.14, y], [cx + r * 0.14, y], [cx + r * 0.31, y + 4], [cx + r * 0.86, eave - 3],
        [cx + r, eave - 5], [cx + r * 0.92, eave], [cx + r * 0.68, eave + 2], [cx - r * 0.68, eave + 2], [cx - r * 0.92, eave]]);
      polygon(tile, [[cx - r * 0.9, eave - 3], [cx - r * 0.31, y + 4], [cx - r * 0.13, y], [cx + r * 0.13, y],
        [cx + r * 0.32, y + 5], [cx + r * 0.92, eave - 3], [cx + r * 0.64, eave], [cx - r * 0.66, eave]]);
      for (let j = -5; j <= 5; j++) {
        const dx = j / 7;
        polygon(glaze, [[cx + dx * r * 0.32, y + 3], [cx + dx * r, eave - 1], [cx + dx * r + 1, eave - 1]]);
      }
      rect(glaze, cx - r * 0.58, eave, r * 1.16, 1);
      y += 20;
    }
  }
  pavilion(57, 83, 37, 4, ['#464257', '#57516a', '#8b7081', '#776071', '#a38688']);
  // A wind-pruned pine on the neighboring roof. Gaps between the pads of
  // needles keep its crooked branches visible against the far hillside.
  polygon('#494454', [[452, 170], [455, 154], [452, 147], [456, 136], [454, 128], [443, 123], [443, 116], [446, 122], [457, 125], [460, 134], [458, 145], [462, 152], [458, 171]]);
  polygon('#75606a', [[455, 167], [458, 154], [455, 146], [458, 137], [457, 147], [460, 153], [457, 167]]);
  polygon('#514957', [[457, 145], [444, 137], [429, 134], [422, 128], [430, 132], [446, 134], [453, 138]]);
  polygon('#514957', [[458, 136], [464, 130], [472, 127], [477, 120], [474, 128], [467, 132], [459, 140]]);
  function needles(x, y, w) {
    const edge = [[-1, 0], [-0.88, -0.11], [-0.66, -0.12], [-0.61, -0.23], [-0.40, -0.22],
      [-0.32, -0.36], [0, -0.42], [0.15, -0.33], [0.33, -0.36], [0.59, -0.18],
      [0.76, -0.18], [0.83, -0.08], [1, 0], [0.68, 0.04], [0.55, 0.10], [0.19, 0.05],
      [0.03, 0.17], [-0.18, 0.11], [-0.34, 0.14], [-0.41, 0.06], [-0.7, 0.09]];
    polygon('#484854', edge.map(([a, b]) => [x + a * w, y + b * w]));
    for (let i = 0; i < w; i++) {
      const rx = (random() - 0.5) * 1.6;
      const ry = random() * (1 - Math.abs(rx));
      rect(ry > 0.45 ? '#7b7277' : '#5b5762', x + rx * w, y - ry * w * 0.30, 1 + random() * 3, 1);
    }
  }
  needles(425, 129, 19);
  needles(438, 132, 14);
  needles(448, 117, 18);
  needles(475, 120, 20);
  // A nearer gate enters only from the right edge.
  pavilion(483, 117, 78, 2, ['#35394d', '#49495f', '#786378', '#655264', '#947782']);
  return canvas;
}
