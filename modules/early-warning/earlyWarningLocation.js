/**
 * Early Warning location helpers.
 *
 * The user's position is only used on this device, held in memory, and never
 * saved or sent anywhere by this module.
 */
/** Fixed positions so the demo works without any permission. */
export const DEMO_LOCATIONS = [
    { lat: -1.2864, lon: 36.8172, source: 'demo', label: 'Nairobi' },
    { lat: 34.0522, lon: -118.2437, source: 'demo', label: 'Los Angeles' },
    { lat: 25.7617, lon: -80.1918, source: 'demo', label: 'Miami' },
];
const EARTH_RADIUS_KM = 6371;
const rad = (deg) => (deg * Math.PI) / 180;
export function haversineKm(a, b) {
    const dLat = rad(b.lat - a.lat);
    const dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function formatKm(km) {
    if (km < 1)
        return 'under 1 km';
    if (km < 10)
        return `${km.toFixed(1)} km`;
    return `${Math.round(km).toLocaleString('en-US')} km`;
}
/** Alerts within `maxKm` of the user (null means any distance), nearest first. */
export function nearbyAlerts(alerts, where, maxKm) {
    return alerts
        .map((alert) => {
        const toCentre = haversineKm(where, alert);
        return { alert, distanceKm: Math.max(0, toCentre - alert.radiusKm), inside: toCentre <= alert.radiusKm };
    })
        .filter((n) => maxKm === null || n.distanceKm <= maxKm)
        .sort((a, b) => a.distanceKm - b.distanceKm);
}
/** Follows the user's position. Returns a function that stops watching. */
export function watchLocation(onFix, onProblem) {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
        onProblem('unsupported');
        return () => undefined;
    }
    const id = navigator.geolocation.watchPosition((pos) => onFix({
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        accuracyM: pos.coords.accuracy,
        source: 'device',
        label: 'Your location',
    }), (err) => onProblem(err.code === 1 ? 'denied' : err.code === 3 ? 'timeout' : 'unavailable'), { enableHighAccuracy: false, maximumAge: 15000, timeout: 20000 });
    return () => navigator.geolocation.clearWatch(id);
}
export function problemText(p) {
    switch (p) {
        case 'denied':
            return 'Location access is blocked for this extension. Allow it, or try a demo location below.';
        case 'timeout':
            return 'Finding your location took too long. Try again, or use a demo location.';
        case 'unsupported':
            return 'This browser cannot share your location here. Try a demo location.';
        default:
            return 'Your location could not be found right now. Try again, or use a demo location.';
    }
}
/**
 * Can this frame read the device position? A sandboxed Canopi tab has no geolocation unless the
 * host allows it, so the interface hides the button instead of showing one that always fails.
 */
export function deviceLocationAvailable() {
    try {
        const doc = document;
        const policy = doc.permissionsPolicy ?? doc.featurePolicy;
        if (policy)
            return policy.allowsFeature('geolocation');
    }
    catch {
        /* fall through */
    }
    return typeof navigator !== 'undefined' && Boolean(navigator.geolocation);
}
