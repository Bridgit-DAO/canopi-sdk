/**
 * Early Warning map: a small slippy map with no dependencies.
 *
 * - Base map: raster tiles from TILE_URL. Swap the constant to change provider. A Canopi tab's
 *   security policy only allows images from itself, data: and blob:, so tiles are fetched (the
 *   tile host must be listed in manifest network.connect) and shown through blob URLs.
 *   The default is OpenStreetMap's public tile server, which is fine for a demo
 *   but not for production traffic (see its tile usage policy).
 * - If tiles cannot load, the plain grid background and the pins still work.
 * - Alert areas are drawn as circles, the user as a blue dot.
 * - Drag to pan, buttons or +/- keys to zoom, arrow keys to pan.
 */
export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE = 256;
const MIN_ZOOM = 1;
const MAX_ZOOM = 16;
const FIT_MAX_ZOOM = 11;
const PAD = 30;
const STYLE_ID = 'ew-map-styles';
const TILE_CACHE_MAX = 250;
const tileCache = new Map();
const tilePending = new Map();
/** Downloads a tile once and returns a blob URL for it. */
function fetchTile(url) {
    const hit = tileCache.get(url);
    if (hit)
        return Promise.resolve(hit);
    const inflight = tilePending.get(url);
    if (inflight)
        return inflight;
    const request = fetch(url, { mode: 'cors', credentials: 'omit' })
        .then((r) => {
        if (!r.ok)
            throw new Error(`tile ${r.status}`);
        return r.blob();
    })
        .then((blob) => {
        const objectUrl = URL.createObjectURL(blob);
        tileCache.set(url, objectUrl);
        if (tileCache.size > TILE_CACHE_MAX) {
            const oldest = tileCache.keys().next().value;
            if (oldest !== undefined) {
                const old = tileCache.get(oldest);
                tileCache.delete(oldest);
                if (old)
                    URL.revokeObjectURL(old);
            }
        }
        return objectUrl;
    })
        .finally(() => {
        tilePending.delete(url);
    });
    tilePending.set(url, request);
    return request;
}
const CSS = `
.ew-map{--ew-map-bg:#e9edf1;position:relative;overflow:hidden;border:1px solid var(--ew-line,#dee2e6);border-radius:8px;
  background-color:var(--ew-map-bg);
  background-image:linear-gradient(rgba(127,127,127,.14) 1px,transparent 1px),linear-gradient(90deg,rgba(127,127,127,.14) 1px,transparent 1px);
  background-size:32px 32px;touch-action:none;cursor:grab;user-select:none}
[data-theme="dark"] .ew-map{--ew-map-bg:#2b2f36}
.ew-map:focus-visible{outline:2px solid var(--ew-accent,#0d6efd);outline-offset:2px}
.ew-tiles,.ew-overlay{position:absolute;inset:0}
.ew-tile{position:absolute;width:256px;height:256px;max-width:none;user-select:none;-webkit-user-drag:none}
[data-theme="dark"] .ew-map .ew-tile{filter:invert(1) hue-rotate(180deg) brightness(.92) contrast(.9) saturate(.85)}
.ew-area{position:absolute;border-radius:50%;border:2px solid var(--ew-bar);pointer-events:none}
.ew-area::before{content:"";position:absolute;inset:0;border-radius:50%;background:var(--ew-bar);opacity:.16}
.ew-pin{position:absolute;width:20px;height:20px;margin:-10px 0 0 -10px;padding:0;border-radius:50%;background:var(--ew-bar);
  border:2px solid var(--ew-surface,#fff);box-shadow:0 1px 4px rgba(0,0,0,.45);cursor:pointer}
.ew-pin.ew-sel{width:26px;height:26px;margin:-13px 0 0 -13px;outline:2px solid var(--ew-text,#212529)}
.ew-pin:focus-visible{outline:2px solid var(--ew-accent,#0d6efd);outline-offset:2px}
.ew-pin-label{position:absolute;transform:translate(16px,-50%);background:var(--ew-surface,#fff);color:var(--ew-text,#212529);
  border:1px solid var(--ew-line,#dee2e6);border-radius:4px;padding:1px 6px;font-size:11px;font-weight:600;white-space:nowrap;
  pointer-events:none;box-shadow:0 1px 3px rgba(0,0,0,.25)}
.ew-me{position:absolute;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:var(--ew-accent,#0d6efd);
  border:2px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.35);pointer-events:none}
.ew-me-acc{position:absolute;border-radius:50%;background:var(--ew-accent,#0d6efd);opacity:.15;pointer-events:none}
.ew-zoom{position:absolute;right:8px;bottom:22px;display:flex;flex-direction:column;border-radius:6px;overflow:hidden;
  border:1px solid var(--ew-line,#dee2e6);background:var(--ew-surface,#fff)}
.ew-zoom button{width:30px;height:30px;font:inherit;font-size:16px;line-height:1;border:0;background:transparent;color:var(--ew-text,#212529);cursor:pointer}
.ew-zoom button+button{border-top:1px solid var(--ew-line,#dee2e6)}
.ew-credit{position:absolute;left:0;bottom:0;padding:1px 6px;font-size:10px;background:rgba(255,255,255,.78);color:#333;border-top-right-radius:4px}
`;
// ---------------------------------------------------------------------------
// Web Mercator maths (exported so it can be checked against a reference)
// ---------------------------------------------------------------------------
const clampLat = (lat) => Math.max(-85.0511, Math.min(85.0511, lat));
export function project(lat, lon, zoom) {
    const n = TILE * 2 ** zoom;
    const s = Math.sin((clampLat(lat) * Math.PI) / 180);
    return {
        x: ((lon + 180) / 360) * n,
        y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n,
    };
}
export function unproject(x, y, zoom) {
    const n = TILE * 2 ** zoom;
    return {
        lon: (x / n) * 360 - 180,
        lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI,
    };
}
export function tileFor(lat, lon, zoom) {
    const p = project(lat, lon, zoom);
    return { x: Math.floor(p.x / TILE), y: Math.floor(p.y / TILE) };
}
const metresPerPixel = (lat, zoom) => (156543.03392 * Math.cos((clampLat(lat) * Math.PI) / 180)) / 2 ** zoom;
function fitView(pins, user, width, height) {
    const pts = [];
    for (const p of pins) {
        pts.push({ lat: p.lat, lon: p.lon });
        if (p.radiusKm) {
            const dLat = p.radiusKm / 111.32;
            const dLon = p.radiusKm / (111.32 * Math.max(0.2, Math.cos((p.lat * Math.PI) / 180)));
            pts.push({ lat: p.lat + dLat, lon: p.lon + dLon }, { lat: p.lat - dLat, lon: p.lon - dLon });
        }
    }
    if (user)
        pts.push({ lat: user.lat, lon: user.lon });
    if (pts.length === 0)
        return { lat: 5, lon: 20, zoom: 3 };
    const lats = pts.map((p) => p.lat);
    const lons = pts.map((p) => p.lon);
    const maxLat = Math.max(...lats);
    const minLat = Math.min(...lats);
    const minLon = Math.min(...lons);
    const maxLon = Math.max(...lons);
    for (let z = FIT_MAX_ZOOM; z >= MIN_ZOOM; z--) {
        const a = project(maxLat, minLon, z);
        const b = project(minLat, maxLon, z);
        if (Math.abs(b.x - a.x) <= width - 2 * PAD && Math.abs(b.y - a.y) <= height - 2 * PAD) {
            const c = unproject((a.x + b.x) / 2, (a.y + b.y) / 2, z);
            return { lat: c.lat, lon: c.lon, zoom: z };
        }
    }
    const a = project(maxLat, minLon, MIN_ZOOM);
    const b = project(minLat, maxLon, MIN_ZOOM);
    const c = unproject((a.x + b.x) / 2, (a.y + b.y) / 2, MIN_ZOOM);
    return { lat: c.lat, lon: c.lon, zoom: MIN_ZOOM };
}
// ---------------------------------------------------------------------------
function el(tag, cls) {
    const node = document.createElement(tag);
    node.className = cls;
    return node;
}
function injectStyles() {
    if (document.getElementById(STYLE_ID))
        return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
}
export function createMap(opts) {
    injectStyles();
    const height = opts.height;
    let width = 320;
    const user = opts.user ?? null;
    let touched = Boolean(opts.view);
    const fitPins = () => (opts.fitIds ? opts.pins.filter((p) => opts.fitIds?.includes(p.id)) : opts.pins);
    let view = opts.view ?? fitView(fitPins(), opts.fitUser ? user : null, width, height);
    const root = el('div', 'ew-map');
    root.style.height = `${height}px`;
    root.tabIndex = 0;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', opts.label);
    const tiles = el('div', 'ew-tiles');
    const overlay = el('div', 'ew-overlay');
    root.append(tiles, overlay);
    const zoomBox = el('div', 'ew-zoom');
    const zoomIn = el('button', '');
    zoomIn.type = 'button';
    zoomIn.textContent = '+';
    zoomIn.setAttribute('aria-label', 'Zoom in');
    const zoomOut = el('button', '');
    zoomOut.type = 'button';
    zoomOut.textContent = '\u2212';
    zoomOut.setAttribute('aria-label', 'Zoom out');
    zoomBox.append(zoomIn, zoomOut);
    const credit = el('div', 'ew-credit');
    credit.textContent = '\u00A9 OpenStreetMap contributors'; // plain text: a sandboxed tab cannot open links
    credit.hidden = true; // shown once a tile has actually loaded
    root.append(zoomBox, credit);
    const draw = () => {
        const z = view.zoom;
        const c = project(view.lat, view.lon, z);
        const tlx = c.x - width / 2;
        const tly = c.y - height / 2;
        const n = 2 ** z;
        // Tiles, with one extra tile of margin so dragging never shows gaps.
        tiles.replaceChildren();
        const x0 = Math.floor((tlx - TILE) / TILE);
        const x1 = Math.floor((tlx + width + TILE) / TILE);
        const y0 = Math.max(0, Math.floor((tly - TILE) / TILE));
        const y1 = Math.min(n - 1, Math.floor((tly + height + TILE) / TILE));
        for (let ty = y0; ty <= y1; ty++) {
            for (let tx = x0; tx <= x1; tx++) {
                const wrapped = ((tx % n) + n) % n;
                const img = el('img', 'ew-tile');
                img.alt = '';
                img.draggable = false;
                const tileUrl = TILE_URL.replace('{z}', String(z)).replace('{x}', String(wrapped)).replace('{y}', String(ty));
                img.style.left = `${tx * TILE - tlx}px`;
                img.style.top = `${ty * TILE - tly}px`;
                img.addEventListener('load', () => {
                    credit.hidden = false;
                });
                img.addEventListener('error', () => img.remove());
                tiles.appendChild(img);
                void fetchTile(tileUrl)
                    .then((blobUrl) => {
                    if (img.isConnected)
                        img.src = blobUrl;
                })
                    .catch(() => img.remove());
            }
        }
        // Overlay: areas first, then pins, then the user on top.
        overlay.replaceChildren();
        const at = (lat, lon) => {
            const p = project(lat, lon, z);
            return { x: p.x - tlx, y: p.y - tly };
        };
        const tone = (t) => `--ew-bar:var(--ew-${t})`;
        for (const p of opts.pins) {
            if (!p.radiusKm)
                continue;
            const pt = at(p.lat, p.lon);
            const size = Math.max(16, (2 * p.radiusKm * 1000) / metresPerPixel(p.lat, z));
            const area = el('div', 'ew-area');
            area.setAttribute('style', `${tone(p.tone)};left:${pt.x - size / 2}px;top:${pt.y - size / 2}px;width:${size}px;height:${size}px`);
            overlay.appendChild(area);
        }
        for (const p of opts.pins) {
            const pt = at(p.lat, p.lon);
            const selected = p.id === opts.selectedId;
            const pin = el('button', `ew-pin${selected ? ' ew-sel' : ''}`);
            pin.type = 'button';
            pin.setAttribute('style', `${tone(p.tone)};left:${pt.x}px;top:${pt.y}px`);
            pin.setAttribute('aria-label', p.label);
            pin.title = p.label;
            pin.addEventListener('click', (e) => {
                e.stopPropagation();
                opts.onSelect?.(p.id);
            });
            overlay.appendChild(pin);
            if (selected) {
                const tag = el('div', 'ew-pin-label');
                tag.textContent = p.label;
                tag.setAttribute('style', `left:${pt.x}px;top:${pt.y}px`);
                overlay.appendChild(tag);
            }
        }
        if (user) {
            const pt = at(user.lat, user.lon);
            if (user.accuracyM) {
                const acc = (2 * user.accuracyM) / metresPerPixel(user.lat, z);
                if (acc > 20) {
                    const ring = el('div', 'ew-me-acc');
                    ring.setAttribute('style', `left:${pt.x - acc / 2}px;top:${pt.y - acc / 2}px;width:${acc}px;height:${acc}px`);
                    overlay.appendChild(ring);
                }
            }
            const me = el('div', 'ew-me');
            me.setAttribute('style', `left:${pt.x}px;top:${pt.y}px`);
            me.title = 'Your location';
            overlay.appendChild(me);
        }
    };
    const commitPan = (dx, dy) => {
        const c = project(view.lat, view.lon, view.zoom);
        const next = unproject(c.x - dx, c.y - dy, view.zoom);
        view = { ...view, lat: clampLat(next.lat), lon: next.lon };
        touched = true;
        tiles.style.transform = '';
        overlay.style.transform = '';
        draw();
        opts.onView?.(view);
    };
    const zoomBy = (d) => {
        const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.zoom + d));
        if (z === view.zoom)
            return;
        view = { ...view, zoom: z };
        touched = true;
        draw();
        opts.onView?.(view);
    };
    zoomIn.addEventListener('click', (e) => {
        e.stopPropagation();
        zoomBy(1);
    });
    zoomOut.addEventListener('click', (e) => {
        e.stopPropagation();
        zoomBy(-1);
    });
    let drag = null;
    root.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button,a'))
            return;
        drag = { x: e.clientX, y: e.clientY };
        root.setPointerCapture?.(e.pointerId);
    });
    root.addEventListener('pointermove', (e) => {
        if (!drag)
            return;
        const t = `translate(${e.clientX - drag.x}px,${e.clientY - drag.y}px)`;
        tiles.style.transform = t;
        overlay.style.transform = t;
    });
    const endDrag = (e) => {
        if (!drag)
            return;
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        drag = null;
        if (Math.abs(dx) + Math.abs(dy) >= 2)
            commitPan(dx, dy);
    };
    root.addEventListener('pointerup', endDrag);
    root.addEventListener('pointercancel', endDrag);
    root.addEventListener('keydown', (e) => {
        const step = 60;
        if (e.key === 'ArrowLeft')
            commitPan(step, 0);
        else if (e.key === 'ArrowRight')
            commitPan(-step, 0);
        else if (e.key === 'ArrowUp')
            commitPan(0, step);
        else if (e.key === 'ArrowDown')
            commitPan(0, -step);
        else if (e.key === '+' || e.key === '=')
            zoomBy(1);
        else if (e.key === '-')
            zoomBy(-1);
        else
            return;
        e.preventDefault();
    });
    // Match the real width once attached, and follow panel resizing.
    const measure = () => {
        const w = root.clientWidth;
        if (!w || Math.abs(w - width) <= 1)
            return;
        width = w;
        if (!touched)
            view = fitView(fitPins(), opts.fitUser ? user : null, width, height);
        draw();
    };
    if (typeof ResizeObserver !== 'undefined')
        new ResizeObserver(measure).observe(root);
    else if (typeof requestAnimationFrame !== 'undefined')
        requestAnimationFrame(measure);
    draw();
    return root;
}
