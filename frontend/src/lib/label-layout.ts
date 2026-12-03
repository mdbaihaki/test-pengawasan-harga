/**
 * Places a label next to each bubble on the map without any label covering another
 * label, a bubble, or a blocked area (map buttons, legend). All numbers are pixels in
 * the map container, with the origin at its top-left corner.
 */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Circle {
  cx: number;
  cy: number;
  r: number;
}

export interface LabelRequest extends Circle {
  id: string;
  /** Label sizes from the most detailed to the most compact. The first one that fits is used. */
  sizes: { w: number; h: number }[];
  /** Preferred side of the bubble for this label, when one side reads better. */
  prefer?: 'below' | 'above' | 'right' | 'left' | 'left-far' | 'left-outside' | 'above-left-outside' | 'below-left-outside' | 'slightly-below-left-outside' | 'slightly-above-left-outside' | 'above-right' | 'above-right-far' | 'above-left-far' | 'right-far' | 'right-outside' | 'below-left' | 'below-left-far' | 'below-right-far';
  /** Optional top-to-bottom order for labels that must read in a fixed sequence. */
  order?: number;
  /** True when the label should sit outside the bubble cluster's border. */
  outside?: boolean;
  /** Angle around the cluster centre, used to arrange outside labels in perimeter order. */
  outsideAngle?: number;
}

export interface Placement {
  /** Index into `sizes` of the size that fit. */
  tier: number;
  /** Top-left corner of the label, relative to the bubble centre. */
  dx: number;
  dy: number;
  /** True when the label had to go further from its bubble, so it needs a line back to it. */
  far: boolean;
}

const MARGIN = 4; // keep this far from the edge of the map
const PAD = 3; // keep this far from other labels

const overlaps = (a: Box, b: Box, pad = 0) =>
  a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;

/** True when the box comes closer than `pad` to the circle. */
function hitsCircle(box: Box, c: Circle, pad = 2): boolean {
  const nx = Math.max(box.x, Math.min(c.cx, box.x + box.w));
  const ny = Math.max(box.y, Math.min(c.cy, box.y + box.h));
  return Math.hypot(nx - c.cx, ny - c.cy) < c.r + pad;
}

export interface Pt {
  x: number;
  y: number;
}

/**
 * The leader line from a bubble to its label: a 45-degree diagonal out of the bubble, then a
 * horizontal run into the middle of the label side facing the bubble.
 */
export function leaderPoints(cx: number, cy: number, r: number, box: Box): Pt[] {
  const labelRight = box.x + box.w / 2 >= cx;
  const sign = labelRight ? 1 : -1;
  const anchor: Pt = { x: labelRight ? box.x : box.x + box.w, y: box.y + box.h / 2 };
  const dyAbs = Math.abs(anchor.y - cy);
  let bendX = cx + sign * dyAbs;
  if (sign > 0 ? bendX > anchor.x - 10 : bendX < anchor.x + 10) bendX = anchor.x - sign * 10;
  const bend: Pt = { x: bendX, y: anchor.y };
  const bendDist = Math.hypot(bend.x - cx, bend.y - cy);
  let pts: Pt[];
  if (dyAbs <= 1 || bendDist <= r + 2) {
    const len = Math.hypot(anchor.x - cx, anchor.y - cy) || 1;
    pts = [{ x: cx + ((anchor.x - cx) / len) * r, y: cy + ((anchor.y - cy) / len) * r }, anchor];
  } else {
    pts = [{ x: cx + ((bend.x - cx) / bendDist) * r, y: cy + ((bend.y - cy) / bendDist) * r }, bend, anchor];
  }
  return pts.filter((p, i, arr) => i === 0 || p.x !== arr[i - 1].x || p.y !== arr[i - 1].y);
}

type Seg = [Pt, Pt];

const segmentsOf = (pts: Pt[]): Seg[] => pts.slice(1).map((p, i) => [pts[i], p]);

/** Shortest distance from a point to a segment. */
function segDist(a: Seg, px: number, py: number): number {
  const [p, q] = a;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - p.x) * dx + (py - p.y) * dy) / len2));
  return Math.hypot(px - (p.x + t * dx), py - (p.y + t * dy));
}

