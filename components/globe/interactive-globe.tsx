"use client";

import * as React from "react";
import Link from "next/link";
import { geoEquirectangular, geoGraticule10, geoInterpolate, geoOrthographic, geoPath } from "d3-geo";
import type { GeoPermissibleObjects } from "d3-geo";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import { ArrowRight, Minus, Pause, Play, Plus, RotateCcw, X } from "lucide-react";
import { cn } from "@/lib/utils";

const ATLAS_110M = "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json";
const ATLAS_50M = "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json";

const RAD = Math.PI / 180;
const MIN_ZOOM = 0.85;
const MAX_ZOOM = 16;
const DOT_COUNT = 64000;
const DETAIL_ZOOM = 2.2;
const OPEN_ZOOM_MAX = 1.04;
const SPIN_DEG_PER_SEC = 3.2;
const FLY_MS = 1100;
const TOUR_DWELL_MS = 2600;

export interface GlobeLocation {
  id: string;
  name: string;
  coordinates: [number, number]; // [longitude, latitude]
  year?: string;
}

export interface GlobeView {
  center: [number, number];
  zoom: number;
}

interface InteractiveGlobeProps {
  /** Chronological order: the tour walks this list. */
  locations: GlobeLocation[];
  initialView: GlobeView;
  activeId: string | null;
  onActiveChange: (id: string | null) => void;
  /** Hovered from elsewhere (the timeline): gets a highlight ring without moving the camera. */
  highlightId?: string | null;
  className?: string;
}

interface Atlas {
  land: GeoPermissibleObjects;
  borders: GeoPermissibleObjects;
}

function parseAtlas(topology: Topology): Atlas {
  const countries = topology.objects.countries as GeometryCollection;
  return {
    land: feature(topology, countries) as unknown as GeoPermissibleObjects,
    borders: mesh(topology, countries, (a, b) => a !== b) as unknown as GeoPermissibleObjects,
  };
}

