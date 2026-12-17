/**
 * Early Warning renderer: plain DOM, no framework, no shared CSS.
 * Dark "glass" visual style. Styles are injected once and scoped under the
 * `ew-` prefix so nothing in sidepanel.css can be affected.
 */
import { SEVERITY_ORDER, getAlerts, loadAcknowledged, loadStatusOverrides, nextStatus, saveAcknowledged, saveStatusOverrides, } from './earlyWarningData.js';
import { DEMO_LOCATIONS, formatKm, haversineKm, nearbyAlerts, deviceLocationAvailable, problemText, watchLocation, } from './earlyWarningLocation.js';
import { createMap } from './earlyWarningMap.js';
const STYLE_ID = 'ew-styles';
// Plain-language labels: the colour is never the only signal.
const SEVERITY_LABEL = {
    critical: 'Critical: act now',
    high: 'High: prepare',
    medium: 'Medium: monitor',
    low: 'Low: awareness',
};
/*
 * Uses Canopi's own theme variables (--background-*, --text-*, --border-color,
 * --primary-accent) so the tab follows light and dark mode automatically.
 * Severity colours are defined here with a light and a dark set, both tuned for
 * readable contrast on their background.
 */
const CSS = `
.ew-root{
  --ew-surface:#ffffff;
  --ew-text:#212529;
  --ew-sub:#6c757d;
  --ew-line:#dee2e6;
  --ew-accent:#0d6efd;
  --ew-hover:rgba(127,127,127,.12);
  --ew-shadow:0 1px 3px rgba(0,0,0,.1);
  --ew-accent-text:#fff;
  --ew-ok:#15803d;
  --ew-critical:#d92d20;--ew-critical-t:#b42318;
  --ew-high:#e8790b;--ew-high-t:#b54708;
  --ew-medium:#e0a800;--ew-medium-t:#8a5a00;
  --ew-low:#16a34a;--ew-low-t:#166534;
  --ew-resolved:#98a2b3;
  font-family:inherit;font-size:13px;line-height:1.5;color:var(--ew-text);padding:14px;box-sizing:border-box}
[data-theme="dark"] .ew-root{
  --ew-surface:#242424;
  --ew-text:#ffffff;
  --ew-sub:#d0d0d0;
  --ew-line:#555555;
  --ew-accent:#4dabf7;
  --ew-hover:rgba(255,255,255,.1);
  --ew-shadow:0 1px 3px rgba(0,0,0,.3);
  --ew-accent-text:#0b1118;
  --ew-ok:#4ade80;
  --ew-critical:#f04438;--ew-critical-t:#fda29b;
  --ew-high:#f79009;--ew-high-t:#fdb022;
  --ew-medium:#facc15;--ew-medium-t:#fde047;
  --ew-low:#22c55e;--ew-low-t:#86efac;
  --ew-resolved:#6b7280}
.ew-root *{box-sizing:border-box}
.ew-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.ew-title{font-size:16px;font-weight:600}
.ew-count{color:var(--ew-sub);font-size:12px;margin-top:1px}
.ew-tag{flex:none;font-size:11px;color:var(--ew-sub);border:1px solid var(--ew-line);border-radius:4px;padding:1px 7px}
.ew-tabs{display:flex;gap:18px;border-bottom:1px solid var(--ew-line);margin:12px 0 14px}
.ew-tab{font:inherit;font-weight:600;background:none;border:0;border-bottom:2px solid transparent;margin-bottom:-1px;padding:6px 0;color:var(--ew-sub);cursor:pointer}
.ew-tab.ew-on{color:var(--ew-text);border-bottom-color:var(--ew-accent)}
.ew-card{margin:0 0 10px;padding:12px 14px;background:var(--ew-surface);border:1px solid var(--ew-line);border-left:5px solid var(--ew-bar);border-radius:8px;box-shadow:var(--ew-shadow)}
.ew-card.ew-resolved{--ew-bar:var(--ew-resolved);--ew-bar-t:var(--ew-sub);opacity:.75}
.ew-row{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.ew-sev{font-size:12px;font-weight:600;color:var(--ew-bar-t)}
.ew-status{font-size:12px;color:var(--ew-sub)}
.ew-name{font-size:15px;font-weight:600;margin-top:3px}
.ew-loc{margin-top:1px}
.ew-loc span{color:var(--ew-sub)}
.ew-desc{margin-top:6px}
.ew-meta{margin-top:8px;font-size:12px;color:var(--ew-sub)}
.ew-note{margin-top:6px;font-size:12px;font-weight:600;color:var(--ew-ok)}
.ew-actions{display:flex;gap:8px;margin-top:11px}
.ew-btn{font:inherit;font-weight:600;padding:7px 14px;border-radius:6px;border:1px solid var(--ew-line);background:transparent;color:var(--ew-text);cursor:pointer}
.ew-btn:hover{background:var(--ew-hover)}
.ew-btn.ew-primary{background:var(--ew-accent);border-color:var(--ew-accent);color:var(--ew-accent-text)}
.ew-btn.ew-primary:hover{filter:brightness(.92)}
.ew-btn:focus-visible,.ew-tab:focus-visible,.ew-link:focus-visible{outline:2px solid var(--ew-accent);outline-offset:2px}
.ew-link{font:inherit;background:none;border:0;padding:0;margin:2px 0 12px;color:var(--ew-accent);cursor:pointer}
.ew-link:hover{text-decoration:underline}
.ew-h{font-size:13px;font-weight:600;margin:18px 0 6px}
.ew-ok{color:var(--ew-ok);font-weight:600}
.ew-kv{display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-bottom:1px solid var(--ew-line)}
.ew-kv:last-of-type{border-bottom:0}
.ew-kv span:first-child{color:var(--ew-sub)}
.ew-kv span:last-child{text-align:right}
.ew-help{margin-top:6px;font-size:12px;color:var(--ew-sub)}
.ew-list{margin:0;padding-left:18px}
.ew-list li{margin:2px 0}
.ew-demo-ctl{margin-top:22px;padding-top:12px;border-top:1px solid var(--ew-line);font-size:12px;color:var(--ew-sub)}
.ew-toolbar{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 0}
.ew-btn.ew-sm{padding:5px 11px;font-size:12px}
.ew-where{margin-top:8px;font-size:12px;color:var(--ew-sub)}
.ew-where strong{color:var(--ew-text);font-weight:600}
.ew-near{margin-top:4px;font-size:12px;font-weight:600;color:var(--ew-accent)}
.ew-near.ew-in{color:var(--ew-bar-t)}
.ew-chips{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 2px}
.ew-chipbtn{font:inherit;font-size:12px;padding:3px 11px;border-radius:999px;border:1px solid var(--ew-line);background:transparent;color:var(--ew-text);cursor:pointer}
.ew-chipbtn:hover{background:var(--ew-hover)}
.ew-chipbtn.ew-on{background:var(--ew-accent);border-color:var(--ew-accent);color:var(--ew-accent-text)}
.ew-item{display:block;width:100%;text-align:left;font:inherit;color:inherit;cursor:pointer;margin:0 0 8px;padding:9px 12px;background:var(--ew-surface);border:1px solid var(--ew-line);border-left:5px solid var(--ew-bar);border-radius:8px}
.ew-item:hover{background:var(--ew-hover)}
.ew-item .ew-name{font-size:14px;margin-top:0}
.ew-item .ew-small{font-size:12px;color:var(--ew-sub)}
.ew-gap{margin-top:12px}
`;
const RADIUS_OPTIONS = [
    { label: '50 km', km: 50 },
    { label: '150 km', km: 150 },
    { label: '300 km', km: 300 },
    { label: 'Any distance', km: null },
];
function h(tag, props = {}, children = []) {
    const el = document.createElement(tag);
    if (props.class)
        el.className = props.class;
    if (props.text !== undefined)
        el.textContent = props.text;
    if (props.style)
        el.setAttribute('style', props.style);
    if (props.title)
        el.title = props.title;
    for (const c of children) {
        if (c !== null)
            el.append(c);
    }
    return el;
}
function button(label, cls, onClick) {
    const b = h('button', { class: `ew-btn ${cls}`.trim(), text: label });
    b.type = 'button';
    b.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick();
    });
    return b;
}
function timeAgo(ts) {
    const mins = Math.max(1, Math.round((Date.now() - ts) / 60000));
    if (mins < 60)
        return `${mins} min${mins === 1 ? '' : 's'} ago`;
    const hrs = Math.round(mins / 60);
    return `${hrs} hr${hrs === 1 ? '' : 's'} ago`;
}
function clock(ts, timeZone) {
    try {
        const parts = new Intl.DateTimeFormat('en-US', {
            hour: 'numeric',
            minute: '2-digit',
            hour12: true,
            timeZone,
            timeZoneName: 'short',
        }).formatToParts(new Date(ts));
        const get = (t) => parts.find((p) => p.type === t)?.value ?? '';
        const zone = timeZone === 'Africa/Nairobi' ? 'EAT' : get('timeZoneName');
        return `${get('hour')}:${get('minute')} ${get('dayPeriod')} ${zone}`.trim();
    }
    catch {
        return new Date(ts).toLocaleTimeString();
    }
}
function injectStyles(doc) {
    if (doc.getElementById(STYLE_ID))
        return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    doc.head.appendChild(style);
}
export class EarlyWarningRenderer {
    constructor() {
        this.container = null;
        this.view = { mode: 'list' };
        this.filter = 'all';
        this.model = { alerts: [], acknowledged: {}, overrides: {} };
        // Location is kept in memory only. It is never saved.
        this.canLocate = deviceLocationAvailable();
        this.location = null;
        this.locationNote = '';
        this.stopWatch = null;
        this.radiusKm = 300;
        this.selectedId = null;
        this.mapView = null;
        this.fitIds = null;
    }
    async render(container) {
        this.container = container;
        injectStyles(container.ownerDocument);
        const [alerts, acknowledged, overrides] = await Promise.all([
            getAlerts(),
            loadAcknowledged(),
            loadStatusOverrides(),
        ]);
        this.model = { alerts, acknowledged, overrides };
        this.paint();
    }
    statusOf(a) {
        return this.model.overrides[a.id] ?? a.status;
    }
    isSafe(a) {
        return this.model.acknowledged[a.id] !== undefined;
    }
    async toggleSafe(a) {
        if (this.isSafe(a))
            delete this.model.acknowledged[a.id];
        else
            this.model.acknowledged[a.id] = Date.now();
        await saveAcknowledged(this.model.acknowledged);
        this.paint();
    }
    async advanceStatus(a) {
        this.model.overrides[a.id] = nextStatus(this.statusOf(a));
        await saveStatusOverrides(this.model.overrides);
        this.paint();
    }
    visible() {
        return this.model.alerts.filter((a) => this.filter === 'all' || a.country === this.filter);
    }
    summary() {
        const open = this.visible().filter((a) => this.statusOf(a) !== 'resolved');
        const critical = open.filter((a) => a.severity === 'critical').length;
        const n = open.length;
        const base = `${n} active alert${n === 1 ? '' : 's'}`;
        return critical > 0 ? `${base}, ${critical} critical` : base;
    }
    // ---- location ----------------------------------------------------------
    useDeviceLocation() {
        this.stopWatching();
        this.locationNote = 'Finding your location...';
        this.paint();
        this.stopWatch = watchLocation((loc) => {
            if (this.container && !this.container.isConnected) {
                this.stopWatching();
                return;
            }
            const moved = !this.location || haversineKm(this.location, loc) > 0.1 || this.location.source !== 'device';
            if (!moved)
                return;
            this.location = loc;
            this.locationNote = '';
            this.paint();
        }, (problem) => {
            this.stopWatching();
            this.location = null;
            this.locationNote = problemText(problem);
            this.paint();
        });
    }
    useDemoLocation(loc) {
        this.stopWatching();
        this.location = loc;
        this.locationNote = '';
        this.paint();
    }
    stopLocation() {
        this.stopWatching();
        this.location = null;
        this.locationNote = '';
        this.paint();
    }
    stopWatching() {
        this.stopWatch?.();
        this.stopWatch = null;
    }
    nearLine(a) {
        if (!this.location)
            return null;
        const d = haversineKm(this.location, a);
        const inside = d <= a.radiusKm;
        return h('div', {
            class: `ew-near${inside ? ' ew-in' : ''}`,
            text: inside ? 'You are inside the affected area' : `${formatKm(d - a.radiusKm)} from the affected area`,
        });
    }
    locationBlock(full) {
        const box = h('div', { class: 'ew-where' });
        const loc = this.location;
        if (loc) {
            const who = loc.source === 'demo'
                ? `${loc.label} (demo location)`
                : `your location${loc.accuracyM ? `, accurate to about ${Math.round(loc.accuracyM)} m` : ''}`;
            box.append(h('div', {}, ['Distances shown from ', h('strong', { text: who }), '.']));
            box.append(h('div', { class: 'ew-actions', style: 'margin-top:6px' }, [button('Stop using location', 'ew-sm', () => this.stopLocation())]));
        }
        else if (full && this.canLocate) {
            box.append(h('div', { class: 'ew-actions' }, [button('Use my location', 'ew-sm', () => this.useDeviceLocation())]));
        }
        if (this.locationNote)
            box.append(h('div', { class: 'ew-help', text: this.locationNote }));
        if (full && !this.canLocate && !loc) {
            box.append(h('div', { class: 'ew-help', text: 'Live location is not available in Canopi tabs yet. Demo locations show how it works.' }));
        }
        if (full || this.locationNote) {
            box.append(h('div', { class: 'ew-gap', text: 'Try a demo location:' }), h('div', { class: 'ew-chips' }, DEMO_LOCATIONS.map((d) => {
                const on = loc?.source === 'demo' && loc.label === d.label;
                const b = h('button', { class: `ew-chipbtn${on ? ' ew-on' : ''}`, text: d.label });
                b.type = 'button';
                b.addEventListener('click', () => this.useDemoLocation(d));
                return b;
            })));
            if (full)
                box.append(h('div', { class: 'ew-help', text: 'Your location stays on this device and is not saved.' }));
        }
        return box;
    }
    // ---- screens -----------------------------------------------------------
    paint() {
        if (!this.container)
            return;
        const root = h('div', { class: 'ew-root' });
        root.append(h('div', { class: 'ew-head' }, [
            h('div', {}, [
                h('div', { class: 'ew-title', text: 'Early warning' }),
                h('div', { class: 'ew-count', text: this.summary() }),
            ]),
            h('span', { class: 'ew-tag', text: 'Demo data', title: 'Simulated alerts for the V1 prototype' }),
        ]));
        if (this.view.mode === 'detail') {
            const id = this.view.id;
            const alert = this.model.alerts.find((x) => x.id === id);
            if (alert)
                root.append(this.detail(alert));
            else
                this.view = { mode: 'list' };
        }
        if (this.view.mode === 'map')
            root.append(this.mapScreen());
        if (this.view.mode === 'list')
            root.append(...this.list());
        this.container.replaceChildren(root);
    }
    tabs() {
        const options = [
            { label: 'All', value: 'all' },
            { label: 'Kenya', value: 'KE' },
            { label: 'USA', value: 'US' },
        ];
        return h('div', { class: 'ew-tabs' }, options.map((o) => {
            const b = h('button', { class: `ew-tab${this.filter === o.value ? ' ew-on' : ''}`, text: o.label });
            b.type = 'button';
            b.addEventListener('click', () => {
                this.filter = o.value;
                this.fitIds = null;
                this.mapView = null;
                this.paint();
            });
            return b;
        }));
    }
    openMap(focus) {
        this.selectedId = focus ? focus.id : null;
        this.fitIds = focus ? [focus.id] : null;
        this.mapView = null;
        this.view = { mode: 'map' };
        this.paint();
    }
    list() {
        const rank = (a) => (this.statusOf(a) === 'resolved' ? -10 : 0) + SEVERITY_ORDER[a.severity];
        const toolbar = h('div', { class: 'ew-toolbar' }, [
            button('View map', '', () => this.openMap(null)),
            ...(this.location || !this.canLocate ? [] : [button('Use my location', '', () => this.useDeviceLocation())]),
        ]);
        const where = this.location || this.locationNote ? this.locationBlock(false) : null;
        const cards = this.visible()
            .sort((a, b) => rank(b) - rank(a))
            .map((a) => this.card(a));
        return [toolbar, ...(where ? [where] : []), this.tabs(), ...cards];
    }
    edge(a) {
        return `--ew-bar:var(--ew-${a.severity});--ew-bar-t:var(--ew-${a.severity}-t)`;
    }
    statusText(status) {
        return status.charAt(0).toUpperCase() + status.slice(1);
    }
    pin(a) {
        return {
            id: a.id,
            lat: a.lat,
            lon: a.lon,
            label: a.title,
            tone: this.statusOf(a) === 'resolved' ? 'resolved' : a.severity,
            radiusKm: a.radiusKm,
        };
    }
    card(a) {
        const status = this.statusOf(a);
        const safe = this.isSafe(a);
        const card = h('div', {
            class: `ew-card${status === 'resolved' ? ' ew-resolved' : ''}`,
            style: this.edge(a),
        });
        card.append(h('div', { class: 'ew-row' }, [
            h('span', { class: 'ew-sev', text: SEVERITY_LABEL[a.severity] }),
            h('span', { class: 'ew-status', text: this.statusText(status) }),
        ]), h('div', { class: 'ew-name', text: a.title }), h('div', { class: 'ew-loc' }, [a.location, h('span', { text: ` · ${a.country === 'KE' ? 'Kenya' : 'USA'}` })]));
        const near = this.nearLine(a);
        if (near)
            card.append(near);
        card.append(h('div', { class: 'ew-desc', text: a.summary }), h('div', {
            class: 'ew-meta',
            text: `${a.source.verified ? 'Verified by ' : ''}${a.source.shortName} (simulated) · ${timeAgo(a.updatedAt)}`,
        }));
        if (safe)
            card.append(h('div', { class: 'ew-note', text: 'You marked yourself safe' }));
        const actions = h('div', { class: 'ew-actions' });
        if (status !== 'resolved') {
            actions.append(button(safe ? 'Undo' : 'Mark safe', safe ? '' : 'ew-primary', () => void this.toggleSafe(a)));
        }
        actions.append(button('Details', '', () => {
            this.view = { mode: 'detail', id: a.id };
            this.paint();
        }));
        card.append(actions);
        return card;
    }
    mapScreen() {
        const wrap = h('div');
        const alerts = this.visible();
        const selected = alerts.find((a) => a.id === this.selectedId) ?? null;
        wrap.append(button('Back to all alerts', 'ew-link', () => {
            this.view = { mode: 'list' };
            this.paint();
        }), this.tabs(), createMap({
            height: 300,
            pins: alerts.map((a) => this.pin(a)),
            user: this.location,
            fitUser: Boolean(this.location) && (!this.fitIds || (selected !== null && this.location !== null && haversineKm(this.location, selected) <= 300)),
            fitIds: this.fitIds ?? undefined,
            selectedId: selected ? selected.id : null,
            view: this.mapView,
            label: 'Map of active alerts',
            onSelect: (id) => {
                this.selectedId = id;
                this.paint();
            },
            onView: (v) => {
                this.mapView = v;
            },
        }));
        if (selected) {
            const status = this.statusOf(selected);
            const card = h('div', { class: 'ew-card ew-gap', style: this.edge(selected) });
            card.append(h('div', { class: 'ew-row' }, [
                h('span', { class: 'ew-sev', text: SEVERITY_LABEL[selected.severity] }),
                h('span', { class: 'ew-status', text: this.statusText(status) }),
            ]), h('div', { class: 'ew-name', text: selected.title }), h('div', { class: 'ew-loc', text: selected.location }));
            const near = this.nearLine(selected);
            if (near)
                card.append(near);
            card.append(h('div', { class: 'ew-actions' }, [
                button('Details', 'ew-primary', () => {
                    this.view = { mode: 'detail', id: selected.id };
                    this.paint();
                }),
            ]));
            wrap.append(card);
        }
        wrap.append(this.locationBlock(true), this.nearbySection(alerts));
        return wrap;
    }
    nearbySection(alerts) {
        const sec = h('div', {}, [h('div', { class: 'ew-h', text: 'Alerts near you' })]);
        if (!this.location) {
            sec.append(h('div', { class: 'ew-help', text: 'Turn on your location, or try a demo location, to see which alerts are close to you.' }));
            return sec;
        }
        const chips = h('div', { class: 'ew-chips' }, RADIUS_OPTIONS.map((o) => {
            const b = h('button', { class: `ew-chipbtn${this.radiusKm === o.km ? ' ew-on' : ''}`, text: o.label });
            b.type = 'button';
            b.addEventListener('click', () => {
                this.radiusKm = o.km;
                this.paint();
            });
            return b;
        }));
        sec.append(chips);
        const found = nearbyAlerts(alerts, this.location, this.radiusKm);
        const limit = this.radiusKm === null ? 'any distance' : `${this.radiusKm} km`;
        sec.append(h('div', {
            class: 'ew-help ew-gap',
            text: found.length === 0 ? `No alerts within ${limit} of you. Try a wider distance.` : `${found.length} alert${found.length === 1 ? '' : 's'} within ${limit}, nearest first.`,
        }));
        for (const n of found) {
            const a = n.alert;
            const row = h('button', { class: 'ew-item', style: this.edge(a) }, [
                h('div', { class: 'ew-row' }, [
                    h('span', { class: 'ew-sev', text: SEVERITY_LABEL[a.severity] }),
                    h('span', { class: 'ew-small', text: n.inside ? 'Inside area' : formatKm(n.distanceKm) }),
                ]),
                h('div', { class: 'ew-name', text: a.title }),
                h('div', { class: 'ew-small', text: `${a.location} · ${n.inside ? 'You are inside the affected area' : `${formatKm(n.distanceKm)} from the affected area`}` }),
            ]);
            row.type = 'button';
            row.addEventListener('click', () => {
                this.selectedId = a.id;
                this.fitIds = [a.id];
                this.mapView = null;
                this.paint();
            });
            sec.append(row);
        }
        return sec;
    }
    detail(a) {
        const status = this.statusOf(a);
        const safe = this.isSafe(a);
        const wrap = h('div');
        const kv = (k, v) => h('div', { class: 'ew-kv' }, [h('span', { text: k }), h('span', { text: v })]);
        const head = h('div', {
            class: `ew-card${status === 'resolved' ? ' ew-resolved' : ''}`,
            style: this.edge(a),
        });
        head.append(h('div', { class: 'ew-row' }, [
            h('span', { class: 'ew-sev', text: SEVERITY_LABEL[a.severity] }),
            h('span', { class: 'ew-status', text: this.statusText(status) }),
        ]), h('div', { class: 'ew-name', text: a.title }), h('div', { class: 'ew-loc', text: `${a.location}, ${a.countryName}` }));
        const near = this.nearLine(a);
        if (near)
            head.append(near);
        head.append(h('div', { class: 'ew-desc', text: a.summary }));
        const userNear = this.location && haversineKm(this.location, a) <= 300 ? this.location : null;
        const mapBlock = h('div', {}, [
            h('div', { class: 'ew-h', text: 'Location' }),
            createMap({
                height: 190,
                pins: [this.pin(a)],
                user: userNear,
                fitUser: Boolean(userNear),
                selectedId: a.id,
                label: `Map showing the area of the ${a.title}`,
            }),
            h('div', { class: 'ew-help', text: `Affected area: about ${a.radiusKm} km around ${a.location}. Positions are approximate.` }),
            h('div', { class: 'ew-actions', style: 'margin-top:8px' }, [
                button('View on full map', '', () => this.openMap(a)),
                ...(this.location
                    ? [button('Stop using location', '', () => this.stopLocation())]
                    : this.canLocate
                        ? [button('Use my location', '', () => this.useDeviceLocation())]
                        : []),
            ]),
        ]);
        if (this.locationNote)
            mapBlock.append(this.locationBlock(false));
        wrap.append(button('Back to all alerts', 'ew-link', () => {
            this.view = { mode: 'list' };
            this.paint();
        }), head, mapBlock, h('div', { class: 'ew-h', text: 'Where this comes from' }), h('div', {}, [
            h('div', {}, [
                h('span', { class: 'ew-ok', text: a.source.verified ? 'Verified' : 'Not verified' }),
                ` by ${a.source.name} (simulated)`,
            ]),
            kv('Source ID', a.source.sourceId),
            kv('Provenance score', `${a.source.provenanceScore} out of 100`),
            kv('Issued', clock(a.issuedAt, a.timeZone)),
            kv('Last updated', clock(a.updatedAt, a.timeZone)),
            kv('Status', this.statusText(status)),
            h('div', {
                class: 'ew-help',
                text: 'The provenance score shows how well this alert can be traced back to the agency that issued it.',
            }),
        ]), h('div', { class: 'ew-h', text: 'What to do' }), h('ul', { class: 'ew-list' }, a.recommendedActions.map((t) => h('li', { text: t }))));
        if (safe)
            wrap.append(h('div', { class: 'ew-note', text: 'You marked yourself safe' }));
        const actions = h('div', { class: 'ew-actions' });
        if (status !== 'resolved') {
            actions.append(button(safe ? 'Undo' : 'Mark safe', safe ? '' : 'ew-primary', () => void this.toggleSafe(a)));
        }
        else {
            actions.append(h('span', { class: 'ew-status', text: 'This alert has been resolved.' }));
        }
        wrap.append(actions);
        wrap.append(h('div', { class: 'ew-demo-ctl' }, [
            h('div', { text: 'Demo only: move this alert to its next status.' }),
            h('div', { class: 'ew-actions' }, [button(`Next status (now ${status})`, '', () => void this.advanceStatus(a))]),
        ]));
        return wrap;
    }
}
export const earlyWarningRenderer = new EarlyWarningRenderer();