const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** True when two segments cross each other (touching at an endpoint does not count). */
function segsCross(a: Seg, b: Seg): boolean {
  const d1 = cross(b[0], b[1], a[0]);
  const d2 = cross(b[0], b[1], a[1]);
  const d3 = cross(a[0], a[1], b[0]);
  const d4 = cross(a[0], a[1], b[1]);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Shortest distance between two segments (0 when they cross or touch). */
function segSegDist(a: Seg, b: Seg): number {
  if (segsCross(a, b)) return 0;
  return Math.min(segDist(a, b[0].x, b[0].y), segDist(a, b[1].x, b[1].y), segDist(b, a[0].x, a[0].y), segDist(b, a[1].x, a[1].y));
}

/** True when a segment passes through the inside of a box. */
function segHitsBox(a: Seg, box: Box): boolean {
  const inner: Box = { x: box.x + 1, y: box.y + 1, w: box.w - 2, h: box.h - 2 };
  const inside = (p: Pt) => p.x > inner.x && p.x < inner.x + inner.w && p.y > inner.y && p.y < inner.y + inner.h;
  if (inside(a[0]) || inside(a[1])) return true;
  const corners: Pt[] = [
    { x: inner.x, y: inner.y },
    { x: inner.x + inner.w, y: inner.y },
    { x: inner.x + inner.w, y: inner.y + inner.h },
    { x: inner.x, y: inner.y + inner.h },
  ];
  return corners.some((c, i) => segsCross(a, [c, corners[(i + 1) % 4]]));
}

/**
 * How messy a leader line would look: crossing another bubble, another label, or another
 * line all count against it. Lower is cleaner.
 */
function linePenalty(segs: Seg[], own: Circle, box: Box, circles: Circle[], boxes: Box[], placedSegs: Seg[]): number {
  let penalty = 0;
  for (const seg of segs) {
    for (const c of circles) {
      if (c.cx === own.cx && c.cy === own.cy) continue;
      if (segDist(seg, c.cx, c.cy) < c.r + 1) penalty += 12;
    }
    for (const b of boxes) if (segHitsBox(seg, b)) penalty += 10;
    for (const s of placedSegs) {
      const d = segSegDist(seg, s);
      if (d < 4) penalty += 8; // crossing or touching another line
      else if (d < 7) penalty += 3; // running close alongside another line
    }
  }
  for (const s of placedSegs) if (segHitsBox(s, box)) penalty += 10;
  return penalty;
}

/** Distance from a circle centre to a box (0 when the centre is inside the box). */
function boxCircleDist(box: Box, c: Circle): number {
  const nx = Math.max(box.x, Math.min(c.cx, box.x + box.w));
  const ny = Math.max(box.y, Math.min(c.cy, box.y + box.h));
  return Math.hypot(nx - c.cx, ny - c.cy);
}

/**
 * Soft crowding cost: a label sitting close to other bubbles reads crowded even when it
 * touches nothing, so positions toward emptier space score better. This is what lets the
 * layout adapt on its own when a variety has data in many districts or only a few.
 */
function softPenalty(box: Box, own: Circle, circles: Circle[]): number {
  let penalty = 0;
  for (const c of circles) {
    if (c.cx === own.cx && c.cy === own.cy) continue;
    const d = boxCircleDist(box, c);
    if (d < c.r + 14) penalty += (c.r + 14 - d) * 0.15;
  }
  return penalty;
}

const RINGS = [1, 1.6, 2.3, 3.1, 4, 5, 6.5, 8, 10, 12, 15, 18]; // distance rings around the bubble, nearest first

/**
 * Where to try the label in one ring, most natural first: the sides, then shifted sides and
 * corners, then above and below. Side positions suit the diagonal-plus-horizontal leader line.
 */
function ringCandidates(r: number, w: number, h: number, ring: number): { dx: number; dy: number }[] {
  const g = (r + 5) * ring;
  const d = g * 0.72;
  const s = 6; // shift for the side positions that sit above or below the bubble line
  const out: { dx: number; dy: number }[] = [
    { dx: g, dy: -h / 2 }, // right
    { dx: -g - w, dy: -h / 2 }, // left
    { dx: g, dy: s }, // right, dropped a little
    { dx: g, dy: -h - s }, // right, raised a little
    { dx: -g - w, dy: s }, // left, dropped a little
    { dx: -g - w, dy: -h - s }, // left, raised a little
    { dx: d, dy: d }, // right-below
    { dx: d, dy: -d - h }, // right-above
    { dx: -d - w, dy: d }, // left-below
    { dx: -d - w, dy: -d - h }, // left-above
    { dx: -w / 2, dy: g }, // below
    { dx: -w / 2, dy: -g - h }, // above
    { dx: s, dy: g }, // below, shifted right
    { dx: -w - s, dy: g }, // below, shifted left
    { dx: s, dy: -g - h }, // above, shifted right
    { dx: -w - s, dy: -g - h }, // above, shifted left
  ];
  // Fine-grained directions every 15 degrees, so a label can thread into a narrow gap
  // between neighbours instead of only trying the structured positions above.
  for (let deg = 0; deg < 360; deg += 15) {
    const rad = (deg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const reach = g + (w / 2) * Math.abs(cos) + (h / 2) * Math.abs(sin);
    const dx = Math.round(cos * reach - w / 2);
    const dy = Math.round(sin * reach - h / 2);
    if (!out.some((o) => Math.abs(o.dx - dx) < 3 && Math.abs(o.dy - dy) < 3)) out.push({ dx, dy });
  }
  return out;
}

/**
 * A preferred side wins unless its line crosses badly: below/above mean the label sits
 * under/over the bubble, right/left mean straight beside it at bubble level, and the
 * far variants prefer the further rings on that side.
 */
function prefBonus(req: LabelRequest, c: { dx: number; dy: number }, w: number, h: number, ringIdx: number): number {
  if (req.prefer === 'below' && c.dy > 0) return -10;
  if (req.prefer === 'below-left' && c.dy > 0 && c.dx + w < 0) return -12;
  if (req.prefer === 'below-left-far' && c.dy > 0 && c.dx + w < 0) return -12 - ringIdx * 2;
  if (req.prefer === 'above' && c.dy + h < 0) return -10;
  if (req.prefer === 'above-right' && c.dy + h < 0 && c.dx > 0) return -12;
  if (req.prefer === 'above-right-far' && c.dy + h < 0 && c.dx > 0) return -12 - ringIdx * 2;
  if (req.prefer === 'right' && c.dx > 0 && Math.abs(c.dy + h / 2) < 0.01) return -12;
  if (req.prefer === 'right-far' && c.dx > 0 && Math.abs(c.dy + h / 2) < 0.01) return -12 - ringIdx * 2;
  if (req.prefer === 'left' && c.dx < 0 && Math.abs(c.dy + h / 2) < 0.01) return -12;
  if (req.prefer === 'left-far' && c.dx < 0 && Math.abs(c.dy + h / 2) < 0.01) return -12 - ringIdx * 2;
  if (req.prefer === 'left-outside') return c.dx + w < 0 ? -60 + Math.abs(ringIdx - 1) * 10 : 80;
  if (req.prefer === 'above-left-outside') return c.dx + w < 0 && c.dy + h < 0 ? -60 + Math.abs(ringIdx - 1) * 10 : 80;
  if (req.prefer === 'below-left-outside' && c.dx < 0 && c.dy > 0) return -50 + Math.abs(ringIdx - 1) * 10;
  if (req.prefer === 'slightly-below-left-outside' && c.dx + w >= 0) return 80;
  if (req.prefer === 'slightly-below-left-outside' && c.dx + w < 0 && c.dy >= 0 && c.dy <= 22) return -55 + Math.abs(ringIdx - 1) * 10;
  if (req.prefer === 'slightly-below-left-outside' && c.dx + w < 0 && c.dy > 22) return -15 + Math.abs(ringIdx - 1) * 6 + (c.dy - 22) * 0.8;
  if (req.prefer === 'slightly-above-left-outside') {
    const centerOffset = c.dy + h / 2;
    return c.dx + w < 0 && centerOffset < 0 && centerOffset >= -24 ? -55 + Math.abs(ringIdx - 1) * 10 : 80;
  }
  if (req.prefer === 'right-outside' && c.dx > 0) return -45 + Math.abs(ringIdx - 1) * 10;
  if (req.prefer === 'above-left-far' && c.dy + h < 0 && c.dx < 0) return -12 - ringIdx * 2;
  if (req.prefer === 'below-right-far' && c.dy > 0 && c.dx > 0) return -12 - ringIdx * 2;
  return 0;
}

export function layoutLabels(
  requests: LabelRequest[],
  circles: Circle[],
  bounds: { w: number; h: number },
  blocked: Box[] = []
): Map<string, Placement> {
  const placed = new Map<string, Placement>();
  const boxes: Box[] = [];
  const placedSegs: Seg[] = [];
  type Record_ = { req: LabelRequest; box: Box; segs: Seg[]; tier: number; dx: number; dy: number; ringIdx: number };
  const records = new Map<string, Record_>();
  const circleBox = circles.length
    ? {
        minX: Math.min(...circles.map((c) => c.cx - c.r)),
        maxX: Math.max(...circles.map((c) => c.cx + c.r)),
        minY: Math.min(...circles.map((c) => c.cy - c.r)),
        maxY: Math.max(...circles.map((c) => c.cy + c.r)),
      }
    : { minX: 0, maxX: bounds.w, minY: 0, maxY: bounds.h };
  const clusterCentre = { x: (circleBox.minX + circleBox.maxX) / 2, y: (circleBox.minY + circleBox.maxY) / 2 };
  const outsideScore = (req: LabelRequest, box: Box) => {
    if (!req.outside) return 0;
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const pad = 18;
    const inside = cx >= circleBox.minX - pad && cx <= circleBox.maxX + pad && cy >= circleBox.minY - pad && cy <= circleBox.maxY + pad;
    if (inside) return 300;
    const dx = Math.max(circleBox.minX - pad - cx, 0, cx - (circleBox.maxX + pad));
    const dy = Math.max(circleBox.minY - pad - cy, 0, cy - (circleBox.maxY + pad));
    const distBeyond = Math.hypot(dx, dy);
    const bx = req.cx - clusterCentre.x;
    const by = req.cy - clusterCentre.y;
    const lx = cx - clusterCentre.x;
    const ly = cy - clusterCentre.y;
    const dot = (bx * lx + by * ly) / Math.max(1, Math.hypot(bx, by) * Math.hypot(lx, ly));
    if (dot < 0) return 120;
    const bubbleAngle = Math.atan2(by, bx);
    const labelAngle = Math.atan2(ly, lx);
    const angleDiff = Math.abs(Math.atan2(Math.sin(labelAngle - bubbleAngle), Math.cos(labelAngle - bubbleAngle)));
    if (angleDiff > 0.35) return 300;
    return -70 + distBeyond * 0.25 + angleDiff * 120;
  };
  const crossesPlaced = (segs: Seg[], otherSegs: Seg[], otherBoxes: Box[]) =>
    otherSegs.some((s) => segs.some((seg) => segSegDist(seg, s) < 7)) ||
    otherBoxes.some((b) => segs.some((seg) => segHitsBox(seg, b)));
  const ORDER_GAP = 38;
  const violatesOrder = (req: LabelRequest, box: Box, others: Record_[]) => {
    if (req.order === undefined) return false;
    const cy = box.y + box.h / 2;
    return others.some((r) => {
      if (r.req.order === undefined || r.req.id === req.id) return false;
      const oy = r.box.y + r.box.h / 2;
      return req.order! > r.req.order ? cy < oy + ORDER_GAP : cy > oy - ORDER_GAP;
    });
  };

  // One score for every placement decision: line crossings, soft crowding, size and
  // distance preferences, and any preferred side. Lower is cleaner.
  const totalScore = (req: LabelRequest, c: { dx: number; dy: number }, box: Box, segs: Seg[], tier: number, ringIdx: number, idx: number, otherBoxes: Box[], otherSegs: Seg[]) =>
    linePenalty(segs, req, box, circles, otherBoxes, otherSegs) +
    softPenalty(box, req, circles) +
    outsideScore(req, box) +
    tier * 2 +
    ringIdx * 1.5 +
    idx * 0.05 +
    prefBonus(req, c, box.w, box.h, ringIdx);

  // Ordered labels go first in their fixed sequence; the rest keep bigger bubbles first.
  const order = [...requests].sort((a, b) => {
    if (a.order !== undefined && b.order !== undefined) return a.order - b.order;
    if (a.order !== undefined) return -1;
    if (b.order !== undefined) return 1;
    if (a.outsideAngle !== undefined && b.outsideAngle !== undefined) return a.outsideAngle - b.outsideAngle;
    if (a.outsideAngle !== undefined) return -1;
    if (b.outsideAngle !== undefined) return 1;
    return b.r - a.r || a.id.localeCompare(b.id);
  });
  const tiers = Math.max(0, ...requests.map((r) => r.sizes.length));

  // Near spots are preferred, but a clean line outweighs a near spot: every ring is scored
  // for a label, with a small preference for nearer rings, so a label whose near line would
  // touch another line moves further out with a longer line instead. A position whose line
  // still crosses something at the full size is left for the compact size, which often fits
  // cleanly nearby — this matters most on the smaller non-fullscreen map.
  for (let tier = 0; tier < tiers; tier++) {
    for (const req of order) {
      if (placed.has(req.id) || tier >= req.sizes.length) continue;
      const { w, h } = req.sizes[tier];
      let best: { c: { dx: number; dy: number }; box: Box; segs: Seg[]; score: number; penalty: number; ringIdx: number } | undefined;
      RINGS.forEach((ring, ringIdx) => {
        ringCandidates(req.r, w, h, ring).forEach((c, idx) => {
          const box: Box = { x: req.cx + c.dx, y: req.cy + c.dy, w, h };
          if (box.x < MARGIN || box.y < MARGIN || box.x + w > bounds.w - MARGIN || box.y + h > bounds.h - MARGIN) return;
          if (blocked.some((b) => overlaps(box, b))) return;
          if (boxes.some((b) => overlaps(box, b, PAD))) return;
          if (violatesOrder(req, box, [...records.values()])) return;
          if (circles.some((k) => hitsCircle(box, k))) return;
          const segs = segmentsOf(leaderPoints(req.cx, req.cy, req.r, box));
          if (req.outside && crossesPlaced(segs, placedSegs, boxes)) return;
          const penalty = linePenalty(segs, req, box, circles, boxes, placedSegs);
          const score = totalScore(req, c, box, segs, tier, ringIdx, idx, boxes, placedSegs);
          if (!best || score < best.score) best = { c, box, segs, score, penalty, ringIdx };
        });
      });
      if (!best) continue;
      if (tier < tiers - 1 && best.penalty >= 8) continue;
      boxes.push(best.box);
      placedSegs.push(...best.segs);
      records.set(req.id, { req, box: best.box, segs: best.segs, tier, dx: best.c.dx, dy: best.c.dy, ringIdx: best.ringIdx });
      placed.set(req.id, { tier, dx: best.c.dx, dy: best.c.dy, far: best.ringIdx > 0 });
    }
  }

  // Rescue pass: a district still without a label (often a small bubble at the map edge,
  // placed last) gets one with the spacing relaxed, so its info still shows.
  for (const req of order) {
    if (placed.has(req.id)) continue;
    let best: { c: { dx: number; dy: number }; box: Box; segs: Seg[]; score: number; tier: number; ringIdx: number } | undefined;
    req.sizes.forEach(({ w, h }, tier) => {
      RINGS.forEach((ring, ringIdx) => {
        ringCandidates(req.r, w, h, ring).forEach((c, idx) => {
          const box: Box = { x: req.cx + c.dx, y: req.cy + c.dy, w, h };
          if (box.x < MARGIN || box.y < MARGIN || box.x + w > bounds.w - MARGIN || box.y + h > bounds.h - MARGIN) return;
          if (blocked.some((b) => overlaps(box, b))) return;
          if (boxes.some((b) => overlaps(box, b))) return;
          if (violatesOrder(req, box, [...records.values()])) return;
          if (circles.some((k) => hitsCircle(box, k, 0))) return;
          const segs = segmentsOf(leaderPoints(req.cx, req.cy, req.r, box));
          if (req.outside && crossesPlaced(segs, placedSegs, boxes)) return;
          const score = totalScore(req, c, box, segs, tier, ringIdx, idx, boxes, placedSegs);
          if (!best || score < best.score) best = { c, box, segs, score, tier, ringIdx };
        });
      });
    });
    if (!best) continue;
    boxes.push(best.box);
    placedSegs.push(...best.segs);
    records.set(req.id, { req, box: best.box, segs: best.segs, tier: best.tier, dx: best.c.dx, dy: best.c.dy, ringIdx: best.ringIdx });
    placed.set(req.id, { tier: best.tier, dx: best.c.dx, dy: best.c.dy, far: best.ringIdx > 0 });
  }

  // Displacement pass: a district still without a label may fit if one blocking label moves.
  // Try each spot that overlaps exactly one placed label, re-place that label elsewhere,
  // and keep the combination with the cleanest lines.
  for (const req of order) {
    if (records.has(req.id)) continue;
    let bestCombo:
      | { box: Box; segs: Seg[]; tier: number; dx: number; dy: number; ringIdx: number; blockerId: string; bBox: Box; bSegs: Seg[]; bTier: number; bDx: number; bDy: number; bRingIdx: number; score: number }
      | undefined;
    req.sizes.forEach(({ w, h }, tier) => {
      RINGS.forEach((ring, ringIdx) => {
        ringCandidates(req.r, w, h, ring).forEach((c, idx) => {
          const box: Box = { x: req.cx + c.dx, y: req.cy + c.dy, w, h };
          if (box.x < MARGIN || box.y < MARGIN || box.x + w > bounds.w - MARGIN || box.y + h > bounds.h - MARGIN) return;
          if (blocked.some((b) => overlaps(box, b))) return;
          if (circles.some((k) => hitsCircle(box, k))) return;
          const blockers = [...records.values()].filter((r) => overlaps(box, r.box, PAD));
          if (blockers.length !== 1) return;
          const blocker = blockers[0];
          const others = [...records.values()].filter((r) => r.req.id !== blocker.req.id);
          if (violatesOrder(req, box, others)) return;
          const otherBoxes = [...others.map((r) => r.box), box];
          const segs = segmentsOf(leaderPoints(req.cx, req.cy, req.r, box));
          const otherSegs = [...others.flatMap((r) => r.segs), ...segs];
          blocker.req.sizes.forEach(({ w: bw, h: bh }, bTier) => {
            RINGS.forEach((bRing, bRingIdx) => {
              ringCandidates(blocker.req.r, bw, bh, bRing).forEach((bc, bIdx) => {
                const bBox: Box = { x: blocker.req.cx + bc.dx, y: blocker.req.cy + bc.dy, w: bw, h: bh };
                if (bBox.x < MARGIN || bBox.y < MARGIN || bBox.x + bw > bounds.w - MARGIN || bBox.y + bh > bounds.h - MARGIN) return;
                if (blocked.some((b) => overlaps(bBox, b))) return;
                if (otherBoxes.some((b) => overlaps(bBox, b, PAD))) return;
                if (violatesOrder(blocker.req, bBox, [...others, { req, box, segs: [], tier, dx: c.dx, dy: c.dy, ringIdx }])) return;
                if (circles.some((k) => hitsCircle(bBox, k))) return;
                const bSegs = segmentsOf(leaderPoints(blocker.req.cx, blocker.req.cy, blocker.req.r, bBox));
                const score =
                  totalScore(req, c, box, segs, tier, ringIdx, idx, otherBoxes, otherSegs) +
                  totalScore(blocker.req, bc, bBox, bSegs, bTier, bRingIdx, bIdx, otherBoxes, otherSegs);
                if (!bestCombo || score < bestCombo.score)
                  bestCombo = { box, segs, tier, dx: c.dx, dy: c.dy, ringIdx, blockerId: blocker.req.id, bBox, bSegs, bTier, bDx: bc.dx, bDy: bc.dy, bRingIdx, score };
              });
            });
          });
        });
      });
    });
    if (!bestCombo) continue;
    const blocker = records.get(bestCombo.blockerId)!;
    records.set(blocker.req.id, { req: blocker.req, box: bestCombo.bBox, segs: bestCombo.bSegs, tier: bestCombo.bTier, dx: bestCombo.bDx, dy: bestCombo.bDy, ringIdx: bestCombo.bRingIdx });
    placed.set(blocker.req.id, { tier: bestCombo.bTier, dx: bestCombo.bDx, dy: bestCombo.bDy, far: bestCombo.bRingIdx > 0 });
    records.set(req.id, { req, box: bestCombo.box, segs: bestCombo.segs, tier: bestCombo.tier, dx: bestCombo.dx, dy: bestCombo.dy, ringIdx: bestCombo.ringIdx });
    placed.set(req.id, { tier: bestCombo.tier, dx: bestCombo.dx, dy: bestCombo.dy, far: bestCombo.ringIdx > 0 });
  }

  // Auto-fix passes: greedy placement can leave a label messy because of where later labels
  // landed. Re-place each label at its cleanest position against the current layout, and
  // repeat until nothing improves. This adapts on its own to how many districts have data:
  // few bubbles stay near and clean, many bubbles spread out until the lines settle.
  for (let pass = 0; pass < 3; pass++) {
    let improved = false;
    for (const req of order) {
      const cur = records.get(req.id);
      if (!cur) continue;
      const others = [...records.values()].filter((r) => r.req.id !== req.id);
      const otherBoxes = others.map((r) => r.box);
      const otherSegs = others.flatMap((r) => r.segs);
      const curScore = totalScore(req, { dx: cur.dx, dy: cur.dy }, cur.box, cur.segs, cur.tier, cur.ringIdx, 0, otherBoxes, otherSegs);
      let best: { c: { dx: number; dy: number }; box: Box; segs: Seg[]; score: number; tier: number; ringIdx: number } | undefined;
      req.sizes.forEach(({ w, h }, tier) => {
        RINGS.forEach((ring, ringIdx) => {
          ringCandidates(req.r, w, h, ring).forEach((c, idx) => {
            const box: Box = { x: req.cx + c.dx, y: req.cy + c.dy, w, h };
            if (box.x < MARGIN || box.y < MARGIN || box.x + w > bounds.w - MARGIN || box.y + h > bounds.h - MARGIN) return;
            if (blocked.some((b) => overlaps(box, b))) return;
            if (otherBoxes.some((b) => overlaps(box, b, PAD))) return;
            if (violatesOrder(req, box, others)) return;
            if (circles.some((k) => hitsCircle(box, k))) return;
            const segs = segmentsOf(leaderPoints(req.cx, req.cy, req.r, box));
            if (req.outside && crossesPlaced(segs, otherSegs, otherBoxes)) return;
            const score = totalScore(req, c, box, segs, tier, ringIdx, idx, otherBoxes, otherSegs);
            if (!best || score < best.score) best = { c, box, segs, score, tier, ringIdx };
          });
        });
      });
      if (!best || best.score >= curScore - 1.5) continue;
      records.set(req.id, { req, box: best.box, segs: best.segs, tier: best.tier, dx: best.c.dx, dy: best.c.dy, ringIdx: best.ringIdx });
      placed.set(req.id, { tier: best.tier, dx: best.c.dx, dy: best.c.dy, far: best.ringIdx > 0 });
      improved = true;
    }
    if (!improved) break;
  }
  return placed;
}
