'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { divIcon, point } from 'leaflet';
import { Marker, Polyline, useMap, useMapEvents } from 'react-leaflet';
import type { FeatureCollection } from 'geojson';
import { layoutLabels, leaderPoints, type Box, type LabelRequest, type Placement } from '@/lib/label-layout';
import { formatCurrency } from '@/lib/utils';

type LatLngTuple = [number, number];

export interface LabelBubble {
  label: string;
  price: number;
  change: number | null; // fraction; null in price-only mode when no comparison exists
  center: [number, number];
  radius: number;
  color: string;
}

const TEXT_COLOR: Record<string, string> = {
  '#047857': '#047857', // up
  '#be123c': '#be123c', // down
  '#f59e0b': '#b45309', // unchanged
};

const LINE_COLOR: Record<string, string> = {
  '#047857': '#064e3b',
  '#be123c': '#881337',
  '#f59e0b': '#b45309',
};

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** "KOTA SETAR" -> "Kota Setar"; "W.P. KUALA LUMPUR" -> "W. P. Kuala Lumpur" */
const titleCase = (s: string) =>
  s
    .toLowerCase()
    .replace(/(^|[\s(/.-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
    .replace(/\bW\.P\./g, 'W. P.');

let ctx: CanvasRenderingContext2D | null = null;
function textWidth(text: string, weight: number, size: number): number {
  ctx ??= document.createElement('canvas').getContext('2d');
  if (!ctx) return text.length * size * 0.6;
  ctx.font = `${weight} ${size}px ${getComputedStyle(document.body).fontFamily}`;
  return ctx.measureText(text).width;
}

const CHROME = 18; // left border + paddings of a label, in px
const MAX_NAME = 84; // longer district names are cut with "..."

function parts(b: LabelBubble, priceOnly = false) {
  const change = b.change ?? 0;
  const arrow = Math.abs(change) <= 0.0001 ? '–' : change > 0 ? '▲' : '▼';
  return {
    name: b.label.toUpperCase() === 'LARUT, MATANG DAN SELAMA' ? 'Larut, Matang & Selama' : titleCase(b.label),
    price: formatCurrency(b.price),
    change: priceOnly || b.change == null ? '' : `${arrow} ${Math.abs(change * 100).toFixed(1)}%`,
  };
}

/** Inline bar: small district name, then price and change on the same line. Compact: the same, slightly smaller. Stacked: name above price, narrower for tight spots. Big: full-screen sizes. */
function sizesFor(b: LabelBubble, big = false, fullNames = false, priceOnly = false, outside = false, title?: string, includeChange = false) {
  const p = parts(b, priceOnly);
  if (title !== undefined) {
    if (includeChange) {
      // Redesigned change-extreme card (4 Dec 2026): 340px wide, expanding
      // only enough for longer district names so the bottom line never
      // overlaps or cuts off.
      const district = textWidth(p.name, 600, 13);
      const price = textWidth(p.price, 700, 13);
      const badge = textWidth(p.change, 700, 12.5) + 22;
      const bottom = district + 16 + price + 10 + badge;
      const titleNeed = 32 + 10 + textWidth(title.toUpperCase(), 700, 13) + title.length * 0.3;
      return [{ w: Math.ceil(Math.max(272, Math.max(bottom, titleNeed) + 28 + 14)), h: 104 }];
    }
    // Extreme card: title line, then district and price on one line.
    const name = textWidth(p.name, 600, 12);
    const price = textWidth(p.price, 700, 15);
    const titleW = title ? textWidth(title.toUpperCase(), 700, 9) + title.length * 0.5 : 0;
    // District and price share one line with a dash between them.
    return [{ w: Math.ceil(Math.max(name + 14 + price, titleW) + CHROME + 16), h: title ? 56 : 34 }];
  }
  if (big) {
    // Full district name at every tier, so no info is cut off in full screen.
    const name = textWidth(p.name, 600, 12);
    const nameS = textWidth(p.name, 600, 12);
    const price = textWidth(p.price, 700, 15);
    const chg = priceOnly ? 0 : textWidth(p.change, 600, 13);
    const priceS = textWidth(p.price, 700, 13);
    const chgS = priceOnly ? 0 : textWidth(p.change, 600, 12);
    const gap = priceOnly ? 0 : 7;
    const gapS = priceOnly ? 0 : 5;
    // +16 safety width: canvas measurement can run narrower than the rendered
    // font, which was cutting names like Raub/Kuantan/Pekan off with "...".
    return [
      { w: Math.ceil(name + 7 + price + gap + chg + CHROME + 16), h: 32 },
      { w: Math.ceil(nameS + 5 + priceS + gapS + chgS + CHROME + 16), h: 29 },
      { w: Math.ceil(Math.max(name, price + gapS + chg) + CHROME + 16), h: 43 },
    ];
  }
  const rawName = textWidth(p.name, 600, 9);
  if (outside) {
    const price = textWidth(p.price, 700, 11);
    const chg = priceOnly ? 0 : textWidth(p.change, 600, 10);
    const gap = priceOnly ? 0 : 5;
    return [{ w: Math.ceil(Math.max(104, price + gap + chg) + CHROME), h: 30 }];
  }
  if (fullNames) {
    const price = textWidth(p.price, 700, 11);
    const chg = priceOnly ? 0 : textWidth(p.change, 600, 10);
    const gap = priceOnly ? 0 : 5;
    return [{ w: Math.ceil(Math.max(rawName + 2, price + gap + chg) + CHROME), h: 34 }];
  }
  const name = Math.min(MAX_NAME, rawName);
  const compactName = fullNames ? name : Math.min(60, name);
  const stackedName = fullNames ? name : Math.min(78, name);
  const price = textWidth(p.price, 700, 11);
  const chg = priceOnly ? 0 : textWidth(p.change, 600, 10);
  const priceS = textWidth(p.price, 700, 10);
  const chgS = priceOnly ? 0 : textWidth(p.change, 600, 9);
  const gap = priceOnly ? 0 : 5;
  const gapS = priceOnly ? 0 : 4;
  return [
    { w: Math.ceil(name + 5 + price + gap + chg + CHROME), h: 24 },
    { w: Math.ceil(compactName + 4 + priceS + gapS + chgS + CHROME), h: 22 },
    { w: Math.ceil(Math.max(stackedName, price + gapS + chg) + CHROME), h: 32 },
  ];
}

function labelHtml(b: LabelBubble, tier: number, w: number, h: number, big = false, fullNames = false, priceOnly = false, outside = false, barSide: 'left' | 'right' = 'left', title?: string, includeChange = false): string {
  const p = parts(b, priceOnly);
  const style = `--c:${b.color};--t:${TEXT_COLOR[b.color] ?? '#334155'};width:${w}px;height:${h}px`;
  const bigCls = big ? ' dl-big' : '';
  const stateCls = fullNames ? ' dl-state' : '';
  const outsideCls = outside ? ' dl-outside' : '';
  const barCls = barSide === 'right' ? ' dl-bar-right' : '';
  const changeHtml = priceOnly ? '' : `<i>${escapeHtml(p.change)}</i>`;
  if (title !== undefined) {
    if (includeChange) {
      // Redesigned change-extreme card (4 Dec 2026): icon chip + title, thin
      // gradient line, then district – price with a percentage badge.
      const down = (b.change ?? 0) < 0;
      const zigzag = down
        ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5 L9 12 L13 8 L20 17"/><path d="M20 11 V17 H14"/></svg>'
        : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 19 L9 12 L13 16 L20 7"/><path d="M14 7 H20 V13"/></svg>';
      return (
        `<div class="dl dl-change ${down ? 'dl-change-down' : 'dl-change-up'}" style="${style}">` +
        `<span class="dl-change-top"><span class="dl-change-chip">${zigzag}</span><span class="dl-change-title">${escapeHtml(title)}</span></span>` +
        `<span class="dl-change-line"></span>` +
        `<span class="dl-change-bottom"><span class="dl-change-left"><span class="dl-change-district">${escapeHtml(p.name)}</span><span class="dl-change-dash">–</span><b class="dl-change-price">${escapeHtml(p.price)}</b></span><span class="dl-change-badge">${escapeHtml(p.change)}</span></span></div>`
      );
    }
    return (
      `<div class="dl dl-stacked dl-big${barCls}" style="${style}">` +
      (title ? `<span class="dl-title">${escapeHtml(title)}</span>` : '') +
      `<span class="dl-row2"><span class="dl-name">${escapeHtml(p.name)}</span><span class="dl-dash">–</span><b>${escapeHtml(p.price)}</b></span></div>`
    );
  }
  if (fullNames || outside || tier === 2) {
    return (
      `<div class="dl dl-stacked${bigCls}${stateCls}${outsideCls}${barCls}" style="${style}"><span class="dl-name">${escapeHtml(p.name)}</span>` +
      `<span class="dl-row2"><b>${escapeHtml(p.price)}</b>${changeHtml}</span></div>`
    );
  }
  const cls = tier === 0 ? 'dl' : 'dl dl-compact';
  return (
    `<div class="${cls}${bigCls}${stateCls}${barCls}" style="${style}"><span class="dl-name">${escapeHtml(p.name)}</span>` +
    `<b>${escapeHtml(p.price)}</b>${changeHtml}</div>`
  );
}

type Pt = { x: number; y: number };

function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const orient = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const onSegment = (p: Pt, q: Pt, r: Pt) =>
    q.x >= Math.min(p.x, r.x) - 0.5 && q.x <= Math.max(p.x, r.x) + 0.5 && q.y >= Math.min(p.y, r.y) - 0.5 && q.y <= Math.max(p.y, r.y) + 0.5;
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (Math.sign(o1) !== Math.sign(o2) && Math.sign(o3) !== Math.sign(o4)) return true;
  return (
    (Math.abs(o1) < 0.5 && onSegment(a, c, b)) ||
    (Math.abs(o2) < 0.5 && onSegment(a, d, b)) ||
    (Math.abs(o3) < 0.5 && onSegment(c, a, d)) ||
    (Math.abs(o4) < 0.5 && onSegment(c, b, d))
  );
}

/** Column-view leader line: straight from the bubble edge to the middle of the accent-bar edge. */
function columnLeaderPoints(cx: number, cy: number, r: number, box: Box): Pt[] {
  const anchor: Pt = { x: cx >= box.x + box.w / 2 ? box.x + box.w : box.x, y: box.y + box.h / 2 };
  const len = Math.hypot(anchor.x - cx, anchor.y - cy) || 1;
  return [{ x: cx + ((anchor.x - cx) / len) * r, y: cy + ((anchor.y - cy) / len) * r }, anchor];
}

/**
 * Change-extreme cards on the full-Malaysia district view: place each card
 * outside the Malaysia border but as close to the border/bubble as possible,
 * so the card never hides another bubble.
 */
function outsideMalaysiaPlacements(
  requests: LabelRequest[],
  bounds: { w: number; h: number },
  blocked: Box[],
  polygons: Pt[][],
  allCircles: { id: string; cx: number; cy: number; r: number }[]
): Map<string, Placement> {
  const overlaps = (a: Box, b: Box, pad = 0) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
  const pointInLandRing = (p: Pt, ring: Pt[]) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i].x, yi = ring[i].y, xj = ring[j].x, yj = ring[j].y;
      if ((yi > p.y) !== (yj > p.y) && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const ringBoxes = polygons.map((ring) => ({
    minX: Math.min(...ring.map((p) => p.x)),
    maxX: Math.max(...ring.map((p) => p.x)),
    minY: Math.min(...ring.map((p) => p.y)),
    maxY: Math.max(...ring.map((p) => p.y)),
  }));
  const boxIntersectsPolygons = (box: Box) => {
    if (!polygons.length) return false;
    const corners: Pt[] = [
      { x: box.x, y: box.y },
      { x: box.x + box.w, y: box.y },
      { x: box.x + box.w, y: box.y + box.h },
      { x: box.x, y: box.y + box.h },
      { x: box.x + box.w / 2, y: box.y + box.h / 2 },
    ];
    const edges: [Pt, Pt][] = [
      [corners[0], corners[1]],
      [corners[1], corners[2]],
      [corners[2], corners[3]],
      [corners[3], corners[0]],
    ];
    for (let ri = 0; ri < polygons.length; ri++) {
      const ring = polygons[ri];
      const rb = ringBoxes[ri];
      if (box.x + box.w < rb.minX || box.x > rb.maxX || box.y + box.h < rb.minY || box.y > rb.maxY) continue;
      if (corners.some((c) => pointInLandRing(c, ring))) return true;
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i];
        if (p.x > box.x && p.x < box.x + box.w && p.y > box.y && p.y < box.y + box.h) return true;
        const q = ring[(i + 1) % ring.length];
        if (edges.some(([a, b]) => segmentsCross(p, q, a, b))) return true;
      }
    }
    return false;
  };
  const segPointDist = (a: Pt, b: Pt, p: Pt) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  };
  const circleBoxOverlap = (box: Box, c: { cx: number; cy: number; r: number }, pad = 0) => {
    const nx = Math.max(box.x, Math.min(c.cx, box.x + box.w));
    const ny = Math.max(box.y, Math.min(c.cy, box.y + box.h));
    return Math.hypot(c.cx - nx, c.cy - ny) < c.r + pad;
  };

  const placed = new Map<string, Placement>();
  const placedBoxes: Box[] = [];
  const placedSegs: [Pt, Pt][] = [];
  const ordered = [...requests].sort((a, b) => Math.hypot(b.cx - bounds.w / 2, b.cy - bounds.h / 2) - Math.hypot(a.cx - bounds.w / 2, a.cy - bounds.h / 2));

  for (const req of ordered) {
    const { w, h } = req.sizes[0];
    const coversBubble = (box: Box) => allCircles.some((c) => circleBoxOverlap(box, c, 2));
    const lineCrossesBubble = (box: Box) => {
      const pts = columnLeaderPoints(req.cx, req.cy, req.r, box);
      const seg: [Pt, Pt] = [pts[0], pts[pts.length - 1]];
      return allCircles.some((c) => c.id !== req.id && segPointDist(seg[0], seg[1], { x: c.cx, y: c.cy }) < c.r + 1);
    };
    const lineCrossesPlaced = (box: Box) => {
      const pts = columnLeaderPoints(req.cx, req.cy, req.r, box);
      const seg: [Pt, Pt] = [pts[0], pts[pts.length - 1]];
      return placedSegs.some((s) => segmentsCross(seg[0], seg[1], s[0], s[1]));
    };
    // mode 0: outside Malaysia, covers no bubble, line crosses nothing.
    // mode 1: allow the leader line to cross. mode 2: also allow covering a
    // bubble. mode 3: last resort, keep only bounds/blocked/card-overlap rules.
    const valid = (box: Box, mode: 0 | 1 | 2 | 3) => {
      if (box.x < 4 || box.y < 4 || box.x + box.w > bounds.w - 4 || box.y + box.h > bounds.h - 4) return false;
      if (blocked.some((b) => overlaps(box, b, 2))) return false;
      if (placedBoxes.some((b) => overlaps(box, b, 4))) return false;
      if (mode < 3 && boxIntersectsPolygons(box)) return false;
      if (mode < 2 && coversBubble(box)) return false;
      if (mode < 1 && (lineCrossesBubble(box) || lineCrossesPlaced(box))) return false;
      return true;
    };

    const candidates: { box: Box; score: number }[] = [];
    const maxDist = Math.hypot(bounds.w, bounds.h);
    for (let angleDeg = 0; angleDeg < 360; angleDeg += 5) {
      const ang = (angleDeg * Math.PI) / 180;
      const ux = Math.cos(ang), uy = Math.sin(ang);
      for (let dist = 8; dist <= maxDist; dist += 8) {
        const centerDist = req.r + dist + Math.max(w, h) / 2;
        const cx = req.cx + ux * centerDist;
        const cy = req.cy + uy * centerDist;
        if (cx < -w || cx > bounds.w + w || cy < -h || cy > bounds.h + h) break;
        const box = { x: cx - w / 2, y: cy - h / 2, w, h };
        if (box.x < 4 || box.y < 4 || box.x + box.w > bounds.w - 4 || box.y + box.h > bounds.h - 4) continue;
        candidates.push({ box, score: dist });
      }
    }
    for (let y = 8; y <= bounds.h - h - 8; y += 10) {
      candidates.push({ box: { x: 8, y, w, h }, score: Math.hypot(req.cx - (8 + w / 2), req.cy - (y + h / 2)) });
      candidates.push({ box: { x: bounds.w - 8 - w, y, w, h }, score: Math.hypot(req.cx - (bounds.w - 8 - w / 2), req.cy - (y + h / 2)) });
    }
    for (let x = 8; x <= bounds.w - w - 8; x += 10) {
      candidates.push({ box: { x, y: 8, w, h }, score: Math.hypot(req.cx - (x + w / 2), req.cy - (8 + h / 2)) });
      candidates.push({ box: { x, y: bounds.h - 8 - h, w, h }, score: Math.hypot(req.cx - (x + w / 2), req.cy - (bounds.h - 8 - h / 2)) });
    }
    candidates.sort((a, b) => a.score - b.score);

    const chosen =
      candidates.find((c) => valid(c.box, 0)) ??
      candidates.find((c) => valid(c.box, 1)) ??
      candidates.find((c) => valid(c.box, 2)) ??
      candidates.find((c) => valid(c.box, 3));
    const box = chosen?.box ?? {
      x: Math.max(4, Math.min(bounds.w - 4 - w, req.cx + req.r + 6)),
      y: Math.max(4, Math.min(bounds.h - 4 - h, req.cy - h / 2)),
      w,
      h,
    };
    placed.set(req.id, { dx: box.x - req.cx, dy: box.y - req.cy, tier: 0, far: true });
    placedBoxes.push(box);
    const pts = columnLeaderPoints(req.cx, req.cy, req.r, box);
    placedSegs.push([pts[0], pts[pts.length - 1]]);
  }
  return placed;
}

