'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Card, Task } from './model';
import { relations, type Exchange } from './star-data';
import { StarDetails } from './StarDetails';
import {
  PANORAMA_3D_HOME_CAMERA,
  PANORAMA_GRADE_RADIUS,
  buildPanorama3DScene,
  buildPanoramaClusterSummary,
  clampPanorama3DCamera,
  computeFlyInCameraForCluster,
  computePanorama3DFocus,
  hitTestPanorama3D,
  parseStudioGradeRank,
  projectPanorama3DFrame,
  visibleFlows,
  type LiveFlow,
  type Panorama3DCamera,
  type Panorama3DFocusResult,
  type PanoramaClusterSummary,
  type PanoramaHomologousTint,
  type PanoramaStarStatus,
  type ProjectedPanorama3DFrame,
  type StarFilter,
  type StarNode,
  type StudioDepartmentRow,
} from './star-map';
import s from './stars.module.css';

const FLY_IN_DURATION_MS = 450;

export type StarView = {
  query: string;
  filter: StarFilter;
  a: string;
  b: string;
  reverse: boolean;
  camera?: Panorama3DCamera;
  drawerTeamId?: string | null;
};

export type Overview = {
  initial?: StarView;
  onTeam: (key: string, view: StarView) => void;
  networkId: string;
  nodes: readonly StarNode[];
  departments?: readonly StudioDepartmentRow[];
  cards?: readonly Card[];
  live?: { events: readonly LiveFlow[]; now: number };
};

type GlowSpriteKind = 'ice' | 'champagne' | 'periwinkle' | 'working' | 'idle' | 'fault';

let cachedGlowSprites: Record<GlowSpriteKind, HTMLCanvasElement> | null = null;

function getGlowSprites(): Record<GlowSpriteKind, HTMLCanvasElement> | null {
  if (typeof document === 'undefined') return null;
  if (cachedGlowSprites) return cachedGlowSprites;

  const makeSprite = (inner: string, mid: string, outer: string): HTMLCanvasElement => {
    const cv = document.createElement('canvas');
    cv.width = 64;
    cv.height = 64;
    const gctx = cv.getContext('2d');
    if (gctx) {
      const grad = gctx.createRadialGradient(32, 32, 0.8, 32, 32, 31);
      grad.addColorStop(0, inner);
      grad.addColorStop(0.28, mid);
      grad.addColorStop(0.64, outer);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      gctx.fillStyle = grad;
      gctx.fillRect(0, 0, 64, 64);
    }
    return cv;
  };

  cachedGlowSprites = {
    ice: makeSprite('rgba(232, 242, 255, 0.92)', 'rgba(176, 208, 250, 0.34)', 'rgba(104, 152, 226, 0.07)'),
    champagne: makeSprite('rgba(248, 241, 228, 0.90)', 'rgba(226, 210, 182, 0.30)', 'rgba(168, 152, 128, 0.06)'),
    periwinkle: makeSprite('rgba(236, 239, 255, 0.90)', 'rgba(184, 196, 248, 0.32)', 'rgba(122, 138, 218, 0.07)'),
    working: makeSprite('rgba(209, 250, 229, 0.96)', 'rgba(52, 211, 153, 0.46)', 'rgba(16, 185, 129, 0.10)'),
    idle: makeSprite('rgba(254, 243, 199, 0.94)', 'rgba(251, 191, 36, 0.42)', 'rgba(245, 158, 11, 0.09)'),
    fault: makeSprite('rgba(254, 226, 226, 0.96)', 'rgba(248, 113, 113, 0.45)', 'rgba(239, 68, 68, 0.10)'),
  };
  return cachedGlowSprites;
}

function starCoreColor(status: PanoramaStarStatus, tint: PanoramaHomologousTint): string {
  if (status === 'working') return '#6EE7B7';
  if (status === 'idle') return '#FCD34D';
  if (status === 'fault') return '#FCA5A5';
  if (status === 'offline') return '#475569';
  if (tint === 'champagne') return '#EFE7D8';
  if (tint === 'periwinkle') return '#E2E7FA';
  return '#DCE8FA';
}

function gradePillPalette(gradeRank: number): { bg: string; border: string; text: string } {
  if (gradeRank >= 4) {
    return { bg: 'rgba(251, 191, 36, 0.18)', border: 'rgba(251, 191, 36, 0.48)', text: '#FDE68A' };
  }
  if (gradeRank === 3) {
    return { bg: 'rgba(56, 189, 248, 0.18)', border: 'rgba(56, 189, 248, 0.45)', text: '#BAE6FD' };
  }
  if (gradeRank === 2) {
    return { bg: 'rgba(52, 211, 153, 0.16)', border: 'rgba(52, 211, 153, 0.40)', text: '#A7F3D0' };
  }
  return { bg: 'rgba(148, 163, 184, 0.14)', border: 'rgba(148, 163, 184, 0.28)', text: '#CBD5E1' };
}

