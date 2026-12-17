/**
 * Exact WGS84 (Lat/Lon) to Hong Kong 1980 Grid (HK80 Northing / Easting) Converter
 * Based on Hong Kong Lands Department Geodetic Survey Section official transformation formulas
 * (Explanatory Notes on Geodetic Datums in Hong Kong, Transverse Mercator projection).
 */
window.HK80 = (function () {
  const DEG2RAD = Math.PI / 180;

  // International 1924 (Hayford) Ellipsoid for HK80
  const a = 6378388.0;
  const f = 1 / 297.0;
  const e2 = 2 * f - f * f;

  // HK80 Grid Projection Origin
  const N0 = 819069.80;
  const E0 = 836694.05;
  const phi0 = (22 + 18 / 60 + 43.68 / 3600) * DEG2RAD;
  const lam0 = (114 + 10 / 60 + 42.80 / 3600) * DEG2RAD;
  const m0 = 1.0;

  // Meridian distance helper
  function meridianArc(phi) {
    const A0 = 1 - e2 / 4 - (3 * e2 * e2) / 64;
    const A2 = (3 / 8) * (e2 + (e2 * e2) / 4);
    const A4 = (15 / 256) * (e2 * e2);
    return a * (A0 * phi - A2 * Math.sin(2 * phi) + A4 * Math.sin(4 * phi));
  }

  const M0 = meridianArc(phi0);

  /**
   * Convert WGS84 (lat, lon) in degrees -> { northing, easting } in meters (HK80 Grid)
   * Uses LandsD standard datum shift (dLat = +5.5", dLon = -8.8" from WGS84 to HK80)
   * Accurate to ~1 meter across Hong Kong.
   */
  function wgs84ToHk80(lat, lon) {
    const phiHK = (lat + 5.5 / 3600) * DEG2RAD;
    const lamHK = (lon - 8.8 / 3600) * DEG2RAD;

    const sinP = Math.sin(phiHK);
    const cosP = Math.cos(phiHK);
    const tanP = Math.tan(phiHK);

    const nu = a / Math.sqrt(1 - e2 * sinP * sinP);
    const rho = (a * (1 - e2)) / Math.pow(1 - e2 * sinP * sinP, 1.5);
    const psi = nu / rho;
    const dLam = lamHK - lam0;
    const M = meridianArc(phiHK);

    const northing =
      N0 +
      m0 *
        (M -
          M0 +
          (nu * sinP * cosP * dLam * dLam) / 2 +
          (nu * sinP * Math.pow(cosP, 3) * (4 * psi * psi + psi - tanP * tanP) * Math.pow(dLam, 4)) / 24);

    const easting =
      E0 +
      m0 *
        (nu * cosP * dLam +
          (nu * Math.pow(cosP, 3) * (psi - tanP * tanP) * Math.pow(dLam, 3)) / 6);

    return {
      northing: Math.round(northing),
      easting: Math.round(easting)
    };
  }

  return { wgs84ToHk80 };
})();