/**
 * Non-fullscreen district view, trained from Muhammad's sorted real-map cards:
 * place each card as close as possible to its district, outside the district/state
 * border, never under controls or the legend, with no overlapping cards and no
 * crossing leader lines.
 */
function columnPlacements(requests: LabelRequest[], bounds: { w: number; h: number }, blocked: Box[], polygons: Pt[][] = []): Map<string, Placement> {
  const centroid = requests.length
    ? { x: requests.reduce((s, r) => s + r.cx, 0) / requests.length, y: requests.reduce((s, r) => s + r.cy, 0) / requests.length }
    : { x: bounds.w / 2, y: bounds.h / 2 };
  const TRAINED_OFFSET: Record<string, [number, number]> = {
    LANGKAWI: [-3.6, -13.3],
    'KUBANG PASU': [5.5, -19],
    'POKOK SENA': [19.3, -6.3],
    'KOTA SETAR': [-25, -1.2],
    PENDANG: [-30.2, 2.4],
    YAN: [-25.8, 7.9],
    'KUALA MUDA': [-25.7, 13.3],
    KULIM: [8.1, -3.7],
    'PADANG TERAP': [8.5, -14.5],
    SIK: [9.1, -4.2],
    BALING: [4.5, -4],
    TUMPAT: [-25.9, -11.3],
    'KOTA BHARU': [4.1, -11.2],
    'PASIR MAS': [-27, -7.3],
    BACHOK: [3.8, -4],
    'TANAH MERAH': [-31.9, -7],
    'PASIR PUTEH': [5.3, 0],
    JELI: [-26.5, -3.9],
    MACHANG: [9.3, 7.5],
    'KUALA KRAI': [11.6, 6.5],
    'GUA MUSANG': [16, 3.8],
    'KECIL LOJING': [-28.4, -3.9],
    LOJING: [-28.4, -3.9],
    SETIU: [3.6, -19.4],
    'KUALA NERUS': [4.7, -11.5],
    BESUT: [-25.5, -3.9],
    'KUALA TERENGGANU': [6.1, -3.8],
    'HULU TERENGGANU': [-27.4, -3.3],
    MARANG: [5.9, -0.5],
    DUNGUN: [-28.8, 0],
    KEMAMAN: [-28.4, -1.8],
    'TIMUR LAUT': [-23.1, -20.2],
    'SEBERANG PERAI UTARA': [8.3, -3.6],
    'SEBERANG PERAI TENGAH': [7.4, -3.6],
    'BARAT DAYA': [-26.3, -3.7],
    'SEBERANG PERAI SELATAN': [6.5, -4.5],
    'HULU PERAK': [11.1, -5.1],
    KERIAN: [-26.2, -12.8],
    'KUALA KANGSAR': [12.4, -13.2],
    'LARUT, MATANG & SELAMA': [-28.8, -1.6],
    'LARUT MATANG DAN SELAMA': [-28.8, -1.6],
    KINTA: [9.3, -11.3],
    MANJUNG: [-27.9, -9.8],
    KAMPAR: [6.8, -5.9],
    'PERAK TENGAH': [-30.1, -1.9],
    'BATANG PADANG': [7.3, -4.6],
    'HILIR PERAK': [-32.3, 0.2],
    MUALLIM: [6.5, -2.6],
    'BAGAN DATUK': [6.7, 9.1],
    'CAMERON HIGHLANDS': [-13.8, -20.6],
    LIPIS: [3.5, -21.7],
    JERANTUT: [12.4, -9.9],
    KUANTAN: [8.9, -7.1],
    RAUB: [-26.8, 1.6],
    MARAN: [17.2, -4.6],
    PEKAN: [8.6, -3.5],
    BENTONG: [-28.8, -1.1],
    TEMERLOH: [-22.6, 15.2],
    ROMPIN: [11.7, -4],
    BERA: [-23.3, 13],
    'SABAK BERNAM': [-28.3, -3.9],
    'HULU SELANGOR': [9.1, -4.1],
    'KUALA SELANGOR': [-29, -4],
    GOMBAK: [11, -3.9],
    'HULU LANGAT': [5.3, -3.8],
    KLANG: [-29.9, -3.7],
    PETALING: [13.2, 10.3],
    'KUALA LANGAT': [-29.9, -3.4],
    SEPANG: [6.6, 6.2],
    JELEBU: [-32, -7.9],
    JEMPOL: [9.6, -14.3],
    SEREMBAN: [-27.6, -12.1],
    'KUALA PILAH': [23.8, -4.4],
    TAMPIN: [9.8, -3.9],
    'PORT DICKSON': [-30.2, -3.8],
    REMBAU: [13.2, 15.5],
    'ALOR GAJAH': [-30.1, -3.9],
    JASIN: [6.8, -3.8],
    'MELAKA TENGAH': [-32.6, -3.8],
    SEGAMAT: [-23.3, -26],
    KLUANG: [-0.1, -36.8],
    MERSING: [8.9, -3.4],
    TANGKAK: [-25.3, 4.4],
    MUAR: [-27.7, 8.1],
    'KOTA TINGGI': [11.1, -7],
    'BATU PAHAT': [-25.2, 8.9],
    KULAI: [22.6, 2.6],
    PONTIAN: [-26.6, 1.9],
    'JOHOR BAHRU': [1.4, 7.7],
    LAWAS: [-27.5, -18.6],
    LIMBANG: [-26.8, -13.2],
    BINTULU: [-26.4, -18.2],
    MUKAH: [-26.8, -17.1],
    DARO: [-24.1, -13.1],
    MIRI: [-0.6, 6.7],
    SARIKEI: [-25, -11.9],
    SARATOK: [-25.6, -8.3],
    SIBU: [5.1, 1.2],
    KUCHING: [-25, -4.9],
    BETONG: [3.6, 1.4],
    SAMARAHAN: [-23.3, 4.1],
    'KOTA BELUD': [2.3, -33.4],
    TUARAN: [-20.6, -30.6],
    KUDAT: [9.5, -14.4],
    'KOTA MARUDU': [9.9, -14.1],
    PENAMPANG: [-20.7, -25.9],
    RANAU: [11.6, -16.3],
    'KOTA KINABALU': [-21.6, -13.1],
    SANDAKAN: [2.4, -10.7],
    PUTATAN: [-23.2, -7.3],
    KINABATANGAN: [11.2, -9],
    PAPAR: [-27.8, -3.4],
    BEAUFORT: [-26.1, -0.5],
    'LAHAD DATU': [11.1, -3.7],
    SIPITANG: [-24.7, -4.5],
    SEMPORNA: [4.7, -3.5],
    TENOM: [-21.4, 10.3],
    KENINGAU: [0.7, 18],
    TAWAU: [3.2, 4.4],
    'KUALA LUMPUR': [3, -12],
    'W. P. KUALA LUMPUR': [3, -12],
    'W.P. KUALA LUMPUR': [3, -12],
    PUTRAJAYA: [3, -12],
    'W. P. PUTRAJAYA': [3, -12],
    'W.P. PUTRAJAYA': [3, -12],
  };
  const overlaps = (a: Box, b: Box, pad = 0) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
  const pointInRing = (p: Pt, ring: Pt[]) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i].x, yi = ring[i].y, xj = ring[j].x, yj = ring[j].y;
      if ((yi > p.y) !== (yj > p.y) && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const ringBoxes = polygons.map((ring) => ({
    minX: Math.min(...ring.map((p) => p.x)),
    maxX: Math.max(...ring.map((p) => p.x)),
    minY: Math.min(...ring.map((p) => p.y)),
    maxY: Math.max(...ring.map((p) => p.y)),
  }));
  const boxIntersectsPolygons = (box: Box) => {
    if (!polygons.length) return false;
    const corners: Pt[] = [
      { x: box.x, y: box.y },
      { x: box.x + box.w, y: box.y },
      { x: box.x + box.w, y: box.y + box.h },
      { x: box.x, y: box.y + box.h },
      { x: box.x + box.w / 2, y: box.y + box.h / 2 },
    ];
    const edges: [Pt, Pt][] = [
      [corners[0], corners[1]],
      [corners[1], corners[2]],
      [corners[2], corners[3]],
      [corners[3], corners[0]],
    ];
    for (let ri = 0; ri < polygons.length; ri++) {
      const ring = polygons[ri];
      const rb = ringBoxes[ri];
      if (box.x + box.w < rb.minX || box.x > rb.maxX || box.y + box.h < rb.minY || box.y > rb.maxY) continue;
      if (corners.some((c) => pointInRing(c, ring))) return true;
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i];
        if (p.x > box.x && p.x < box.x + box.w && p.y > box.y && p.y < box.y + box.h) return true;
        const q = ring[(i + 1) % ring.length];
        if (edges.some(([a, b]) => segmentsCross(p, q, a, b))) return true;
      }
    }
    return false;
  };
  const segPointDist = (a: Pt, b: Pt, p: Pt) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  };

  const TRAINED_ORDER: Record<string, number> = {
    LANGKAWI: 0,
    'KUBANG PASU': 1,
    'PADANG TERAP': 2,
    'POKOK SENA': 3,
    'KOTA SETAR': 4,
    SIK: 5,
    PENDANG: 6,
    BALING: 7,
    YAN: 8,
    KULIM: 9,
    'KUALA MUDA': 10,
    TUMPAT: 11,
    'KOTA BHARU': 12,
    'PASIR MAS': 13,
    BACHOK: 14,
    'TANAH MERAH': 15,
    'PASIR PUTEH': 16,
    JELI: 17,
    MACHANG: 18,
    'KUALA KRAI': 19,
    'GUA MUSANG': 20,
    'KECIL LOJING': 21,
    LOJING: 21,
    SETIU: 22,
    'KUALA NERUS': 23,
    BESUT: 24,
    'KUALA TERENGGANU': 25,
    'HULU TERENGGANU': 26,
    MARANG: 27,
    DUNGUN: 28,
    KEMAMAN: 29,
    'TIMUR LAUT': 30,
    'SEBERANG PERAI UTARA': 31,
    'SEBERANG PERAI TENGAH': 32,
    'BARAT DAYA': 33,
    'SEBERANG PERAI SELATAN': 34,
    'HULU PERAK': 35,
    KERIAN: 36,
    'KUALA KANGSAR': 37,
    'LARUT, MATANG & SELAMA': 38,
    'LARUT MATANG DAN SELAMA': 38,
    KINTA: 39,
    MANJUNG: 40,
    KAMPAR: 41,
    'PERAK TENGAH': 42,
    'BATANG PADANG': 43,
    'HILIR PERAK': 44,
    MUALLIM: 45,
    'BAGAN DATUK': 46,
    'CAMERON HIGHLANDS': 47,
    LIPIS: 48,
    JERANTUT: 49,
    KUANTAN: 50,
    RAUB: 51,
    MARAN: 52,
    PEKAN: 53,
    BENTONG: 54,
    TEMERLOH: 55,
    ROMPIN: 56,
    BERA: 57,
    'SABAK BERNAM': 58,
    'HULU SELANGOR': 59,
    'KUALA SELANGOR': 60,
    GOMBAK: 61,
    'HULU LANGAT': 62,
    KLANG: 63,
    PETALING: 64,
    'KUALA LANGAT': 65,
    SEPANG: 66,
    JELEBU: 67,
    JEMPOL: 68,
    SEREMBAN: 69,
    'KUALA PILAH': 70,
    TAMPIN: 71,
    'PORT DICKSON': 72,
    REMBAU: 73,
    'ALOR GAJAH': 74,
    JASIN: 75,
    'MELAKA TENGAH': 76,
    SEGAMAT: 77,
    KLUANG: 78,
    MERSING: 79,
    TANGKAK: 80,
    MUAR: 81,
    'KOTA TINGGI': 82,
    'BATU PAHAT': 83,
    KULAI: 84,
    PONTIAN: 85,
    'JOHOR BAHRU': 86,
    LAWAS: 87,
    LIMBANG: 88,
    BINTULU: 89,
    MUKAH: 90,
    DARO: 91,
    MIRI: 92,
    SARIKEI: 93,
    SARATOK: 94,
    SIBU: 95,
    KUCHING: 96,
    BETONG: 97,
    SAMARAHAN: 98,
    'KOTA BELUD': 99,
    TUARAN: 100,
    KUDAT: 101,
    'KOTA MARUDU': 102,
    PENAMPANG: 103,
    RANAU: 104,
    'KOTA KINABALU': 105,
    SANDAKAN: 106,
    PUTATAN: 107,
    KINABATANGAN: 108,
    PAPAR: 109,
    BEAUFORT: 110,
    'LAHAD DATU': 111,
    SIPITANG: 112,
    SEMPORNA: 113,
    TENOM: 114,
    KENINGAU: 115,
    TAWAU: 116,
    'KUALA LUMPUR': 117,
    'W. P. KUALA LUMPUR': 117,
    'W.P. KUALA LUMPUR': 117,
    PUTRAJAYA: 118,
    'W. P. PUTRAJAYA': 118,
    'W.P. PUTRAJAYA': 118,
  };
  const ordered = [...requests].sort((a, b) => {
    const ao = TRAINED_ORDER[a.id.toUpperCase()];
    const bo = TRAINED_ORDER[b.id.toUpperCase()];
    if (ao !== undefined && bo !== undefined) return ao - bo;
    if (ao !== undefined) return -1;
    if (bo !== undefined) return 1;
    const da = Math.hypot(a.cx - centroid.x, a.cy - centroid.y);
    const db = Math.hypot(b.cx - centroid.x, b.cy - centroid.y);
    if (Math.abs(da - db) > 1) return db - da;
    return Math.atan2(a.cy - centroid.y, a.cx - centroid.x) - Math.atan2(b.cy - centroid.y, b.cx - centroid.x);
  });
  const placedItems: { req: LabelRequest; box: Box }[] = [];
  const placedSegs: [Pt, Pt][] = [];

  for (const req of ordered) {
    const { w, h } = req.sizes[0];
    const candidates: { box: Box; score: number }[] = [];
    const trained = TRAINED_OFFSET[req.id.toUpperCase()];
    if (trained) {
      candidates.push({ box: { x: req.cx + (trained[0] / 100) * bounds.w, y: req.cy + (trained[1] / 100) * bounds.h, w, h }, score: -1000 });
    }
    const baseAngle = Math.atan2(req.cy - centroid.y, req.cx - centroid.x);
    const angleOffsets = [0, -10, 10, -20, 20, -30, 30, -45, 45, -60, 60, -75, 75, -90, 90, -105, 105, -120, 120, 180];
    const distances = [14, 24, 36, 50, 66, 84, 104, 126, 150, 176, 204, 234, 266, 300, 336, 374, 414];
    for (const dist of distances) {
      for (const off of angleOffsets) {
        const ang = baseAngle + (off * Math.PI) / 180;
        const centerDist = req.r + dist + Math.max(w, h) / 2;
        const cx = req.cx + Math.cos(ang) * centerDist;
        const cy = req.cy + Math.sin(ang) * centerDist;
        candidates.push({ box: { x: cx - w / 2, y: cy - h / 2, w, h }, score: dist + Math.abs(off) * 0.7 });
      }
    }
    for (let k = -6; k <= 6; k++) {
      candidates.push({ box: { x: 8, y: req.cy - h / 2 + k * 20, w, h }, score: 200 + Math.abs(k) * 4 });
      candidates.push({ box: { x: bounds.w - 8 - w, y: req.cy - h / 2 + k * 20, w, h }, score: 200 + Math.abs(k) * 4 });
      candidates.push({ box: { x: req.cx - w / 2 + k * 24, y: 8, w, h }, score: 200 + Math.abs(k) * 4 });
      candidates.push({ box: { x: req.cx - w / 2 + k * 24, y: bounds.h - 8 - h, w, h }, score: 200 + Math.abs(k) * 4 });
    }
    candidates.sort((a, b) => a.score - b.score);

    const valid = (box: Box, relaxPolygon: boolean, relaxCrossing: boolean) => {
      if (box.x < 4 || box.y < 4 || box.x + box.w > bounds.w - 4 || box.y + box.h > bounds.h - 4) return false;
      if (blocked.some((b) => overlaps(box, b, 2))) return false;
      if (placedItems.some((p) => overlaps(box, p.box, 4))) return false;
      if (!relaxPolygon && boxIntersectsPolygons(box)) return false;
      const pts = columnLeaderPoints(req.cx, req.cy, req.r, box);
      const seg: [Pt, Pt] = [pts[0], pts[pts.length - 1]];
      if (placedItems.some((p) => segPointDist(seg[0], seg[1], { x: p.req.cx, y: p.req.cy }) < p.req.r + 1)) return false;
      if (!relaxCrossing && placedSegs.some((s) => segmentsCross(seg[0], seg[1], s[0], s[1]))) return false;
      return true;
    };

    let chosen = candidates.find((c) => valid(c.box, false, false));
    if (!chosen && !trained) {
      const fine: { box: Box; score: number }[] = [];
      for (let dist = 10; dist <= 430; dist += 8) {
        for (let off = -180; off <= 180; off += 5) {
          const ang = baseAngle + (off * Math.PI) / 180;
          const centerDist = req.r + dist + Math.max(w, h) / 2;
          fine.push({
            box: { x: req.cx + Math.cos(ang) * centerDist - w / 2, y: req.cy + Math.sin(ang) * centerDist - h / 2, w, h },
            score: dist + Math.abs(off) * 0.7,
          });
        }
      }
      for (let y = 8; y <= bounds.h - h - 8; y += 10) {
        fine.push({ box: { x: 8, y, w, h }, score: 300 });
        fine.push({ box: { x: bounds.w - 8 - w, y, w, h }, score: 300 });
      }
      for (let x = 8; x <= bounds.w - w - 8; x += 10) {
        fine.push({ box: { x, y: 8, w, h }, score: 300 });
        fine.push({ box: { x, y: bounds.h - 8 - h, w, h }, score: 300 });
      }
      fine.sort((a, b) => a.score - b.score);
      chosen = fine.find((c) => valid(c.box, false, false));
    }
    if (trained) {
      const box = { x: req.cx + (trained[0] / 100) * bounds.w, y: req.cy + (trained[1] / 100) * bounds.h, w, h };
      box.x = Math.max(4, Math.min(bounds.w - 4 - w, box.x));
      box.y = Math.max(4, Math.min(bounds.h - 4 - h, box.y));
      for (const b of blocked) {
        if (!overlaps(box, b, 2)) continue;
        if (b.x < 60 && b.y < bounds.h / 2) box.x = b.x + b.w + 4;
        else if (b.y > bounds.h / 2) box.y = b.y - h - 4;
        else box.y = b.y + b.h + 4;
      }
      let guard = 0;
      while (guard++ < 12) {
        const hit = placedItems.find((p) => overlaps(box, p.box, 4));
        if (!hit) break;
        box.y = hit.box.y + hit.box.h + 6;
        if (box.y + h > bounds.h - 4) box.y = bounds.h - 4 - h;
      }
      chosen = { box, score: -1000 };
    }
    if (!chosen) continue;
    placedItems.push({ req, box: chosen.box });
    const pts = columnLeaderPoints(req.cx, req.cy, req.r, chosen.box);
    placedSegs.push([pts[0], pts[pts.length - 1]]);
  }

  const placed = new Map<string, Placement>();
  for (const { req, box } of placedItems) {
    placed.set(req.id, { dx: box.x - req.cx, dy: box.y - req.cy, tier: 0, far: true });
  }
  return placed;
}