function statusDotColor(status: PanoramaStarStatus): string {
  if (status === 'working') return '#34D399';
  if (status === 'idle') return '#FBBF24';
  if (status === 'fault') return '#F87171';
  if (status === 'offline') return '#64748B';
  return '#93C5FD';
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function renderObservatoryCanvas2D(
  ctx: CanvasRenderingContext2D,
  frame: ProjectedPanorama3DFrame,
  opts: {
    dpr: number;
    hoveredTeamId: string | null;
    activeDrawerTeamId: string | null;
    focusedMemberId: string | null;
    baseFocus: Panorama3DFocusResult;
    selA: string;
    selB: string;
    selRelatedNodeIds: ReadonlySet<string>;
    selActive: boolean;
  },
): void {
  const { width, height } = frame;
  const {
    dpr,
    hoveredTeamId,
    activeDrawerTeamId,
    focusedMemberId,
    baseFocus,
    selA,
    selB,
    selRelatedNodeIds,
    selActive,
  } = opts;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  // 1. Velvet midnight deep-space background (continuous single cosmos — ZERO segmented islands)
  const bgGrad = ctx.createRadialGradient(
    width * 0.48,
    height * 0.48,
    18,
    width * 0.50,
    height * 0.50,
    Math.max(width, height) * 0.78,
  );
  bgGrad.addColorStop(0, '#081226');
  bgGrad.addColorStop(0.54, '#050A17');
  bgGrad.addColorStop(1, '#03060E');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Ultra-subtle continuous Milky Way diagonal river wash (alpha <= 0.026, 0 heavy nebula blobs!)
  const riverGrad = ctx.createLinearGradient(width * 0.06, height * 0.22, width * 0.94, height * 0.78);
  riverGrad.addColorStop(0, 'rgba(148, 190, 248, 0.006)');
  riverGrad.addColorStop(0.32, 'rgba(176, 208, 252, 0.026)');
  riverGrad.addColorStop(0.66, 'rgba(210, 214, 246, 0.024)');
  riverGrad.addColorStop(1, 'rgba(148, 190, 248, 0.006)');
  ctx.fillStyle = riverGrad;
  ctx.fillRect(0, 0, width, height);

  // Broad homologous temperature washes (ice / champagne / periwinkle, <= 0.030 alpha -> 0)
  for (const d of frame.domains) {
    const rgb =
      d.domain.tint === 'champagne'
        ? '224, 210, 184'
        : d.domain.tint === 'periwinkle'
          ? '184, 198, 246'
          : '168, 204, 248';
    const r = Math.max(180, d.atmoR * 1.42);
    const g = ctx.createRadialGradient(d.atmoX, d.atmoY, 4, d.atmoX, d.atmoY, r);
    g.addColorStop(0, `rgba(${rgb}, 0.030)`);
    g.addColorStop(0.50, `rgba(${rgb}, 0.012)`);
    g.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(d.atmoX, d.atmoY, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Far-field non-node cosmetic stardust specks
  for (const ad of frame.ambientDust) {
    if (ad.alpha <= 0.008) continue;
    ctx.fillStyle = `rgba(206, 224, 250, ${ad.alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(ad.x, ad.y, ad.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Restrained focus: on hover ("其他不用highlight"), nonMatchDim = 1.0 (zero heavy background dimming!)
  const isHoverHighlight = !selActive && baseFocus.isHoverOnly;
  const isFilterHighlight = !selActive && baseFocus.active && !baseFocus.isHoverOnly;
  const nonMatchDim = selActive ? 0.20 : isFilterHighlight ? 0.20 : baseFocus.nonMatchDim;

  // Soft celestial spotlight halo ONLY behind the single hovered or flown-in star-system (ZERO ellipse borders!)
  const spotlightTeamId = hoveredTeamId ?? activeDrawerTeamId;
  if (spotlightTeamId) {
    const spotTeam = frame.teams.find(t => t.team.id === spotlightTeamId);
    if (spotTeam) {
      const haloR = Math.max(44, spotTeam.r * 1.38);
      const hg = ctx.createRadialGradient(spotTeam.x, spotTeam.y, 2, spotTeam.x, spotTeam.y, haloR);
      const peak = hoveredTeamId === spotlightTeamId ? 0.105 : 0.085;
      hg.addColorStop(0, `rgba(125, 211, 252, ${peak})`);
      hg.addColorStop(0.52, `rgba(56, 189, 248, ${(peak * 0.34).toFixed(3)})`);
      hg.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(spotTeam.x, spotTeam.y, haloR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 3. Downward commander hierarchy threads (D4 -> D3 -> D2; never cross-highlighted on hover!)
  ctx.lineCap = 'round';
  for (const he of frame.hierarchyEdges) {
    const inFocusSubtree =
      frame.focusedSubtreeTeamIds.size > 0
      && (frame.focusedSubtreeTeamIds.has(he.toTeamId) || frame.focusedSubtreeTeamIds.has(he.fromTeamId));
    let alpha = he.alpha;
    if (selActive || isFilterHighlight) alpha *= 0.25;
    else if (inFocusSubtree && frame.lodT > 0.2) alpha = Math.max(alpha, 0.30);

    ctx.strokeStyle = `rgba(182, 206, 242, ${alpha.toFixed(3)})`;
    ctx.lineWidth = he.kind === 'cmd-l1-l2' ? 0.85 : 0.72;
    ctx.beginPath();
    ctx.moveTo(he.x1, he.y1);
    ctx.quadraticCurveTo(he.cx, he.cy, he.x2, he.y2);
    ctx.stroke();
  }

  // 4. Sun <-> Actively Interacting Planet filaments + flowing pulse photons (silent planets have 0 lines!)
  for (const sp of frame.sunPlanetLinks) {
    const inHoveredSingleTeam = isHoverHighlight && hoveredTeamId === sp.teamId;
    const hot =
      inHoveredSingleTeam
      || (frame.focusedSubtreeTeamIds.has(sp.teamId) && frame.lodT > 0.15)
      || (selActive && (selRelatedNodeIds.has(sp.sunNodeId) || selRelatedNodeIds.has(sp.planetNodeId)))
      || (isFilterHighlight && baseFocus.highlightedNodeIds.has(sp.planetNodeId));
    const dimMult =
      !hot && (selActive || isFilterHighlight)
        ? 0.16
        : !hot && frame.focusedSubtreeTeamIds.size > 0 && frame.lodT > 0
          ? 1 - 0.68 * frame.lodT
          : 1.0;

    const rgb = sp.kind === 'delivery' ? '251, 191, 36' : '56, 189, 248';
    const baseLineAlpha = (inHoveredSingleTeam ? 0.48 : hot ? 0.60 : 0.36) * dimMult;
    if (baseLineAlpha <= 0.02) continue;

    ctx.strokeStyle = `rgba(${rgb}, ${(baseLineAlpha * 0.35).toFixed(3)})`;
    ctx.lineWidth = hot ? 2.1 : 1.7;
    ctx.beginPath();
    ctx.moveTo(sp.x1, sp.y1);
    ctx.quadraticCurveTo(sp.cx, sp.cy, sp.x2, sp.y2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(${rgb}, ${baseLineAlpha.toFixed(3)})`;
    ctx.lineWidth = hot ? 0.96 : 0.78;
    ctx.beginPath();
    ctx.moveTo(sp.x1, sp.y1);
    ctx.quadraticCurveTo(sp.cx, sp.cy, sp.x2, sp.y2);
    ctx.stroke();

    const pulseAlpha = Math.min(1, (hot ? 0.90 : 0.74) * dimMult);
    ctx.fillStyle = `rgba(${rgb}, ${(pulseAlpha * 0.30).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(sp.pulseX, sp.pulseY, hot ? 2.8 : 2.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle =
      sp.kind === 'delivery'
        ? `rgba(254, 243, 199, ${pulseAlpha.toFixed(3)})`
        : `rgba(224, 242, 254, ${pulseAlpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(sp.pulseX, sp.pulseY, hot ? 1.25 : 1.05, 0, Math.PI * 2);
    ctx.fill();
  }

  // 5. Cross-department real collaboration light-arcs (never cross-highlighted on hover!)
  for (const arc of frame.arcs) {
    const involvesFocus =
      frame.focusedSubtreeTeamIds.size > 0
      && (frame.focusedSubtreeTeamIds.has(arc.fromTeamId) || frame.focusedSubtreeTeamIds.has(arc.toTeamId));
    const involvesSel =
      selActive && (selRelatedNodeIds.has(arc.fromNodeId) || selRelatedNodeIds.has(arc.toNodeId));

    let mult = 1.0;
    if (selActive && !involvesSel) mult = 0.15;
    else if (
      isFilterHighlight
      && !baseFocus.highlightedNodeIds.has(arc.fromNodeId)
      && !baseFocus.highlightedNodeIds.has(arc.toNodeId)
    ) {
      mult = 0.22;
    } else if (frame.focusedSubtreeTeamIds.size > 0 && !involvesFocus) {
      mult = 1 - 0.65 * frame.lodT;
    }
    if (mult <= 0.04 || arc.points.length < 2) continue;

    const hot = involvesFocus || involvesSel;
    const rgb = arc.kind === 'delivery' ? '251, 191, 36' : '56, 189, 248';

    ctx.strokeStyle = `rgba(${rgb}, ${((hot ? 0.30 : 0.19) * mult).toFixed(3)})`;
    ctx.lineWidth = hot ? 1.15 : 0.85;
    ctx.beginPath();
    ctx.moveTo(arc.points[0].x, arc.points[0].y);
    for (let i = 1; i < arc.points.length; i++) {
      ctx.lineTo(arc.points[i].x, arc.points[i].y);
    }
    ctx.stroke();

    const tp = arc.tailPoints;
    for (let i = 1; i < tp.length; i++) {
      const frac = i / (tp.length - 1);
      ctx.strokeStyle = `rgba(${rgb}, ${(frac * frac * (hot ? 0.94 : 0.78) * mult).toFixed(3)})`;
      ctx.lineWidth = 0.65 + frac * (hot ? 1.75 : 1.35);
      ctx.beginPath();
      ctx.moveTo(tp[i - 1].x, tp[i - 1].y);
      ctx.lineTo(tp[i].x, tp[i].y);
      ctx.stroke();
    }

    ctx.fillStyle = `rgba(${rgb}, ${(0.32 * mult).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(arc.headX, arc.headY, hot ? 5.2 : 4.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle =
      arc.kind === 'delivery'
        ? `rgba(255, 248, 220, ${(0.96 * mult).toFixed(3)})`
        : `rgba(232, 248, 255, ${(0.96 * mult).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(arc.headX, arc.headY, hot ? 1.9 : 1.55, 0, Math.PI * 2);
    ctx.fill();
  }

  // 6. All Stars — STRICT FIXED GRADE RADIUS (D4 > D3 > D2 > D1; every D1 100% uniform!)
  const sprites = getGlowSprites();
  for (const ps of frame.stars) {
    const st = ps.star;
    const isSelA = selA === st.nodeId;
    const isSelB = selB === st.nodeId;
    const isFocusedMember = focusedMemberId === st.nodeId;
    const isHoveredClusterStar = isHoverHighlight && baseFocus.highlightedNodeIds.has(st.nodeId);
    const isHot =
      isSelA
      || isSelB
      || isFocusedMember
      || (selActive && selRelatedNodeIds.has(st.nodeId))
      || (isFilterHighlight && baseFocus.highlightedNodeIds.has(st.nodeId))
      || isHoveredClusterStar;

    const effAlpha = Math.max(
      0.05,
      Math.min(1, ps.alpha * (isHoveredClusterStar ? 1.10 : isHot ? 1.16 : nonMatchDim)),
    );
    const drawR = ps.r;

    if (sprites && st.visualStatus !== 'offline') {
      const spriteKey: GlowSpriteKind =
        st.visualStatus === 'working'
          ? 'working'
          : st.visualStatus === 'idle'
            ? 'idle'
            : st.visualStatus === 'fault'
              ? 'fault'
              : st.domainTint;
      const glowMult =
        st.gradeRank >= 4
          ? 4.7
          : st.gradeRank === 3
            ? 4.1
            : st.visualStatus === 'working' || st.visualStatus === 'fault'
              ? 3.7
              : isHoveredClusterStar
                ? 3.05
                : isHot
                  ? 3.4
                  : 2.7;
      const gr = drawR * glowMult;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = effAlpha * (isHoveredClusterStar ? 0.86 : isHot ? 0.94 : st.isUngrouped ? 0.56 : 0.76);
      ctx.drawImage(sprites[spriteKey], ps.x - gr, ps.y - gr, gr * 2, gr * 2);
      ctx.restore();
    }

    // Subtle astronomical 4-point cross-glint on D4 / D3 Commander Suns
    if (st.gradeRank >= 3 && effAlpha > 0.32) {
      const flare = drawR * (st.gradeRank === 4 ? 2.35 : 1.95);
      ctx.strokeStyle = `rgba(232, 242, 255, ${(effAlpha * (isHot ? 0.44 : 0.30)).toFixed(3)})`;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(ps.x - flare, ps.y);
      ctx.lineTo(ps.x + flare, ps.y);
      ctx.moveTo(ps.x, ps.y - flare);
      ctx.lineTo(ps.x, ps.y + flare);
      ctx.stroke();
    }

    ctx.save();
    ctx.globalAlpha = effAlpha;
    ctx.fillStyle = starCoreColor(st.visualStatus, st.domainTint);
    ctx.beginPath();
    ctx.arc(ps.x, ps.y, drawR, 0, Math.PI * 2);
    ctx.fill();
    if (st.visualStatus === 'offline') {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.58)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }
    ctx.restore();

    if (isSelA || isSelB || isFocusedMember) {
      ctx.strokeStyle = isSelB ? '#FBBF24' : '#7DD3FC';
      ctx.lineWidth = 1.45;
      ctx.beginPath();
      ctx.arc(ps.x, ps.y, drawR + 3.4, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // 7. Frameless Zero-Overlap Typography: L1 Domain Headers, L2/L3 Department Titles, Ungrouped Caption
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(3, 6, 15, 0.94)';
  ctx.shadowBlur = 6;

  for (const d of frame.domains) {
    const domHot =
      (isHoverHighlight && (hoveredTeamId === d.domain.coreTeamId || hoveredTeamId === d.domain.id))
      || (frame.focusedSubtreeTeamIds.size > 0 && d.domain.teamIds.some(tid => frame.focusedSubtreeTeamIds.has(tid)));
    let alpha = 0.94;
    if ((selActive || isFilterHighlight) && !domHot) alpha = 0.34;
    else if (frame.focusedSubtreeTeamIds.size > 0 && !domHot) alpha = 1 - 0.66 * frame.lodT;

    const nameStr = d.domain.name;
    const countStr = ` ${d.domain.count}`;
    ctx.font = '600 14.5px "PingFang SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const wName = ctx.measureText(nameStr).width;
    ctx.font = '500 12.5px "PingFang SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const wCount = ctx.measureText(countStr).width;
    const startX = d.labelX - (wName + wCount) * 0.5;

    ctx.globalAlpha = Math.max(0.08, alpha);
    ctx.font = '600 14.5px "PingFang SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = domHot ? '#FFFFFF' : '#EBF2FC';
    ctx.textAlign = 'left';
    ctx.fillText(nameStr, startX, d.labelY);

    ctx.font = '500 12.5px "PingFang SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = domHot ? '#BAE6FD' : '#96AECB';
    ctx.fillText(countStr, startX + wName, d.labelY + 0.5);
  }

  for (const td of frame.teams) {
    if (!td.showLabel) continue;
    const tm = td.team;
    // Restrained hover: ONLY the single hovered star-system lights up its title!
    const hot =
      hoveredTeamId === tm.id
      || activeDrawerTeamId === tm.id
      || frame.focusedSubtreeTeamIds.has(tm.id);
    let alpha = tm.orgLevel === 3 ? 0.84 : 0.90;
    if (hot) alpha = 1.0;
    else if (selActive || isFilterHighlight) alpha *= 0.28;
    else if (frame.focusedSubtreeTeamIds.size > 0) alpha *= 1 - 0.72 * frame.lodT;
    if (alpha <= 0.08) continue;

    const fs = tm.orgLevel === 3 ? 10.2 : 11.4;
    const weight = hot ? '600' : '500';
    const namePart = tm.cleanName;
    const countPart = ` ${tm.displayCount}`;

    ctx.globalAlpha = alpha;
    ctx.font = `${weight} ${fs}px "PingFang SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    const wN = ctx.measureText(namePart).width;
    const wC = ctx.measureText(countPart).width;
    const sx = td.labelX - (wN + wC) * 0.5;

    ctx.textAlign = 'left';
    ctx.fillStyle = hot ? '#FFFFFF' : tm.orgLevel === 3 ? '#AFC2DC' : '#CEDBF0';
    ctx.fillText(namePart, sx, td.labelY);
    ctx.fillStyle = hot ? '#7DD3FC' : '#7D95B6';
    ctx.fillText(countPart, sx + wN, td.labelY);
  }

  if (frame.ungroupedCaption) {
    const uc = frame.ungroupedCaption;
    const ucAlpha = (selActive || isFilterHighlight ? 0.22 : 0.66) * (1 - frame.lodT);
    if (ucAlpha > 0.06) {
      ctx.globalAlpha = ucAlpha;
      ctx.font = '500 10.8px "PingFang SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#7E95B8';
      ctx.fillText(`${uc.nameText} ${uc.countText}`, uc.x, uc.y);
    }
  }

  // 8. Semantic Zoom Stage 'mid' & 'in': Collision-Free Member Names + Grade Badges + Active Task Chips
  for (const ml of frame.memberLabels) {
    if (ml.alpha <= 0.04) continue;
    const rowY = ml.taskChip ? ml.y - 5.5 : ml.y;
    ctx.globalAlpha = ml.alpha;
    ctx.font = '600 10.4px "PingFang SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const nameW = ctx.measureText(ml.nameText).width;
    ctx.font = '600 8.8px "PingFang SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const badgeW = ctx.measureText(ml.badgeText).width + 8;
    const totalW = nameW + 4 + badgeW;
    const leftX = ml.x - totalW * 0.5;

    ctx.textAlign = 'left';
    ctx.font = '600 10.4px "PingFang SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = '#F1F6FF';
    ctx.fillText(ml.nameText, leftX, rowY);

    const gp = gradePillPalette(ml.gradeRank);
    ctx.save();
    ctx.shadowBlur = 0;
    drawRoundedRect(ctx, leftX + nameW + 4, rowY - 6, badgeW, 12, 4);
    ctx.fillStyle = gp.bg;
    ctx.fill();
    ctx.strokeStyle = gp.border;
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.font = '600 8.6px "PingFang SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = gp.text;
    ctx.textAlign = 'center';
    ctx.fillText(ml.badgeText, leftX + nameW + 4 + badgeW * 0.5, rowY + 0.3);
    ctx.restore();

    if (ml.taskChip) {
      ctx.save();
      ctx.shadowBlur = 0;
      ctx.font = '500 9.0px "PingFang SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const cw = ctx.measureText(ml.taskChip).width + 10;
      const cy = ml.y + 6.5;
      drawRoundedRect(ctx, ml.x - cw * 0.5, cy - 5.8, cw, 11.6, 5.5);
      ctx.fillStyle = 'rgba(10, 22, 44, 0.86)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.34)';
      ctx.lineWidth = 0.75;
      ctx.stroke();
      ctx.fillStyle = '#BAE6FD';
      ctx.textAlign = 'center';
      ctx.fillText(ml.taskChip, ml.x, cy + 0.2);
      ctx.restore();
    }
  }

  ctx.restore();
  ctx.restore();
}

const FILTER_OPTIONS: ReadonlyArray<{ id: StarFilter; label: string; dot?: string }> = [
  { id: 'all', label: '全部' },
  { id: 'working', label: '工作中', dot: '#34D399' },
  { id: 'error', label: '异常', dot: '#F87171' },
];

export function StarCanvas({
  networkId,
  nodes,
  departments,
  cards = [],
  live,
  initial,
  onTeam,
  records,
  rawTasks = [],
  warning,
}: Overview & { records: Exchange[]; rawTasks?: readonly Task[]; warning: string }) {
  const [query, setQuery] = useState(initial?.query ?? '');
  const [filter, setFilter] = useState<StarFilter>(initial?.filter ?? 'all');
  const [pair, setPair] = useState({ a: initial?.a || '', b: initial?.b || '', reverse: initial?.reverse || false });
  const [hoveredTeamId, setHoveredTeamId] = useState<string | null>(null);
  const [activeDrawerTeamId, setActiveDrawerTeamId] = useState<string | null>(initial?.drawerTeamId ?? null);
  const [focusedMemberId, setFocusedMemberId] = useState<string | null>(null);
  const [camera, setCamera] = useState<Panorama3DCamera>(initial?.camera ?? PANORAMA_3D_HOME_CAMERA);
  const [pulsePhase, setPulsePhase] = useState(0.58);
  const [size, setSize] = useState({ width: 1200, height: 680 });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const width = Math.max(320, Math.round(size.width));
  const height = Math.max(260, Math.round(size.height));
  const wideDrawer = width >= 680;

  const nodeIds = useMemo(() => new Set(nodes.filter(n => n.networkId === networkId && n.id).map(n => n.id)), [nodes, networkId]);
  const activeLiveFlows = useMemo(
    () => (live ? visibleFlows(networkId, nodeIds, live.events, live.now) : []),
    [live, networkId, nodeIds],
  );

  const scene = useMemo(
    () =>
      buildPanorama3DScene({
        networkId,
        nodes,
        departments,
        records,
        liveFlows: activeLiveFlows,
      }),
    [networkId, nodes, departments, records, activeLiveFlows],
  );

  const starById = useMemo(() => new Map(scene.stars.map(st => [st.nodeId, st])), [scene.stars]);
  const selA = starById.has(pair.a) ? pair.a : '';
  const selB = selA && starById.has(pair.b) ? pair.b : '';
  const clearPair = useCallback(() => setPair({ a: '', b: '', reverse: false }), []);

  const { edges: pairEdges, records: pairHistory } = useMemo(
    () => relations(records, selA, selB),
    [records, selA, selB],
  );
  const selRelatedNodeIds = useMemo(() => {
    if (!selA) return new Set<string>();
    return new Set<string>([selA, ...(selB ? [selB] : []), ...pairEdges.flatMap(e => [e.from, e.to])]);
  }, [selA, selB, pairEdges]);
  const selActive = Boolean(selA);

  const frame = useMemo(
    () =>
      projectPanorama3DFrame({
        scene,
        camera,
        width,
        height,
        pulsePhase,
        cards,
      }),
    [scene, camera, width, height, pulsePhase, cards],
  );

  const baseFocus = useMemo(
    () => computePanorama3DFocus(scene, { hoveredTeamId, statusFilter: filter, searchQuery: query }),
    [scene, hoveredTeamId, filter, query],
  );

  const hoverSummary: PanoramaClusterSummary | null = useMemo(() => {
    if (!hoveredTeamId || hoveredTeamId === activeDrawerTeamId) return null;
    return buildPanoramaClusterSummary({
      scene,
      frame,
      teamId: hoveredTeamId,
      cards,
      records,
      rawTasks,
    });
  }, [hoveredTeamId, activeDrawerTeamId, scene, frame, cards, records, rawTasks]);

  const drawerSummary: PanoramaClusterSummary | null = useMemo(() => {
    if (!activeDrawerTeamId) return null;
    return buildPanoramaClusterSummary({
      scene,
      frame,
      teamId: activeDrawerTeamId,
      cards,
      records,
      rawTasks,
    });
  }, [activeDrawerTeamId, scene, frame, cards, records, rawTasks]);

  // Measure stage dimensions reliably on mount and resize
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const updateSize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setSize(prev => (Math.abs(prev.width - w) > 1 || Math.abs(prev.height - h) > 1 ? { width: w, height: h } : prev));
      }
    };
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    const raf = requestAnimationFrame(updateSize);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  // Sync latest state to refs inside effects (React 19 strict-mode safe)
  const cameraRef = useRef(camera);
  const frameRef = useRef(frame);
  const sceneRef = useRef(scene);
  const drawerActiveRef = useRef(activeDrawerTeamId);
  useEffect(() => {
    cameraRef.current = camera;
    frameRef.current = frame;
    sceneRef.current = scene;
    drawerActiveRef.current = activeDrawerTeamId;
  }, [camera, frame, scene, activeDrawerTeamId]);

  const animRef = useRef<{
    from: Panorama3DCamera;
    to: Panorama3DCamera;
    startMs: number;
    durationMs: number;
    rafId: number | null;
  }>({
    from: PANORAMA_3D_HOME_CAMERA,
    to: PANORAMA_3D_HOME_CAMERA,
    startMs: 0,
    durationMs: FLY_IN_DURATION_MS,
    rafId: null,
  });

  const stopCameraAnim = useCallback(() => {
    if (animRef.current.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(animRef.current.rafId);
      animRef.current.rafId = null;
    }
  }, []);

  useEffect(() => stopCameraAnim, [stopCameraAnim]);

  // Low-overhead ~24fps live photon flow pulse when active links/arcs exist
  const hasLivePulses = scene.sunPlanetLinks.length > 0 || scene.flows.length > 0;
  useEffect(() => {
    if (!hasLivePulses || typeof window === 'undefined') return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (reduce?.matches) return;
    const timer = window.setInterval(() => {
      if (!document.hidden && animRef.current.rafId === null) {
        setPulsePhase(p => (p + 0.016) % 1);
      }
    }, 45);
    return () => window.clearInterval(timer);
  }, [hasLivePulses]);

  const flyToCamera = useCallback(
    (target: Panorama3DCamera, durationMs = FLY_IN_DURATION_MS) => {
      stopCameraAnim();
      const clampedTo = clampPanorama3DCamera(target);
      const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (reduce || durationMs <= 0 || typeof requestAnimationFrame !== 'function') {
        cameraRef.current = clampedTo;
        setCamera(clampedTo);
        return;
      }
      const startCam = cameraRef.current;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      animRef.current = {
        from: startCam,
        to: clampedTo,
        startMs: now,
        durationMs,
        rafId: null,
      };

      const step = (ts: number) => {
        const cur = animRef.current;
        const elapsed = Math.max(0, ts - cur.startMs);
        const rawT = Math.min(1, elapsed / Math.max(1, cur.durationMs));
        const k = easeOutCubic(rawT);
        const nextCam = clampPanorama3DCamera({
          yaw: cur.from.yaw + (cur.to.yaw - cur.from.yaw) * k,
          pitch: cur.from.pitch + (cur.to.pitch - cur.from.pitch) * k,
          zoom: cur.from.zoom + (cur.to.zoom - cur.from.zoom) * k,
          panX: cur.from.panX + (cur.to.panX - cur.from.panX) * k,
          panY: cur.from.panY + (cur.to.panY - cur.from.panY) * k,
          focusTeamId: cur.to.focusTeamId ?? (rawT < 0.85 ? cur.from.focusTeamId : null),
        });
        cameraRef.current = nextCam;
        setCamera(nextCam);
        setPulsePhase(p => (p + 0.014) % 1);
        if (rawT < 1) {
          cur.rafId = requestAnimationFrame(step);
        } else {
          cur.rafId = null;
        }
      };
      animRef.current.rafId = requestAnimationFrame(step);
    },
    [stopCameraAnim],
  );

  const pickNode = useCallback(
    (id: string) => {
      setFocusedMemberId(id);
      setPair(prev => {
        const curA = starById.has(prev.a) ? prev.a : '';
        const curB = curA && starById.has(prev.b) ? prev.b : '';
        if (id === curA) return { a: '', b: '', reverse: false };
        if (!curA) return { a: id, b: '', reverse: false };
        return { a: curA, b: id === curB ? '' : id, reverse: false };
      });
    },
    [starById],
  );

  const flyIntoDepartment = useCallback(
    (teamId: string) => {
      setActiveDrawerTeamId(teamId);
      setHoveredTeamId(null);
      setFocusedMemberId(null);
      clearPair();
      const targetCam = computeFlyInCameraForCluster(sceneRef.current, teamId, width, height, {
        drawerRightPx: wideDrawer ? 314 : 0,
        drawerBottomPx: wideDrawer ? 0 : Math.round(height * 0.46),
        currentYaw: cameraRef.current.yaw,
        currentPitch: cameraRef.current.pitch,
      });
      flyToCamera(targetCam, FLY_IN_DURATION_MS);
    },
    [width, height, wideDrawer, clearPair, flyToCamera],
  );

  const resetToFullPanorama = useCallback(() => {
    setActiveDrawerTeamId(null);
    setFocusedMemberId(null);
    setHoveredTeamId(null);
    clearPair();
    flyToCamera(PANORAMA_3D_HOME_CAMERA, FLY_IN_DURATION_MS);
  }, [clearPair, flyToCamera]);

  const handleStageTapAt = useCallback(
    (x: number, y: number) => {
      const hit = hitTestPanorama3D(frameRef.current, x, y);
      if (hit?.kind === 'team') {
        flyIntoDepartment(hit.team.team.id);
        return;
      }
      if (hit?.kind === 'star') {
        const star = hit.star.star;
        if (!star.isUngrouped && frameRef.current.zoomStage === 'out') {
          flyIntoDepartment(star.teamId);
          return;
        }
        pickNode(star.nodeId);
        return;
      }
      if (
        drawerActiveRef.current
        || cameraRef.current.zoom > 1.06
        || Math.hypot(cameraRef.current.panX, cameraRef.current.panY) > 12
      ) {
        resetToFullPanorama();
      } else if (selA) {
        clearPair();
      }
    },
    [flyIntoDepartment, pickNode, resetToFullPanorama, selA, clearPair],
  );

  const updateHoverAt = useCallback((x: number, y: number) => {
    const hit = hitTestPanorama3D(frameRef.current, x, y);
    if (hit?.kind === 'team') {
      setHoveredTeamId(prev => (prev === hit.team.team.id ? prev : hit.team.team.id));
    } else if (hit?.kind === 'star' && !hit.star.star.isUngrouped) {
      setHoveredTeamId(prev => (prev === hit.star.star.teamId ? prev : hit.star.star.teamId));
    } else {
      setHoveredTeamId(prev => (prev === null ? prev : null));
    }
  }, []);

  const handleStageTapRef = useRef(handleStageTapAt);
  const updateHoverRef = useRef(updateHoverAt);
  const resetViewRef = useRef(resetToFullPanorama);
  useEffect(() => {
    handleStageTapRef.current = handleStageTapAt;
    updateHoverRef.current = updateHoverAt;
    resetViewRef.current = resetToFullPanorama;
  }, [handleStageTapAt, updateHoverAt, resetToFullPanorama]);

  // 2x Retina Canvas2D Render Effect
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const dpr = Math.min(2.5, Math.max(1, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1));
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (cv.width !== targetW || cv.height !== targetH) {
      cv.width = targetW;
      cv.height = targetH;
    }
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    renderObservatoryCanvas2D(ctx, frame, {
      dpr,
      hoveredTeamId,
      activeDrawerTeamId,
      focusedMemberId,
      baseFocus,
      selA,
      selB,
      selRelatedNodeIds,
      selActive,
    });
  }, [frame, width, height, hoveredTeamId, activeDrawerTeamId, focusedMemberId, baseFocus, selA, selB, selRelatedNodeIds, selActive]);

  // Pointer, Touch-Glide, Pinch, Wheel Semantic Zoom, and Escape Key Listeners
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;

    const pointers = new Map<number, { x: number; y: number; startX: number; startY: number; pointerType: string }>();
    let dragged = false;
    let pinchStartDist = 0;
    let pinchStartZoom = 1;

    const getLocalPos = (ev: PointerEvent | WheelEvent) => {
      const rect = cv.getBoundingClientRect();
      return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
    };

    const onPointerDown = (ev: PointerEvent) => {
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      const pt = getLocalPos(ev);
      pointers.set(ev.pointerId, { x: pt.x, y: pt.y, startX: pt.x, startY: pt.y, pointerType: ev.pointerType });
      if (pointers.size === 1) {
        dragged = false;
        if (ev.pointerType === 'touch') {
          updateHoverRef.current(pt.x, pt.y);
        }
      } else if (pointers.size === 2) {
        const pts = [...pointers.values()];
        pinchStartDist = Math.max(20, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        pinchStartZoom = cameraRef.current.zoom;
        dragged = true;
      }
      try {
        cv.setPointerCapture(ev.pointerId);
      } catch {
        // Synthetic events may omit active pointer capture
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      const pt = getLocalPos(ev);
      const tracked = pointers.get(ev.pointerId);
      if (!tracked) {
        updateHoverRef.current(pt.x, pt.y);
        return;
      }

      const dx = pt.x - tracked.x;
      const dy = pt.y - tracked.y;
      tracked.x = pt.x;
      tracked.y = pt.y;

      if (pointers.size >= 2) {
        stopCameraAnim();
        const pts = [...pointers.values()];
        const dist = Math.max(20, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const ratio = dist / Math.max(20, pinchStartDist);
        setCamera(prev => {
          const next = clampPanorama3DCamera({
            ...prev,
            zoom: pinchStartZoom * ratio,
            panX: prev.panX + dx * 0.5,
            panY: prev.panY + dy * 0.5,
          });
          cameraRef.current = next;
          return next;
        });
        return;
      }

      const travel = Math.hypot(pt.x - tracked.startX, pt.y - tracked.startY);
      if (tracked.pointerType === 'touch' && cameraRef.current.zoom < 1.32) {
        if (travel > 8) dragged = true;
        updateHoverRef.current(pt.x, pt.y);
        return;
      }

      if (travel > 6) {
        dragged = true;
        stopCameraAnim();
        setHoveredTeamId(null);
        setCamera(prev => {
          const next = ev.shiftKey
            ? clampPanorama3DCamera({
                ...prev,
                yaw: prev.yaw + dx * 0.0045,
                pitch: prev.pitch + dy * 0.0038,
              })
            : clampPanorama3DCamera({
                ...prev,
                panX: prev.panX + dx,
                panY: prev.panY + dy,
              });
          cameraRef.current = next;
          return next;
        });
      }
    };

    const onPointerUp = (ev: PointerEvent) => {
      const tracked = pointers.get(ev.pointerId);
      const pt = getLocalPos(ev);
      pointers.delete(ev.pointerId);
      try {
        if (cv.hasPointerCapture(ev.pointerId)) cv.releasePointerCapture(ev.pointerId);
      } catch {
        // Ignore synthetic capture release errors
      }
      if (tracked && !dragged && pointers.size === 0) {
        handleStageTapRef.current(pt.x, pt.y);
      }
    };

    const onPointerLeave = () => {
      if (pointers.size === 0) {
        setHoveredTeamId(null);
      }
    };

    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      stopCameraAnim();
      const pt = getLocalPos(ev);
      const factor = Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.008 : ev.deltaMode ? 0.016 : 0.0014));
      setPulsePhase(p => (p + 0.02) % 1);
      setCamera(prev => {
        const nextZoom = Math.max(0.72, Math.min(3.2, prev.zoom * factor));
        const scaleRatio = nextZoom / Math.max(0.2, prev.zoom);
        const cx = width * 0.5 + prev.panX;
        const cy = height * 0.505 + prev.panY;
        const nextCx = pt.x - (pt.x - cx) * scaleRatio;
        const nextCy = pt.y - (pt.y - cy) * scaleRatio;
        const nextCam = clampPanorama3DCamera({
          ...prev,
          zoom: nextZoom,
          panX: nextCx - width * 0.5,
          panY: nextCy - height * 0.505,
          focusTeamId: nextZoom <= 1.16 ? null : prev.focusTeamId,
        });
        cameraRef.current = nextCam;
        if (nextCam.zoom <= 1.16 && drawerActiveRef.current) {
          setActiveDrawerTeamId(null);
        }
        return nextCam;
      });
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        const cam = cameraRef.current;
        if (drawerActiveRef.current || cam.zoom > 1.06 || Math.hypot(cam.panX, cam.panY) > 10) {
          resetViewRef.current();
        }
      }
    };

    cv.addEventListener('pointerdown', onPointerDown);
    cv.addEventListener('pointermove', onPointerMove);
    cv.addEventListener('pointerup', onPointerUp);
    cv.addEventListener('pointercancel', onPointerUp);
    cv.addEventListener('pointerleave', onPointerLeave);
    cv.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);

    return () => {
      cv.removeEventListener('pointerdown', onPointerDown);
      cv.removeEventListener('pointermove', onPointerMove);
      cv.removeEventListener('pointerup', onPointerUp);
      cv.removeEventListener('pointercancel', onPointerUp);
      cv.removeEventListener('pointerleave', onPointerLeave);
      cv.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [width, height, stopCameraAnim]);

  const stepZoom = useCallback(
    (factor: number) => {
      const cur = cameraRef.current;
      const nextZoom = Math.max(0.72, Math.min(3.2, cur.zoom * factor));
      if (nextZoom <= 1.14 && activeDrawerTeamId) setActiveDrawerTeamId(null);
      flyToCamera(
        clampPanorama3DCamera({
          ...cur,
          zoom: nextZoom,
          focusTeamId: nextZoom <= 1.14 ? null : cur.focusTeamId,
        }),
        240,
      );
    },
    [activeDrawerTeamId, flyToCamera],
  );

  const openDepartmentTopology = useCallback(
    (teamId: string) => {
      const tm = scene.teams.find(t => t.id === teamId);
      const drillKey = tm?.drillDeptId ? `team:${tm.drillDeptId}` : `team:${teamId}`;
      onTeam(drillKey, {
        query,
        filter,
        a: selA,
        b: selB,
        reverse: pair.reverse,
        camera,
        drawerTeamId: activeDrawerTeamId,
      });
    },
    [scene.teams, onTeam, query, filter, selA, selB, pair.reverse, camera, activeDrawerTeamId],
  );

  const hasSearchOrFilter = query.trim().length > 0 || filter !== 'all';
  const isModifiedView =
    Boolean(activeDrawerTeamId)
    || Math.abs(camera.zoom - PANORAMA_3D_HOME_CAMERA.zoom) > 0.06
    || Math.hypot(camera.panX, camera.panY) > 12;

  const zoomText = camera.zoom.toFixed(1);
  const zoomStageLabel =
    frame.zoomStage === 'out'
      ? `全景星海 · ${zoomText}×`
      : frame.zoomStage === 'mid'
        ? `星系聚焦 · ${zoomText}×`
        : `成员特写 · ${zoomText}×`;

  const tierLabelOf = (lvl: 1 | 2 | 3) =>
    lvl === 1 ? '一级星系' : lvl === 2 ? '二级星系' : '三级小组';

  const memberStatusLabel = (st: PanoramaStarStatus) =>
    st === 'working'
      ? '工作中'
      : st === 'idle'
        ? '等待中'
        : st === 'fault'
          ? '异常'
          : st === 'offline'
            ? '离线'
            : '在线';

  const hoverCardPos = useMemo(() => {
    if (!hoverSummary) return null;
    const cardW = 252;
    const cardH = 156;
    const rightLimit = width - (activeDrawerTeamId && wideDrawer ? 320 : 16);
    const offset = Math.min(56, Math.max(22, hoverSummary.clusterR * 0.86)) + 14;
    let left = hoverSummary.anchorX + offset;
    if (left + cardW > rightLimit) {
      left = hoverSummary.anchorX - offset - cardW;
    }
    left = Math.max(14, Math.min(rightLimit - cardW, left));
    const top = Math.max(54, Math.min(height - cardH - 48, hoverSummary.anchorY - cardH * 0.48));
    return { left, top, width: cardW };
  }, [hoverSummary, width, height, activeDrawerTeamId, wideDrawer]);

  const selectedStarA = selA ? starById.get(selA) ?? null : null;

  return (
    <div className={s.overview} data-picked={Boolean(selA && !activeDrawerTeamId)}>
      <div className={s.map} role="region" aria-label="全网星图" data-testid="studio-panorama-canvas">
        <div ref={stageRef} className={s.stage} data-testid="panorama-stage-hit">
          <canvas
            ref={canvasRef}
            aria-label={`全网 ${scene.stars.length} 个节点`}
            style={{ cursor: hoveredTeamId ? 'pointer' : frame.zoomStage !== 'out' ? 'grab' : 'default' }}
          />
        </div>

        {/* Non-interactive zero-footprint team coordinate anchors for E2E & accessibility probing */}
        <div className={s.anchors} aria-hidden="true">
          {frame.teams.map(td => (
            <span
              key={td.team.id}
              data-testid={`panorama-team-anchor-${td.team.id}`}
              className={s.anchorPoint}
              style={{ left: td.x - 2, top: td.y - 2 }}
            />
          ))}
        </div>

        {/* Minimalist Floating Top Observatory Bar */}
        <div className={s.topBar} data-testid="panorama-topbar">
          <div className={s.searchBox} data-active={Boolean(query.trim())}>
            <span className={s.searchIcon} aria-hidden="true">⌕</span>
            <input
              type="search"
              className={s.searchInput}
              data-testid="panorama-search-input"
              aria-label="搜索节点"
              placeholder="搜索节点名 / 星系…"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation();
                  setQuery('');
                }
              }}
            />
            {query.length > 0 && (
              <button
                type="button"
                className={s.searchClear}
                data-testid="panorama-search-clear"
                aria-label="清空搜索"
                onClick={() => setQuery('')}
              >
                ×
              </button>
            )}
          </div>

          <div className={s.filterGroup} role="group" aria-label="节点状态" data-testid="panorama-status-filters">
            {FILTER_OPTIONS.map(f => {
              const active = filter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  className={s.filterBtn}
                  data-testid={`panorama-filter-${f.id}`}
                  aria-pressed={active}
                  onClick={() => setFilter(f.id)}
                >
                  {f.dot && <span className={s.dot} style={{ backgroundColor: f.dot }} />}
                  <span>{f.label}</span>
                </button>
              );
            })}
          </div>

          <div className={s.scopePill} data-testid="panorama-scope-pill">
            <span className={s.dot} style={{ backgroundColor: '#7DD3FC' }} />
            <span className={s.scopeTitle}>全网总览</span>
            <span className={s.scopeDivider}>|</span>
            <span>近 15 分钟 · {scene.stars.length} 节点</span>
            {warning && (
              <>
                <span className={s.scopeDivider}>·</span>
                <span className={s.scopeWarning}>{warning}</span>
              </>
            )}
          </div>
        </div>

        {/* Restrained Single-Galaxy Hover Summary Float-Card */}
        {hoverSummary && hoverCardPos && (
          <div
            className={s.hoverCard}
            data-testid="panorama-hover-card"
            style={{ left: hoverCardPos.left, top: hoverCardPos.top, width: hoverCardPos.width }}
          >
            <div className={s.cardTopRow}>
              <div className={s.tierRow}>
                <span className={s.tierBadge}>{tierLabelOf(hoverSummary.orgLevel)}</span>
                {hoverSummary.parentDisplayName && (
                  <span className={s.parentSub}>隶属 {hoverSummary.parentDisplayName}</span>
                )}
              </div>
              <span className={s.totalBadge}>{hoverSummary.totalCount}</span>
            </div>

            <div className={s.hoverTitle}>{hoverSummary.displayName}</div>

            <div className={s.commanderRow}>
              <span className={s.mutedLabel}>负责人</span>
              <span className={s.commanderName}>{hoverSummary.commanderName}</span>
              {(() => {
                const gp = gradePillPalette(parseStudioGradeRank(hoverSummary.commanderGrade));
                return (
                  <span
                    className={s.gradeBadge}
                    style={{ backgroundColor: gp.bg, borderColor: gp.border, color: gp.text }}
                  >
                    {hoverSummary.commanderGrade}
                  </span>
                );
              })()}
            </div>

            <div className={s.telemetryStack}>
              <div className={s.telemetryRow}>
                <span className={s.dot} style={{ backgroundColor: '#34D399' }} />
                <span>{hoverSummary.onlineCount} 在线 · {hoverSummary.workingCount} 忙碌</span>
                {hoverSummary.subTeams.length > 0 && (
                  <>
                    <span className={s.scopeDivider}>·</span>
                    <span className={s.subCountText}>
                      {hoverSummary.orgLevel === 2
                        ? `${hoverSummary.l3SubGroupCount} 个三级小组`
                        : `${hoverSummary.subTeams.length} 个下辖星系`}
                    </span>
                  </>
                )}
              </div>
              <div className={s.telemetryRow}>
                <span className={s.dot} style={{ backgroundColor: '#38BDF8' }} />
                <span>{hoverSummary.activeTasks.length} 项在办 · {hoverSummary.liveFlows.length} 条交互</span>
              </div>
            </div>

            <div className={s.hoverHint}>点击飞入查看部门详情 ›</div>
          </div>
        )}

        {/* Click 450ms Smooth Fly-In Department Detail Drawer */}
        {drawerSummary && (
          <div
            className={s.drawer}
            data-mobile={!wideDrawer}
            data-testid="panorama-dept-drawer"
            role="dialog"
            aria-label={`${drawerSummary.displayName} 部门详情`}
          >
            <div className={s.drawerHeader}>
              <div className={s.cardTopRow}>
                <div className={s.tierRow}>
                  <span className={s.tierBadge}>{tierLabelOf(drawerSummary.orgLevel)}</span>
                  {drawerSummary.parentDisplayName && (
                    <span className={s.parentSub}>隶属 {drawerSummary.parentDisplayName}</span>
                  )}
                </div>
                <button
                  type="button"
                  className={s.drawerClose}
                  data-testid="panorama-drawer-close"
                  aria-label="关闭详情"
                  onClick={resetToFullPanorama}
                >
                  ×
                </button>
              </div>

              <div className={s.drawerTitleRow}>
                <div className={s.drawerTitle}>{drawerSummary.displayName}</div>
                <div className={s.drawerOnline}>
                  {drawerSummary.onlineCount} 在线 · {drawerSummary.workingCount} 忙碌
                </div>
              </div>

              <button
                type="button"
                className={s.commanderCard}
                data-testid="panorama-drawer-commander"
                onClick={() => {
                  if (drawerSummary.commanderStar) {
                    setFocusedMemberId(drawerSummary.commanderStar.nodeId);
                  }
                }}
              >
                <div className={s.tierRow}>
                  <span
                    className={s.dot}
                    style={{
                      width: 8,
                      height: 8,
                      backgroundColor: drawerSummary.commanderStar
                        ? statusDotColor(drawerSummary.commanderStar.visualStatus)
                        : '#93C5FD',
                    }}
                  />
                  <span className={s.mutedLabel}>负责人</span>
                  <span className={s.commanderName}>{drawerSummary.commanderName}</span>
                </div>
                {(() => {
                  const gp = gradePillPalette(parseStudioGradeRank(drawerSummary.commanderGrade));
                  return (
                    <span
                      className={s.gradeBadge}
                      style={{ backgroundColor: gp.bg, borderColor: gp.border, color: gp.text }}
                    >
                      {drawerSummary.commanderGrade}
                    </span>
                  );
                })()}
              </button>
            </div>

            <div className={s.drawerBody}>
              {drawerSummary.subTeams.length > 0 && (
                <div className={s.drawerSection}>
                  <div className={s.sectionHeading}>下辖星系 / 小组 ({drawerSummary.subTeams.length})</div>
                  <div className={s.subTeamList}>
                    {drawerSummary.subTeams.map(st => (
                      <button
                        key={st.id}
                        type="button"
                        className={s.subTeamPill}
                        data-testid={`panorama-subteam-${st.id}`}
                        onClick={() => flyIntoDepartment(st.id)}
                      >
                        <span
                          className={s.dot}
                          style={{ backgroundColor: st.workingCount > 0 ? '#34D399' : '#93C5FD' }}
                        />
                        <span>{st.cleanName}</span>
                        <span className={s.subTeamCount}>{st.subtreeCount}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className={s.drawerSection}>
                <div className={s.sectionHeading}>当前在办任务 ({drawerSummary.activeTasks.length})</div>
                {drawerSummary.activeTasks.length === 0 ? (
                  <div className={s.emptyHint}>当前暂无在办需求卡</div>
                ) : (
                  drawerSummary.activeTasks.slice(0, 3).map(req => (
                    <div key={req.id} className={s.taskCard}>
                      <div className={s.taskTop}>
                        <span className={s.taskTitle}>{`${req.code} · ${req.title}`}</span>
                        <span className={s.taskPct}>{req.progressPct}%</span>
                      </div>
                      {req.ownerLabel && <div className={s.taskOwner}>{req.ownerLabel}</div>}
                    </div>
                  ))
                )}
              </div>

              <div className={s.drawerSection}>
                <div className={s.sectionHeading}>活跃交互流 ({drawerSummary.liveFlows.length})</div>
                {drawerSummary.liveFlows.length === 0 ? (
                  <div className={s.emptyHint}>当前窗口暂无实时交互流</div>
                ) : (
                  drawerSummary.liveFlows.slice(0, 3).map(ev => (
                    <div key={ev.id} className={s.flowCard} data-delivery={ev.isDelivery}>
                      <div className={s.flowRoute}>
                        <span
                          className={s.dot}
                          style={{ backgroundColor: ev.isDelivery ? '#FBBF24' : '#38BDF8' }}
                        />
                        <span className={s.flowRouteText}>{`${ev.fromName} → ${ev.toName}`}</span>
                      </div>
                      {ev.preview && <span className={s.flowPreview}>{ev.preview}</span>}
                    </div>
                  ))
                )}
              </div>

              <div className={s.drawerSection}>
                <div className={s.sectionHeading}>成员列表 ({drawerSummary.members.length})</div>
                <div className={s.memberList}>
                  {drawerSummary.members.slice(0, 24).map(m => {
                    const gp = gradePillPalette(m.gradeRank);
                    const activeRow = focusedMemberId === m.nodeId;
                    return (
                      <button
                        key={m.nodeId}
                        type="button"
                        className={s.memberRow}
                        data-active={activeRow}
                        data-testid={`panorama-drawer-member-${m.nodeId}`}
                        onClick={() => setFocusedMemberId(prev => (prev === m.nodeId ? null : m.nodeId))}
                      >
                        <div className={s.memberLeft}>
                          <span className={s.dot} style={{ backgroundColor: statusDotColor(m.visualStatus) }} />
                          <span className={s.memberName}>{m.displayName}</span>
                          <span
                            className={s.gradeBadge}
                            style={{ backgroundColor: gp.bg, borderColor: gp.border, color: gp.text }}
                          >
                            {m.gradeLabel}
                          </span>
                        </div>
                        <span className={s.memberStatus} data-working={m.visualStatus === 'working'}>
                          {memberStatusLabel(m.visualStatus)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <button
              type="button"
              className={s.topologyBtn}
              data-testid="panorama-enter-topology"
              onClick={() => openDepartmentTopology(drawerSummary.team.id)}
            >
              进入部门拓扑图 ›
            </button>
          </div>
        )}

        {/* Bottom-Left Restrained Grade & Live Status Legend (or Search/Pair Hint Pill) */}
        {(selectedStarA && !selB) || hasSearchOrFilter ? (
          <div className={s.focusPill} data-testid="panorama-focus-pill">
            <span className={s.dot} style={{ backgroundColor: '#7DD3FC' }} />
            <span>
              {selectedStarA && !selB
                ? `已选 ${selectedStarA.displayName} · 再点另一颗星看双向与权限`
                : baseFocus.matchedCount > 0
                  ? `${baseFocus.matchedCount} 命中`
                  : '未找到匹配节点'}
            </span>
          </div>
        ) : (
          <div className={s.legendPill} data-testid="panorama-grade-legend">
            {([4, 3, 2, 1] as const).map(g => {
              const dotSize = Math.round(PANORAMA_GRADE_RADIUS[g] * 1.45);
              return (
                <span key={g} className={s.legendItem}>
                  <span
                    className={s.dot}
                    style={{ width: dotSize, height: dotSize, backgroundColor: '#DCE8FA' }}
                  />
                  <span>{`D${g}`}</span>
                </span>
              );
            })}
            <span className={s.scopeDivider}>|</span>
            <span className={s.legendItem}>
              <span className={s.dot} style={{ backgroundColor: '#34D399' }} />
              <span>工作中</span>
            </span>
            <span className={s.legendItem}>
              <span className={s.legendLine} />
              <span>实时交互</span>
            </span>
          </div>
        )}

        {/* Bottom-Right Continuous Semantic Zoom HUD + Smooth "Back to Cosmos" Button */}
        <div className={s.zoomControls} data-testid="panorama-zoom-controls">
          {isModifiedView && (
            <button
              type="button"
              className={s.resetBtn}
              data-testid="panorama-reset-view"
              onClick={resetToFullPanorama}
            >
              <span>⟲</span>
              <span>返回全景</span>
            </button>
          )}

          <div className={s.zoomBar}>
            <button
              type="button"
              className={s.zoomStepBtn}
              data-testid="panorama-zoom-out"
              aria-label="缩小星图"
              onClick={() => stepZoom(1 / 1.28)}
            >
              −
            </button>
            <span className={s.zoomLabel} data-testid="panorama-zoom-stage">
              {zoomStageLabel}
            </span>
            <button
              type="button"
              className={s.zoomStepBtn}
              data-testid="panorama-zoom-in"
              aria-label="放大星图"
              onClick={() => stepZoom(1.28)}
            >
              +
            </button>
          </div>
        </div>

        {scene.stars.length === 0 && (
          <div className={s.emptyOverlay} data-testid="panorama-empty">
            {warning || '当前网络暂无可见节点'}
          </div>
        )}
      </div>

      {selA && !activeDrawerTeamId && (
        <StarDetails
          key={JSON.stringify([selA, selB])}
          a={starById.get(selA)!.node}
          b={selB ? starById.get(selB)?.node : undefined}
          nodes={nodes}
          records={pairHistory}
          reverse={pair.reverse}
          swap={() => setPair(prev => ({ ...prev, reverse: !prev.reverse }))}
          pick={pickNode}
          clear={clearPair}
        />
      )}
    </div>
  );
}
