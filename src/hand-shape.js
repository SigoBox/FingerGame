// Shared geometry only: the existing 21 landmarks are enough; no second model.
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));

export function handShape(points) {
  if (!Array.isArray(points) || points.length !== 21 || !points.every(p =>
    p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z ?? 0))) return null;
  const scale = Math.max(distance(points[0], points[9]), distance(points[5], points[17]));
  if (scale < .02) return null;
  const fingerMetrics = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]].map(([base, pip, tip]) => {
    const reach = distance(points[tip], points[0]) / Math.max(.001, distance(points[pip], points[0]));
    const length = distance(points[tip], points[base]) / scale;
    return { reach, length };
  });
  const fingers = fingerMetrics.map(({reach,length}) => reach > 1.14 && length > .52 ? 1 :
    reach < 1.08 && length < .65 ? -1 : 0);
  const ratio = distance(points[4], points[8]) / scale;
  const thumbFolded = distance(points[4], points[5]) / scale <= .7 &&
    distance(points[4], points[0]) <= distance(points[3], points[0]) * 1.05;
  // A straight thumb with four curled fingers is a look direction, not a closed fist.
  // Use joint straightness rather than distance from the wrist: a thumb pointing DOWN is still extended.
  const thumbLength = distance(points[2], points[4]);
  const thumbPath = distance(points[2], points[3]) + distance(points[3], points[4]);
  const thumbOnly = fingers.every(f => f === -1) && ratio >= .55 &&
    thumbLength / scale > .48 && thumbLength / Math.max(.001, thumbPath) > .88;
  const thumbVector = thumbOnly ? { x: points[2].x - points[4].x, y: points[2].y - points[4].y } : null;
  const fist = !thumbOnly && fingers.slice(1).every(f => f === -1) && fingers[0] !== 1;
  const point = fingers.join(',') === '1,-1,-1,-1' && thumbFolded && ratio >= .55;
  const thumbCompact = distance(points[4], points[5]) / scale <= .85;
  const thumbExtended = distance(points[4], points[5]) / scale > .85 &&
    distance(points[4], points[2]) / scale > .45 && distance(points[4], points[0]) > distance(points[3], points[0]) * 1.1;
  return { scale, ratio, fingers, fingerMetrics, thumbFolded, thumbCompact, thumbExtended, thumbVector,
    pose: thumbOnly ? 'thumb' : fist ? 'fist' : point ? 'point' : null };
}
