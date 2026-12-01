// Notebook study drawn in page coordinates, with offset paper edges and a fountain pen.
export function drawNotebook(canvas) {
  const c = canvas.getContext('2d');
  c.scale(2, 2);
  c.translate(22, 2);
  function path(points, fill, stroke, width = 1) {
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    if (fill) {
      c.closePath();
      c.fillStyle = fill;
      c.fill();
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = width;
      c.stroke();
    }
  }
  c.save();
  c.translate(186, 106);
  c.rotate(-0.16);
  c.transform(1, -0.08, 0.19, 0.87, 0, 0);
  const page = (y, fill, edge) =>
    path(
      [
        [-142, y - 74],
        [-8, y - 67],
        [2, y - 62],
        [14, y - 70],
        [129, y - 81],
        [129, y + 73],
        [15, y + 84],
        [3, y + 92],
        [-9, y + 85],
        [-142, y + 77],
      ],
      fill,
      edge,
    );
  page(8, '#163a32', '#9bb59b');
  for (let i = 6; i >= 0; i -= 2) page(i, i ? '#aec1a6' : '#ebeccd', '#627e69');
  path(
    [
      [-139, -71],
      [-10, -64],
      [1, -59],
      [1, 85],
      [-12, 81],
      [-139, 74],
    ],
    '#d9dfbb',
  );
  path(
    [
      [1, -59],
      [7, -66],
      [13, -69],
      [9, 83],
      [2, 88],
    ],
    '#acb79b',
  );
  for (let i = 0; i < 10; i++) {
    let y = -42 + i * 11;
    path(
      [
        [-124, y],
        [-20, y + 6],
      ],
      null,
      '#acba9e',
      0.8,
    );
    path(
      [
        [20, y + 3],
        [113, y - 6],
      ],
      null,
      '#b6c1a7',
      0.8,
    );
  }
  for (let row = 0; row < 6; row++) {
    const start = row % 3 === 0 ? -118 : -124;
    const n = [26, 40, 34, 35, 42, 23][row];
    let pts = [];
    for (let j = 0; j < n; j++) {
      let x = start + j * 2.15;
      let y = -44 + row * 11 + (x + 124) * 0.055 - Math.abs(Math.sin(j * 3.61 + row) * 3.5);
      pts.push([x, y]);
    }
    path(pts, null, '#67816d', 1.25);
  }
  path(
    [
      [91, -77],
      [100, -78],
      [100, 85],
      [95, 80],
      [91, 86],
    ],
    '#c4a15f',
  );
  c.restore();
  c.save();
  c.translate(267, 121);
  c.rotate(-0.69);
  path(
    [
      [-87, 0],
      [-64, -7],
      [-53, 0],
      [-64, 7],
    ],
    '#d4bc83',
    '#4f594e',
  );
  path(
    [
      [-87, 0],
      [-64, 0],
    ],
    null,
    '#586759',
  );
  path(
    [
      [-62, -5],
      [-53, -7],
      [63, -6],
      [73, -3],
      [74, 2],
      [66, 5],
      [-53, 7],
      [-62, 5],
    ],
    '#283f37',
    '#a7b8a3',
  );
  path(
    [
      [-52, -4],
      [62, -4],
    ],
    null,
    '#799587',
    1.8,
  );
  path(
    [
      [18, -6],
      [18, 6],
      [22, 6],
      [22, -6],
    ],
    '#d1b881',
  );
  path(
    [
      [31, -4],
      [63, -4],
      [68, -1],
    ],
    null,
    '#e1cf9f',
    2,
  );
  c.restore();
}