/** Rasterise land once, then keep the fibonacci-sphere points that fall on it. */
function bakeLandDots(land: GeoPermissibleObjects) {
  const w = 2048;
  const h = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return new Float32Array(0);
  const projection = geoEquirectangular().scale(w / (2 * Math.PI)).translate([w / 2, h / 2]);
  ctx.beginPath();
  geoPath(projection, ctx)(land);
  ctx.fill();
  const alpha = ctx.getImageData(0, 0, w, h).data;

  const out: number[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < DOT_COUNT; i++) {
    const y = 1 - (i / (DOT_COUNT - 1)) * 2;
    const lat = Math.asin(y);
    const lon = ((golden * i) % (Math.PI * 2)) - Math.PI;
    const px = Math.min(w - 1, Math.floor(((lon / Math.PI + 1) / 2) * w));
    const py = Math.min(h - 1, Math.floor((0.5 - lat / Math.PI) * h));
    if (alpha[(py * w + px) * 4 + 3] > 128) {
      out.push(Math.cos(lat), Math.sin(lat), Math.cos(lon), Math.sin(lon));
    }
  }
  return new Float32Array(out);
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function InteractiveGlobe({
  locations,
  initialView,
  activeId,
  onActiveChange,
  highlightId = null,
  className,
}: InteractiveGlobeProps) {
  // Always open on the whole planet, turned toward this map's region. The map's own zoom is
  // where the camera goes once a location is picked.
  const openZoom = Math.min(initialView.zoom, OPEN_ZOOM_MAX);
  const [openLon, openLat] = initialView.center;
  const containerRef = React.useRef<HTMLDivElement>(null);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const tooltipRef = React.useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = React.useState<GlobeLocation | null>(null);
  const [touring, setTouring] = React.useState(false);
  const [loadError, setLoadError] = React.useState(false);
  const [atlasAttempt, setAtlasAttempt] = React.useState(0);

  // Everything the render loop reads lives in this ref so React renders never interrupt the camera.
  const world = React.useRef({
    lon: initialView.center[0],
    lat: clamp(initialView.center[1], -80, 80),
    zoom: 1,
    velLon: 0,
    velLat: 0,
    dragging: false,
    spinUntil: 0,
    fly: null as null | {
      from: [number, number, number];
      to: [number, number, number];
      start: number;
      ms: number;
    },
    arc: null as null | { from: [number, number]; to: [number, number]; start: number },
    dots: new Float32Array(0),
    coarse: null as Atlas | null,
    fine: null as Atlas | null,
    fineRequested: false,
    activeId: null as string | null,
    highlightId: null as string | null,
    hoveredId: null as string | null,
    locations,
    palette: { fg: "#fff", signal: "#9cc", surface: "#0b0b0b", isDark: true },
    width: 0,
    height: 0,
    dpr: 1,
    dirty: true,
  });

  const flyTo = React.useCallback((lon: number, lat: number, zoom: number, ms = FLY_MS) => {
    const w = world.current;
    const dLon = ((lon - w.lon + 540) % 360) - 180; // always the short way round
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    w.velLon = 0;
    w.velLat = 0;
    if (reduced) {
      w.lon = lon;
      w.lat = lat;
      w.zoom = zoom;
      w.fly = null;
      return;
    }
    w.fly = {
      from: [w.lon, w.lat, w.zoom],
      to: [w.lon + dLon, clamp(lat, -80, 80), clamp(zoom, MIN_ZOOM, MAX_ZOOM)],
      start: performance.now(),
      ms,
    };
  }, []);

  const pauseSpin = React.useCallback((ms = 9000) => {
    world.current.spinUntil = performance.now() + ms;
  }, []);

  // ---- data sync -----------------------------------------------------------
  React.useEffect(() => {
    world.current.locations = locations;
    world.current.highlightId = highlightId;
  }, [locations, highlightId]);

  const previousActive = React.useRef<string | null>(null);
  React.useEffect(() => {
    const w = world.current;
    w.activeId = activeId;
    if (activeId) {
      const next = locations.find((l) => l.id === activeId);
      if (next) {
        const prev = locations.find((l) => l.id === previousActive.current);
        w.arc = prev && prev.id !== next.id ? { from: prev.coordinates, to: next.coordinates, start: performance.now() } : null;
        flyTo(next.coordinates[0], next.coordinates[1], Math.max(w.zoom, Math.max(initialView.zoom, 2.4)));
        pauseSpin(30000);
      }
    } else {
      w.arc = null;
    }
    previousActive.current = activeId;
  }, [activeId, flyTo, initialView.zoom, locations, pauseSpin]);

  // New map: open from wherever the camera is on the map it came from.
  React.useEffect(() => {
    flyTo(openLon, openLat, openZoom, 1600);
    pauseSpin(initialView.zoom > 1.2 ? 12000 : 2000);
    setTouring(false);
  }, [flyTo, initialView.zoom, openLat, openLon, openZoom, pauseSpin]);

  // ---- atlas ---------------------------------------------------------------
  React.useEffect(() => {
    let cancelled = false;
    setLoadError(false);
    fetch(ATLAS_110M)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((topology: Topology) => {
        if (cancelled) return;
        const atlas = parseAtlas(topology);
        world.current.coarse = atlas;
        world.current.dots = bakeLandDots(atlas.land);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [atlasAttempt]);

  // ---- tour ----------------------------------------------------------------
  React.useEffect(() => {
    if (!touring) return;
    if (locations.length === 0) {
      setTouring(false);
      return;
    }
    const index = locations.findIndex((l) => l.id === activeId);
    if (index === -1) {
      onActiveChange(locations[0].id);
      return;
    }
    if (index === locations.length - 1) {
      const end = setTimeout(() => setTouring(false), TOUR_DWELL_MS);
      return () => clearTimeout(end);
    }
    const next = setTimeout(() => onActiveChange(locations[index + 1].id), TOUR_DWELL_MS);
    return () => clearTimeout(next);
  }, [touring, activeId, locations, onActiveChange]);

  // ---- render + input loop -------------------------------------------------
  React.useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !container || !ctx) return;
    const w = world.current;
    const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

    const graticule = geoGraticule10();
    const sphere = { type: "Sphere" } as GeoPermissibleObjects;
    const front = geoOrthographic().clipAngle(90).precision(0.6);
    const pathFront = geoPath(front, ctx);

    const readPalette = () => {
      const style = getComputedStyle(document.documentElement);
      const isDark = document.documentElement.classList.contains("dark");
      w.palette = {
        fg: `hsl(${style.getPropertyValue("--foreground").trim()})`,
        signal: `hsl(${style.getPropertyValue("--signal").trim()})`,
        surface: isDark ? "#0b0b0b" : "#ecebe5",
        isDark,
      };
    };
    readPalette();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      w.width = rect.width;
      w.height = rect.height;
      w.dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(rect.width * w.dpr);
      canvas.height = Math.round(rect.height * w.dpr);
    };

    const radiusFor = (zoom: number) => Math.min(w.width, w.height) * 0.45 * zoom;

    /** Screen position of a lon/lat under the current camera, z > 0 is the visible side. */
    const project = (lon: number, lat: number) => {
      const R = radiusFor(w.zoom);
      const lam = (lon - w.lon) * RAD;
      const phi = lat * RAD;
      const cosC = Math.cos(w.lat * RAD);
      const sinC = Math.sin(w.lat * RAD);
      const x = Math.cos(phi) * Math.sin(lam);
      const y0 = Math.sin(phi);
      const z0 = Math.cos(phi) * Math.cos(lam);
      const y = y0 * cosC - z0 * sinC;
      const z = z0 * cosC + y0 * sinC;
      return { x: w.width / 2 + R * x, y: w.height / 2 - R * y, z };
    };

    const pick = (px: number, py: number, reach = 16) => {
      let best: GlobeLocation | null = null;
      let bestD = reach * reach;
      for (const loc of w.locations) {
        const p = project(loc.coordinates[0], loc.coordinates[1]);
        if (p.z <= 0.02) continue;
        const d = (p.x - px) ** 2 + (p.y - py) ** 2;
        if (d < bestD) {
          bestD = d;
          best = loc;
        }
      }
      return best;
    };

    const unproject = (px: number, py: number): [number, number] | null => {
      const inverted = front.invert?.([px, py]);
      return inverted ? [inverted[0], inverted[1]] : null;
    };

    let raf = 0;
    let lastFrame = performance.now();
    let visible = true;
    let lastPaint = 0;

    const draw = (now: number) => {
      const { width, height, dpr, palette, zoom } = w;
      if (!width) return;
      const R = radiusFor(zoom);
      const cx = width / 2;
      const cy = height / 2;
      const moving = w.dragging || !!w.fly || Math.abs(w.velLon) + Math.abs(w.velLat) > 0.01;

      front.rotate([-w.lon, -w.lat]).scale(R).translate([cx, cy]);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Limb: a thin lit edge on the sun side, so the sphere reads without a halo.
      const lit = ctx.createRadialGradient(cx - R * 0.42, cy - R * 0.5, R * 0.1, cx, cy, R * 1.02);
      if (palette.isDark) {
        lit.addColorStop(0, "#1b1b1b");
        lit.addColorStop(0.72, "#0e0e0e");
        lit.addColorStop(1, "#070707");
      } else {
        lit.addColorStop(0, "#fbfaf6");
        lit.addColorStop(0.72, "#ecebe5");
        lit.addColorStop(1, "#d9d7cf");
      }
      ctx.beginPath();
      pathFront(sphere);
      ctx.fillStyle = lit;
      ctx.fill();

      ctx.lineWidth = 0.5;
      ctx.strokeStyle = palette.fg;
      ctx.globalAlpha = palette.isDark ? 0.07 : 0.1;
      ctx.beginPath();
      pathFront(graticule);
      ctx.stroke();

      // Land as a dot matrix. The far side shows through faintly, which is what makes it read as a ball.
      const dots = w.dots;
      const cosC = Math.cos(w.lat * RAD);
      const sinC = Math.sin(w.lat * RAD);
      const cosL = Math.cos(w.lon * RAD);
      const sinL = Math.sin(w.lon * RAD);
      const size = clamp(1.05 + Math.sqrt(zoom) * 0.42, 1.2, 3.2);
      const showBack = zoom < 1.6;
      const buckets: number[][] = [[], [], [], []];
      for (let i = 0; i < dots.length; i += 4) {
        const cosPhi = dots[i];
        const sinPhi = dots[i + 1];
        const cosLam0 = dots[i + 2];
        const sinLam0 = dots[i + 3];
        // lam = lon - w.lon, expanded so no trig runs per dot
        const cosLam = cosLam0 * cosL + sinLam0 * sinL;
        const sinLam = sinLam0 * cosL - cosLam0 * sinL;
        const z0 = cosPhi * cosLam;
        const z = z0 * cosC + sinPhi * sinC;
        if (z < 0 && !showBack) continue;
        const x = cx + R * cosPhi * sinLam;
        const y = cy - R * (sinPhi * cosC - z0 * sinC);
        if (x < -4 || y < -4 || x > width + 4 || y > height + 4) continue;
        const bucket = z < 0 ? 0 : z < 0.35 ? 1 : z < 0.7 ? 2 : 3;
        buckets[bucket].push(x, y);
      }
      const alphas = palette.isDark ? [0.07, 0.38, 0.62, 0.9] : [0.07, 0.42, 0.66, 0.92];
      ctx.fillStyle = palette.fg;
      buckets.forEach((points, b) => {
        ctx.globalAlpha = alphas[b];
        const s = b === 0 ? size * 0.7 : size;
        for (let i = 0; i < points.length; i += 2) ctx.fillRect(points[i], points[i + 1], s, s);
      });

      // Coast and borders fade in as you approach, using the finer atlas once the camera rests.
      const atlas = !moving && zoom >= DETAIL_ZOOM && w.fine ? w.fine : w.coarse;
      if (atlas) {
        const presence = clamp((zoom - 1) / 1.4, 0.12, 1);
        ctx.lineWidth = 0.7;
        ctx.strokeStyle = palette.fg;
        ctx.globalAlpha = 0.32 * presence;
        ctx.beginPath();
        pathFront(atlas.borders);
        ctx.stroke();
        ctx.globalAlpha = (palette.isDark ? 0.06 : 0.08) * clamp(zoom - 1, 0, 1);
        ctx.fillStyle = palette.fg;
        ctx.beginPath();
        pathFront(atlas.land);
        ctx.fill();
        ctx.globalAlpha = 0.5 * presence;
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }

      // The most recent leg of the tour, drawn out along the great circle.
      if (w.arc) {
        const progress = clamp((now - w.arc.start) / FLY_MS, 0, 1);
        const interp = geoInterpolate(w.arc.from, w.arc.to);
        const steps = 48;
        const coords: [number, number][] = [];
        for (let i = 0; i <= steps * easeInOut(progress); i++) coords.push(interp(i / steps));
        if (coords.length > 1) {
          ctx.globalAlpha = 0.9;
          ctx.strokeStyle = palette.signal;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          pathFront({ type: "LineString", coordinates: coords });
          ctx.stroke();
        }
      }

      // Markers
      const phase = reducedQuery.matches ? 0.35 : (now / 2400) % 1;
      for (const loc of w.locations) {
        const p = project(loc.coordinates[0], loc.coordinates[1]);
        const isActive = loc.id === w.activeId;
        const isHot = isActive || loc.id === w.highlightId || loc.id === w.hoveredId;
        if (p.z <= 0) {
          if (showBack && !isHot) {
            ctx.globalAlpha = 0.14;
            ctx.fillStyle = palette.signal;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 1.5, 0, Math.PI * 2);
            ctx.fill();
          }
          continue;
        }
        const edge = clamp(p.z / 0.2, 0.2, 1);
        if (isHot) {
          ctx.globalAlpha = (1 - phase) * edge;
          ctx.strokeStyle = palette.signal;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 7 + phase * 18, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = edge;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = edge;
        ctx.fillStyle = palette.signal;
        ctx.beginPath();
        ctx.arc(p.x, p.y, isHot ? 5.5 : 4.25, 0, Math.PI * 2);
        ctx.fill();
        // a thin ring of the ground colour keeps overlapping markers countable
        ctx.strokeStyle = palette.surface;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // The tooltip follows its marker without a React render.
      const tip = tooltipRef.current;
      if (tip && w.hoveredId) {
        const loc = w.locations.find((l) => l.id === w.hoveredId);
        if (loc) {
          const p = project(loc.coordinates[0], loc.coordinates[1]);
          const tx = clamp(p.x, 80, width - 80);
          tip.style.transform = `translate(${tx}px, ${p.y - 16}px) translate(-50%, -100%)`;
          tip.style.opacity = p.z > 0 ? "1" : "0";
        }
      }
    };

    const step = (now: number) => {
      raf = requestAnimationFrame(step);
      const dt = Math.min(0.05, (now - lastFrame) / 1000);
      lastFrame = now;
      let animating = false;

      if (w.fly) {
        animating = true;
        const k = clamp((now - w.fly.start) / w.fly.ms, 0, 1);
        const e = easeInOut(k);
        w.lon = w.fly.from[0] + (w.fly.to[0] - w.fly.from[0]) * e;
        w.lat = w.fly.from[1] + (w.fly.to[1] - w.fly.from[1]) * e;
        // Pull back mid-flight on long hops so the journey stays legible.
        const hop = Math.abs(w.fly.to[0] - w.fly.from[0]) / 180;
        const lift = Math.sin(k * Math.PI) * hop * 0.6;
        w.zoom = (w.fly.from[2] + (w.fly.to[2] - w.fly.from[2]) * e) * (1 - Math.min(0.55, lift));
        if (k >= 1) w.fly = null;
      } else if (!w.dragging) {
        if (Math.abs(w.velLon) + Math.abs(w.velLat) > 0.01) {
          animating = true;
          w.lon += w.velLon * dt * 60;
          w.lat = clamp(w.lat + w.velLat * dt * 60, -80, 80);
          const friction = Math.pow(0.93, dt * 60);
          w.velLon *= friction;
          w.velLat *= friction;
        } else if (!reducedQuery.matches && now > w.spinUntil && !w.activeId) {
          animating = true;
          w.lon += SPIN_DEG_PER_SEC * dt;
        }
      }

      // Fetch the fine atlas the first time someone gets close; it is 8x the size.
      if (w.zoom >= DETAIL_ZOOM && !w.fineRequested) {
        w.fineRequested = true;
        fetch(ATLAS_50M)
          .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
          .then((t: Topology) => {
            w.fine = parseAtlas(t);
          })
          .catch(() => {
            // The coarse atlas keeps working; let a later zoom try again.
            w.fineRequested = false;
          });
      }

      // Markers pulse at a calm rate when nothing is moving.
      if (animating || w.dragging || now - lastPaint > 1000 / 30) {
        lastPaint = now;
        draw(now);
      }
    };

    const start = () => {
      cancelAnimationFrame(raf);
      if (visible && !document.hidden) {
        lastFrame = performance.now();
        raf = requestAnimationFrame(step);
      }
    };

    // ---- input -------------------------------------------------------------
    const pointers = new Map<number, { x: number; y: number }>();
    let pinchDist = 0;
    let pinchZoom = 1;
    let moved = 0;

    const toLocal = (e: PointerEvent | MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const onPointerDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = 0;
      w.fly = null;
      w.dragging = true;
      w.velLon = 0;
      w.velLat = 0;
      setTouring(false);
      pauseSpin();
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        pinchZoom = w.zoom;
      }
    };

    const setHover = (loc: GlobeLocation | null) => {
      if ((loc?.id ?? null) === w.hoveredId) return;
      w.hoveredId = loc?.id ?? null;
      setHovered(loc);
      canvas.style.cursor = loc ? "pointer" : "grab";
    };

    const onPointerMove = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) {
        if (e.pointerType === "mouse") {
          const { x, y } = toLocal(e);
          setHover(pick(x, y));
        }
        return;
      }
      if (pointers.size >= 2) {
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchDist > 0) w.zoom = clamp((pinchZoom * dist) / pinchDist, MIN_ZOOM, MAX_ZOOM);
        moved += 10;
        return;
      }
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 4) {
        const k = (1 / radiusFor(w.zoom)) * (180 / Math.PI);
        const dLon = -dx * k;
        const dLat = dy * k;
        w.lon += dLon;
        w.lat = clamp(w.lat + dLat, -80, 80);
        w.velLon = dLon;
        w.velLat = dLat;
        canvas.style.cursor = "grabbing";
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const wasTap = moved <= 4 && pointers.size === 1;
      pointers.delete(e.pointerId);
      if (pointers.size > 0) return;
      w.dragging = false;
      canvas.style.cursor = w.hoveredId ? "pointer" : "grab";
      if (wasTap) {
        const { x, y } = toLocal(e);
        const reach = e.pointerType === "mouse" ? 16 : 26;
        const hit = pick(x, y, reach);
        onActiveChange(hit ? hit.id : null);
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      w.fly = null;
      pauseSpin();
      w.zoom = clamp(w.zoom * Math.exp(-e.deltaY * 0.0016), MIN_ZOOM, MAX_ZOOM);
    };

    const onDoubleClick = (e: MouseEvent) => {
      const { x, y } = toLocal(e);
      const target = unproject(x, y);
      if (target) flyTo(target[0], target[1], w.zoom * 2, 700);
      pauseSpin();
    };

    const onLeave = () => setHover(null);

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("dblclick", onDoubleClick);

    const resizeObserver = new ResizeObserver(() => {
      resize();
      draw(performance.now());
    });
    resizeObserver.observe(canvas);
    const intersect = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      start();
    });
    intersect.observe(container);
    const theme = new MutationObserver(readPalette);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    document.addEventListener("visibilitychange", start);

    resize();
    start();

    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("dblclick", onDoubleClick);
      resizeObserver.disconnect();
      intersect.disconnect();
      theme.disconnect();
      document.removeEventListener("visibilitychange", start);
    };
  }, [flyTo, onActiveChange, pauseSpin]);

  const zoomBy = (factor: number) => {
    const w = world.current;
    pauseSpin();
    flyTo(w.lon, w.lat, clamp(w.zoom * factor, MIN_ZOOM, MAX_ZOOM), 360);
  };

  const reset = () => {
    setTouring(false);
    onActiveChange(null);
    flyTo(initialView.center[0], initialView.center[1], openZoom);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const w = world.current;
    const stepDeg = 12 / w.zoom;
    const moves: Record<string, () => void> = {
      ArrowLeft: () => flyTo(w.lon - stepDeg, w.lat, w.zoom, 240),
      ArrowRight: () => flyTo(w.lon + stepDeg, w.lat, w.zoom, 240),
      ArrowUp: () => flyTo(w.lon, w.lat + stepDeg, w.zoom, 240),
      ArrowDown: () => flyTo(w.lon, w.lat - stepDeg, w.zoom, 240),
      "+": () => zoomBy(1.5),
      "=": () => zoomBy(1.5),
      "-": () => zoomBy(1 / 1.5),
      "0": reset,
      Escape: () => onActiveChange(null),
    };
    const move = moves[e.key];
    if (move) {
      e.preventDefault();
      pauseSpin();
      move();
    }
  };

  const active = locations.find((l) => l.id === activeId) ?? null;
  const controlClass =
    "inline-flex size-10 items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40";

  return (
    <div ref={containerRef} className={cn("relative overflow-hidden", className)}>
      <canvas
        ref={canvasRef}
        tabIndex={0}
        role="application"
        aria-label={`Globe with ${locations.length} locations. Use arrow keys to rotate, plus and minus to zoom. Every location is also listed in the timeline.`}
        onKeyDown={onKeyDown}
        className="absolute inset-0 h-full w-full cursor-grab touch-none rounded-lg"
      />

      <div
        ref={tooltipRef}
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute left-0 top-0 max-w-[16rem] rounded border border-border bg-popover px-2.5 py-1.5 text-xs transition-opacity duration-100",
          hovered ? "" : "invisible"
        )}
      >
        <p className="truncate text-popover-foreground">{hovered?.name}</p>
        {hovered?.year && <p className="font-mono text-[11px] text-muted-foreground">{hovered.year}</p>}
      </div>

      {loadError && (
        <div className="absolute inset-x-0 top-4 flex justify-center px-4">
          <p className="flex items-center gap-3 rounded-lg border border-border bg-popover px-4 py-2 text-sm">
            The coastlines could not load, so markers are shown on a blank globe.
            <button
              type="button"
              onClick={() => setAtlasAttempt((n) => n + 1)}
              className="font-medium underline underline-offset-4"
            >
              Retry
            </button>
          </p>
        </div>
      )}

      {active && (
        <div className="absolute bottom-4 start-4 w-[min(22rem,calc(100%-2rem))] rounded-lg border border-border bg-popover p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              {active.year && <p className="font-mono text-xs text-muted-foreground">{active.year}</p>}
              <h3 className="mt-0.5 text-pretty font-serif text-2xl font-normal leading-tight tracking-[-0.02em]">
                {active.name}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setTouring(false);
                onActiveChange(null);
              }}
              aria-label="Close"
              className="-me-1 -mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          <Link
            href={`/a/${active.id}`}
            className="group mt-3 inline-flex items-center gap-1.5 text-sm text-foreground underline-offset-4 hover:underline"
          >
            Read the file
            <ArrowRight
              className="size-3.5 transition-transform group-hover:translate-x-0.5 rtl:rotate-180"
              aria-hidden="true"
            />
          </Link>
        </div>
      )}

      <div className="absolute end-3 top-3 flex flex-col divide-y divide-border rounded-lg border border-border bg-popover">
        <button type="button" onClick={() => zoomBy(1.6)} aria-label="Zoom in" className={controlClass}>
          <Plus className="size-4" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => zoomBy(1 / 1.6)} aria-label="Zoom out" className={controlClass}>
          <Minus className="size-4" aria-hidden="true" />
        </button>
        <button type="button" onClick={reset} aria-label="Reset view" className={controlClass}>
          <RotateCcw className="size-4" aria-hidden="true" />
        </button>
      </div>

      {locations.length > 1 && (
        <button
          type="button"
          onClick={() => {
            if (!touring && activeId === locations[locations.length - 1].id) onActiveChange(locations[0].id);
            setTouring((v) => !v);
          }}
          aria-pressed={touring}
          className="absolute bottom-4 end-3 inline-flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-85"
        >
          {touring ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
          {touring ? "Pause" : "Play through time"}
        </button>
      )}
    </div>
  );
}