/**
 * Shows each district's name, price and change next to its bubble, so nothing has to be
 * hovered. A label is moved to another side of its bubble, or shrunk to one line, when it
 * would cover something. A district that still has no room keeps its hover pop-up.
 */
export function DistrictLabels({
  bubbles,
  big = false,
  priceOnly = false,
  unitLabel = 'daerah',
  viewKey,
  onLabelled,
  areas,
  extremeTitles,
  changeExtremeTitles,
  missingListOpen = false,
}: {
  bubbles: LabelBubble[];
  /** True in the full-screen district view: labels are drawn bigger. */
  big?: boolean;
  /** True in price mode: labels show name and price only, with no percentage. */
  priceOnly?: boolean;
  /** Word used in the "no room" note: "daerah" for districts, "negeri" for states. */
  unitLabel?: string;
  /** Changes whenever the map moves to another view (another state), so the labels are laid out again. */
  viewKey: string;
  /** Names of the districts that got a label (the rest still show the hover pop-up). */
  onLabelled: (labelled: Set<string>) => void;
  /** District/state outlines used to keep non-fullscreen cards outside the border. */
  areas?: FeatureCollection;
  /** When set, only these districts get cards, each with its extreme-price title. */
  extremeTitles?: Map<string, string>;
  /** When set, only these districts get cards, each with its extreme-change title. */
  changeExtremeTitles?: Map<string, string>;
  /** True while the right-side missing-district list panel is open. */
  missingListOpen?: boolean;
}) {
  const map = useMap();
  const fullNames = unitLabel === 'negeri';
  const extremeTitlesAll = changeExtremeTitles ?? extremeTitles;
  const changeExtremeMode = !!changeExtremeTitles;
  const extremeMode = !!extremeTitlesAll;
  const outsideDistrict = !fullNames && !big && !extremeMode;
  const [tick, setTick] = useState(0);
  const redo = useCallback(() => setTick((t) => t + 1), []);
  // Labels keep their side of the bubble while the map is dragged, and are laid out again after zooming or resizing.
  // One fixed set of handlers. A new object on every render would make react-leaflet remove and re-add
  // them each time, and a zoom that happens in that gap (the reset button) would be missed.
  const handlers = useMemo(() => ({ zoomend: redo, resize: redo }), [redo]);
  useMapEvents(handlers);

  const [layout, setLayout] = useState<{
    placed: Map<string, Placement>;
    sizes: Map<string, { w: number; h: number }[]>;
    lines: { key: string; color: string; points: LatLngTuple[] }[];
    sides: Map<string, 'left' | 'right'>;
  }>({ placed: new Map(), sizes: new Map(), lines: [], sides: new Map() });

  // An effect (not a render-time calculation), so it runs after the map has moved to the chosen state.
  useEffect(() => {
    const size = map.getSize();
    const pts = bubbles
      .filter((b) => !extremeMode || extremeTitlesAll!.has(b.label))
      .map((b) => ({ b, pt: map.latLngToContainerPoint(b.center) }));
    // Labels whose line reads better on a particular side of the bubble.
    const PREFERRED_SIDE: Record<string, LabelRequest['prefer']> = {
      LANGKAWI: 'below',
      'KUBANG PASU': 'above-right',
      'PADANG TERAP': 'right',
      'HULU LANGAT': 'right',
      KUCHING: 'above-right',
      'PULAU PINANG': 'left',
    };
    const STATE_PREFERRED_SIDE: Record<string, LabelRequest['prefer']> = {
      PERLIS: 'above-left-outside',
      KEDAH: 'left-outside',
      'PULAU PINANG': 'left-outside',
      PERAK: 'left-outside',
      SELANGOR: 'slightly-above-left-outside',
      'W.P. KUALA LUMPUR': 'left-outside',
      'W.P. PUTRAJAYA': 'left-outside',
      MELAKA: 'left-outside',
      'NEGERI SEMBILAN': 'left-outside',
      KELANTAN: 'right-far',
      TERENGGANU: 'right-outside',
      PAHANG: 'right-far',
      JOHOR: 'left-outside',
      SARAWAK: 'above-left-far',
      'W.P. LABUAN': 'left-far',
      SABAH: 'right-far',
    };
    const STATE_LEFT_ORDER: Record<string, number> = {
      PERLIS: 0,
      KEDAH: 1,
      'PULAU PINANG': 2,
      PERAK: 3,
      SELANGOR: 4,
      'W.P. KUALA LUMPUR': 5,
      'W.P. PUTRAJAYA': 6,
      'NEGERI SEMBILAN': 7,
      MELAKA: 8,
      JOHOR: 9,
    };
    // Fullscreen Negeri positions trained from Muhammad's sorted simulation (re-trained 3 Dec 2026):
    // card offset from its dot, in percent of the map bounds.
    const STATE_TRAINED_OFFSET: Record<string, [number, number]> = {
      PERLIS: [1.1, -2.7],
      KEDAH: [-7, -1.6],
      'PULAU PINANG': [-7.6, -1.6],
      PERAK: [-6.6, -1.5],
      SELANGOR: [-7.7, -2.3],
      'W.P. KUALA LUMPUR': [-7.8, 0.5],
      'KUALA LUMPUR': [-7.8, 0.5],
      'W.P. PUTRAJAYA': [-7.4, 2.7],
      PUTRAJAYA: [-7.4, 2.7],
      'NEGERI SEMBILAN': [-7.1, 3.9],
      MELAKA: [-6.9, 5.2],
      JOHOR: [3.3, -1.9],
      KELANTAN: [1.8, -8.4],
      TERENGGANU: [2.2, -1.7],
      PAHANG: [3.1, -1.7],
      SARAWAK: [-8.2, -1.7],
      'W.P. LABUAN': [-7.4, -1.3],
      LABUAN: [-7.4, -1.3],
      SABAH: [1.5, -1.4],
    };
    const centroid = pts.length
      ? { x: pts.reduce((s, p) => s + p.pt.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.pt.y, 0) / pts.length }
      : { x: size.x / 2, y: size.y / 2 };
    const requests: LabelRequest[] = pts.map(({ b, pt }) => ({
      id: b.label,
      cx: pt.x,
      cy: pt.y,
      r: b.radius,
      sizes: sizesFor(b, big, fullNames, priceOnly, outsideDistrict, extremeMode ? extremeTitlesAll!.get(b.label) : undefined, changeExtremeMode),
      prefer: outsideDistrict ? undefined : (fullNames ? STATE_PREFERRED_SIDE : PREFERRED_SIDE)[b.label.toUpperCase()],
      order: fullNames ? STATE_LEFT_ORDER[b.label.toUpperCase()] : undefined,
      outside: outsideDistrict,
      outsideAngle: outsideDistrict ? Math.atan2(pt.y - centroid.y, pt.x - centroid.x) : undefined,
    }));
    // Muhammad (3 Dec 2026): in Paparan Harga Minggu Terkini at the
    // fullscreen Negeri page every state card is at least as long as the
    // Pulau Pinang card; states needing more characters keep their length.
    if (fullNames && priceOnly) {
      // Baseline comes from the Pulau Pinang name itself, so the rule holds
      // for every variety and level even when Pulau Pinang has no price.
      const pp = pts.find((p) => p.b.label.toUpperCase() === 'PULAU PINANG');
      const ppW = Math.ceil(
        Math.max(textWidth('Pulau Pinang', 600, 9) + 2, pp ? textWidth(formatCurrency(pp.b.price), 700, 11) : 0) + CHROME
      );
      for (const r of requests) r.sizes = r.sizes.map((sz) => ({ w: Math.max(sz.w, ppW), h: sz.h }));
    }
    const circles = pts.map(({ b, pt }) => ({ cx: pt.x, cy: pt.y, r: b.radius }));
    const allCircles = bubbles.map((b) => {
      const pt = map.latLngToContainerPoint(b.center);
      return { id: b.label, cx: pt.x, cy: pt.y, r: b.radius };
    });
    // Areas that already hold something: the zoom buttons (top-left) and the legend (bottom-left).
    const blocked: Box[] = [
      { x: 6, y: 6, w: 44, h: 160 }, // zoom buttons, eye button and price-mode button below them
      { x: size.x - 66, y: 6, w: 60, h: 34 }, // reset and full screen buttons (top right)
      { x: 8, y: size.y - 52, w: Math.min(size.x - 16, 300), h: 46 },
      // Full screen (state and district pages) shows the title + Varieti/Peringkat
      // filters at top middle: keep every card clear of that overlay.
      ...((fullNames || big || extremeMode) ? [{ x: Math.max(54, size.x / 2 - 290), y: 14, w: Math.min(580, size.x - 120), h: 132 }] : []),
      // Muhammad (6 Dec 2026): keep district cards clear of the right-side
      // missing-district list panel when it is open.
      ...(missingListOpen ? [{ x: Math.max(0, size.x - 350), y: 48, w: Math.min(340, size.x), h: Math.max(0, Math.min(size.y * 0.6, size.y - 58)) }] : []),
    ];
    const bounds = { w: size.x, h: size.y };
    const polygons: Pt[][] = [];
    if ((outsideDistrict || changeExtremeMode) && areas) {
      const ringStep = changeExtremeMode ? 1 : 3;
      for (const feature of areas.features) {
        const geom = feature.geometry;
        if (!geom || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon')) continue;
        const polys = geom.type === 'MultiPolygon' ? geom.coordinates : [geom.coordinates];
        for (const poly of polys) {
          const ring = poly[0].filter((_, idx) => idx % ringStep === 0).map(([lng, lat]) => {
            const p = map.latLngToContainerPoint([lat, lng]);
            return { x: p.x, y: p.y };
          });
          if (ring.length > 2) polygons.push(ring);
        }
      }
    }
    let placed = changeExtremeMode
      ? outsideMalaysiaPlacements(requests, bounds, blocked, polygons, allCircles)
      : outsideDistrict
        ? columnPlacements(requests, bounds, blocked, polygons)
        : layoutLabels(requests, circles, bounds, blocked);
    // Some districts have no room, so the note "N daerah tiada ruang" will show at the top right:
    // lay out again with that corner kept free, so the note never covers a label.
    if (!outsideDistrict && !changeExtremeMode && placed.size < requests.length) {
      placed = layoutLabels(requests, circles, bounds, [...blocked, { x: size.x - 190, y: 46, w: 182, h: 58 }]);
    }
    // Full-screen district view: every district's info must show. Force-place any
    // label the layout dropped, searching outward from its bubble for a free spot.
    if ((big || (extremeMode && !changeExtremeMode)) && !fullNames && placed.size < requests.length) {
      const overlapsBox = (a: Box, b: Box, pad = 0) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
      const offsetCache = new Map<string, { dx: number; dy: number; d: number }[]>();
      const placedBoxes: Box[] = requests
        .filter((r) => placed.has(r.id))
        .map((r) => {
          const pl = placed.get(r.id)!;
          const { w, h } = r.sizes[pl.tier];
          return { x: r.cx + pl.dx, y: r.cy + pl.dy, w, h };
        });
      for (const req of requests) {
        if (placed.has(req.id)) continue;
        let done = false;
        for (const tier of [2, 1, 0]) {
          if (done || tier >= req.sizes.length) continue;
          const { w, h } = req.sizes[tier];
          // Precomputed offsets sorted by distance, shared across labels of the
          // same card size, so placing a missing label stays fast.
          const cacheKey = `${w}x${h}`;
          let offsets = offsetCache.get(cacheKey);
          if (!offsets) {
            offsets = [];
            for (let dy = -bounds.h; dy <= bounds.h; dy += 16) {
              for (let dx = -bounds.w; dx <= bounds.w; dx += 16) {
                offsets.push({ dx, dy, d: Math.hypot(dx + w / 2, dy + h / 2) });
              }
            }
            offsets.sort((a, b) => a.d - b.d);
            offsetCache.set(cacheKey, offsets);
          }
          const candidates: { x: number; y: number; d: number }[] = [];
          for (const o of offsets) {
            const x = req.cx + o.dx;
            const y = req.cy + o.dy;
            if (x < 4 || y < 4 || x + w > bounds.w - 4 || y + h > bounds.h - 4) continue;
            candidates.push({ x, y, d: o.d });
          }
          for (const c of candidates) {
            const box: Box = { x: c.x, y: c.y, w, h };
            if (blocked.some((b) => overlapsBox(box, b, 2))) continue;
            if (placedBoxes.some((b) => overlapsBox(box, b, 4))) continue;
            placed.set(req.id, { dx: c.x - req.cx, dy: c.y - req.cy, tier, far: true });
            placedBoxes.push(box);
            done = true;
            break;
          }
        }
        if (!done) {
          // Last resort: beside the bubble, clamped into view, so the info still shows.
          const tier = Math.min(2, req.sizes.length - 1);
          const { w, h } = req.sizes[tier];
          const x = Math.max(4, Math.min(bounds.w - 4 - w, req.cx + req.r + 6));
          const y = Math.max(4, Math.min(bounds.h - 4 - h, req.cy - h / 2));
          placed.set(req.id, { dx: x - req.cx, dy: y - req.cy, tier, far: true });
          placedBoxes.push({ x, y, w, h });
        }
      }
    }
    if (fullNames) {
      const overlapsBox = (a: Box, b: Box, pad = 0) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
      const trainedPlaced = new Map(placed);
      const placedBoxes: Box[] = [];
      // Place west state cards in their trained top-to-bottom order so the
      // de-overlap push-down keeps Negeri Sembilan above Melaka and under
      // Putrajaya on every screen.
      const ordered = [...requests].sort((a, b) => (STATE_LEFT_ORDER[a.id.toUpperCase()] ?? 99) - (STATE_LEFT_ORDER[b.id.toUpperCase()] ?? 99));
      for (const req of ordered) {
        const t = STATE_TRAINED_OFFSET[req.id.toUpperCase()];
        if (!t) continue;
        const { w, h } = req.sizes[0];
        const box: Box = { x: req.cx + (t[0] / 100) * bounds.w, y: req.cy + (t[1] / 100) * bounds.h, w, h };
        // Muhammad (3 Dec 2026): these state cards sit level with their dot so
        // the leader line runs straight across instead of diagonally.
        if (['PAHANG', 'JOHOR', 'PERAK', 'SARAWAK', 'SABAH', 'W.P. LABUAN', 'LABUAN'].includes(req.id.toUpperCase())) box.y = req.cy - h / 2;
        // Muhammad (3 Dec 2026): Perlis card sits right of its dot with an
        // 11px leader line from the bubble edge to the card.
        if (req.id.toUpperCase() === 'PERLIS') { box.x = req.cx + req.r + 11; box.y = req.cy - h / 2 - 12; }
        // Muhammad (3 Dec 2026): Perak card sticks to its dot with a fixed
        // 10px leader line from the bubble edge to the card.
        if (req.id.toUpperCase() === 'PERAK') { box.x = req.cx - req.r - 10 - w; box.y = req.cy - h / 2; }
        // Muhammad (3 Dec 2026): Paparan Harga Minggu Terkini uses the same
        // card positions as the comparison view. Price-mode cards are
        // narrower (no percent), so west cards keep the same right edge.
        if (priceOnly && req.id.toUpperCase() !== 'PERAK' && req.id.toUpperCase() !== 'PERLIS') {
          const b = pts.find((p) => p.b.label === req.id)?.b;
          if (b && req.cx >= box.x + w / 2) box.x += sizesFor(b, false, true, false)[0].w - w;
        }
        box.x = Math.max(4, Math.min(bounds.w - 4 - w, box.x));
        box.y = Math.max(4, Math.min(bounds.h - 4 - h, box.y));
        for (const b of blocked) {
          if (!overlapsBox(box, b, 2)) continue;
          if (b.x < 60 && b.y < bounds.h / 2) box.x = b.x + b.w + 4;
          else if (b.y > bounds.h / 2) box.y = b.y - h - 4;
          else box.y = b.y + b.h + 4;
        }
        let guard = 0;
        while (guard++ < 12) {
          const hit = placedBoxes.find((p) => overlapsBox(box, p, 4));
          if (!hit) break;
          box.y = hit.y + hit.h + 6;
          if (box.y + h > bounds.h - 4) box.y = bounds.h - 4 - h;
        }
        placedBoxes.push(box);
        trainedPlaced.set(req.id, { dx: box.x - req.cx, dy: box.y - req.cy, tier: 0, far: true });
      }
      placed = trainedPlaced;
    }
    const sizes = new Map(requests.map((r) => [r.id, r.sizes]));

    // Every label gets a flexible line back to its bubble: a 45-degree diagonal out of the
    // bubble, then a horizontal run into the middle of the label side facing the bubble.
    // The layout already picked positions whose lines cross the least.
    const lines: { key: string; color: string; points: LatLngTuple[] }[] = [];
    const sides = new Map<string, 'left' | 'right'>();
    for (const { b, pt } of pts) {
      const place = placed.get(b.label);
      if (!place) continue;
      const { w, h } = sizes.get(b.label)![place.tier];
      const box = { x: pt.x + place.dx, y: pt.y + place.dy, w, h };
      sides.set(b.label, pt.x >= box.x + w / 2 ? 'right' : 'left');
      const points = (outsideDistrict || fullNames || extremeMode ? columnLeaderPoints(pt.x, pt.y, b.radius, box) : leaderPoints(pt.x, pt.y, b.radius, box)).map((p) => {
        const ll = map.containerPointToLatLng(point(p.x, p.y));
        return [ll.lat, ll.lng] as LatLngTuple;
      });
      lines.push({ key: b.label, color: b.color, points });
    }
    setLayout({ placed, sizes, lines, sides });  }, [map, bubbles, big, fullNames, priceOnly, tick, viewKey, areas, extremeTitles, changeExtremeTitles]);

  const labelled = useMemo(() => new Set(layout.placed.keys()), [layout]);
  useEffect(() => onLabelled(labelled), [labelled, onLabelled]);

  const missing = bubbles.filter((b) => (!extremeMode || extremeTitlesAll!.has(b.label)) && !labelled.has(b.label)).length;
  return (
    <>
      {layout.lines.map((l) => (
        <Polyline
          key={`line-${l.key}-${l.points.flat().join(',')}`}
          positions={l.points}
          interactive={false}
          pathOptions={{ color: LINE_COLOR[l.color] ?? l.color, weight: 0.5, opacity: 0.95 }}
        />
      ))}

      {bubbles.map((b) => {
        const place = layout.placed.get(b.label);
        if (!place) return null;
        const { w, h } = layout.sizes.get(b.label)![place.tier];
        return (
          <Marker
            key={`${b.label}-${place.tier}-${Math.round(place.dx)}-${Math.round(place.dy)}-${b.price}-${b.change}`}
            position={b.center}
            interactive={false}
            keyboard={false}
            zIndexOffset={1000}
            icon={divIcon({
              className: 'dl-wrap',
              html: labelHtml(b, place.tier, w, h, big, fullNames, priceOnly, outsideDistrict, layout.sides.get(b.label) ?? 'left', extremeTitlesAll?.get(b.label), changeExtremeMode),
              iconSize: [w, h],
              iconAnchor: [-place.dx, -place.dy],
            })}
          />
        );
      })}

      {missing > 0 &&
        createPortal(
          <div className="pointer-events-none absolute right-3 top-[46px] z-[1000] max-w-[11rem] rounded-lg bg-white/90 px-2.5 py-1.5 text-[11px] leading-snug text-slate-500 shadow ring-1 ring-slate-200">
            {missing} {unitLabel} tiada ruang untuk label. Halakan tetikus pada bulatannya.
          </div>,
          map.getContainer()
        )}
    </>
  );
}
