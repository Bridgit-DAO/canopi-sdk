/**
 * Early Warning: data model, mock feed and persistence.
 *
 * V1 uses a MOCK feed (all alerts below are simulated for demonstration).
 * `getAlerts()` is the only function the UI calls, so V2 can swap in NOAA /
 * USGS / OpenWeather / KMD feeds here without touching the renderer.
 *
 * All storage keys are namespaced `earlywarning:` so they cannot collide with
 * any other Canopi feature.
 */
export const SEVERITY_ORDER = {
    critical: 4,
    high: 3,
    medium: 2,
    low: 1,
};
const STATUS_CYCLE = ['active', 'updated', 'resolved'];
const minutesAgo = (m) => Date.now() - m * 60000;
function buildMockAlerts() {
    return [
        {
            id: 'ew-001',
            type: 'flood',
            title: 'Flood Warning',
            severity: 'critical',
            location: 'Nairobi County',
            country: 'KE',
            countryName: 'Kenya',
            timeZone: 'Africa/Nairobi',
            lat: -1.2864,
            lon: 36.8172,
            radiusKm: 15,
            summary: 'River levels rising rapidly in low-lying areas. Heavy rainfall may cause rapid flooding.',
            recommendedActions: [
                'Move away from flood-prone areas',
                'Avoid driving through flooded roads',
                'Keep emergency contacts accessible',
            ],
            source: {
                name: 'Kenya Meteorological Department',
                shortName: 'KMD',
                sourceId: 'KMD-ALERT-2026-044',
                provenanceScore: 92,
                verified: true,
            },
            issuedAt: minutesAgo(30),
            updatedAt: minutesAgo(12),
            status: 'active',
        },
        {
            id: 'ew-002',
            type: 'wildfire',
            title: 'Wildfire Alert',
            severity: 'high',
            location: 'Laikipia',
            country: 'KE',
            countryName: 'Kenya',
            timeZone: 'Africa/Nairobi',
            lat: 0.3,
            lon: 36.85,
            radiusKm: 45,
            summary: 'Dry vegetation and strong winds are increasing fire risk across the county.',
            recommendedActions: [
                'Avoid open flames and burning',
                'Prepare to evacuate if instructed',
                'Report smoke to local authorities',
            ],
            source: {
                name: 'National Disaster Operations Centre',
                shortName: 'NDOC',
                sourceId: 'NDOC-ALERT-2026-017',
                provenanceScore: 88,
                verified: true,
            },
            issuedAt: minutesAgo(48),
            updatedAt: minutesAgo(34),
            status: 'active',
        },
        {
            id: 'ew-003',
            type: 'rainfall',
            title: 'Extreme Rainfall',
            severity: 'medium',
            location: 'Kisumu County',
            country: 'KE',
            countryName: 'Kenya',
            timeZone: 'Africa/Nairobi',
            lat: -0.1,
            lon: 34.75,
            radiusKm: 30,
            summary: 'Sustained heavy rain expected over the next 24 hours. Monitor local conditions.',
            recommendedActions: [
                'Monitor official updates',
                'Avoid unnecessary travel at night',
                'Clear drains around your home',
            ],
            source: {
                name: 'Kenya Meteorological Department',
                shortName: 'KMD',
                sourceId: 'KMD-ALERT-2026-046',
                provenanceScore: 90,
                verified: true,
            },
            issuedAt: minutesAgo(95),
            updatedAt: minutesAgo(70),
            status: 'updated',
        },
        {
            id: 'ew-004',
            type: 'drought',
            title: 'Drought Advisory',
            severity: 'low',
            location: 'Turkana County',
            country: 'KE',
            countryName: 'Kenya',
            timeZone: 'Africa/Nairobi',
            lat: 3.12,
            lon: 35.6,
            radiusKm: 80,
            summary: 'Below-average rainfall continues. Awareness advisory for water and livestock planning.',
            recommendedActions: ['Conserve water', 'Check county water-point updates'],
            source: {
                name: 'National Drought Management Authority',
                shortName: 'NDMA',
                sourceId: 'NDMA-ADV-2026-009',
                provenanceScore: 85,
                verified: true,
            },
            issuedAt: minutesAgo(300),
            updatedAt: minutesAgo(240),
            status: 'active',
        },
        {
            id: 'ew-005',
            type: 'wildfire',
            title: 'Wildfire Alert',
            severity: 'high',
            location: 'Los Angeles County, California',
            country: 'US',
            countryName: 'United States',
            timeZone: 'America/Los_Angeles',
            lat: 34.19,
            lon: -118.13,
            radiusKm: 25,
            summary: 'Strong winds and low humidity are creating extreme fire danger across the foothills.',
            recommendedActions: [
                'Prepare an evacuation bag and plan your route',
                'Avoid outdoor burning and open flames',
                'Sign up for county emergency notifications',
            ],
            source: {
                name: 'National Weather Service',
                shortName: 'NWS',
                sourceId: 'NWS-ALERT-2026-310',
                provenanceScore: 95,
                verified: true,
            },
            issuedAt: minutesAgo(40),
            updatedAt: minutesAgo(18),
            status: 'active',
        },
        {
            id: 'ew-006',
            type: 'hurricane',
            title: 'Hurricane Warning',
            severity: 'critical',
            location: 'Miami-Dade County, Florida',
            country: 'US',
            countryName: 'United States',
            timeZone: 'America/New_York',
            lat: 25.76,
            lon: -80.19,
            radiusKm: 60,
            summary: 'Hurricane conditions are expected within 36 hours. Follow instructions from local officials.',
            recommendedActions: [
                'Check your evacuation zone',
                'Secure outdoor items and protect windows',
                'Fuel your vehicle and gather supplies',
            ],
            source: {
                name: 'National Weather Service',
                shortName: 'NWS',
                sourceId: 'NWS-ALERT-2026-312',
                provenanceScore: 96,
                verified: true,
            },
            issuedAt: minutesAgo(65),
            updatedAt: minutesAgo(22),
            status: 'updated',
        },
    ];
}
/** The single data entry point for the UI. Replace the body for live feeds (V2). */
export async function getAlerts() {
    return buildMockAlerts();
}
export function nextStatus(current) {
    const i = STATUS_CYCLE.indexOf(current);
    return STATUS_CYCLE[(i + 1) % STATUS_CYCLE.length] ?? 'active';
}
let store = null;
const memory = new Map();
export function configureStorage(next) {
    store = next;
}
const ACK_KEY = 'earlywarning:acknowledged';
const STATUS_KEY = 'earlywarning:status-overrides';
async function readMap(key) {
    try {
        const value = store ? await store.get(key) : memory.get(key);
        return value && typeof value === 'object' ? value : {};
    }
    catch {
        return {};
    }
}
async function writeMap(key, value) {
    try {
        if (store)
            await store.set(key, value);
        else
            memory.set(key, value);
    }
    catch {
        /* storage is best effort */
    }
}
export const loadAcknowledged = () => readMap(ACK_KEY);
export const saveAcknowledged = (m) => writeMap(ACK_KEY, m);
export const loadStatusOverrides = () => readMap(STATUS_KEY);
export const saveStatusOverrides = (m) => writeMap(STATUS_KEY, m);
