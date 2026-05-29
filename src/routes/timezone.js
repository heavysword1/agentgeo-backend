const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 86400 });

router.get('/', async (req, res) => {
  try {
    const { lat, lon, country, ip } = req.query;

    // IP lookup
    if (ip) {
      const cacheKey = `ip:${ip}`;
      const cached = cache.get(cacheKey);
      if (cached) return res.json(cached);

      const { data } = await axios.get(`http://ip-api.com/json/${ip}`, {
        params: { fields: 'country,countryCode,region,regionName,city,lat,lon,timezone,isp' },
        timeout: 10000
      });

      const result = {
        success: true,
        ip,
        timezone: data.timezone,
        utc_offset: null,
        location: { city: data.city, region: data.regionName, country: data.country, country_code: data.countryCode, lat: data.lat, lon: data.lon },
        isp: data.isp,
        source: 'ip-api.com'
      };
      cache.set(cacheKey, result);
      return res.json(result);
    }

    // Country info
    if (country && !lat && !lon) {
      const cacheKey = `country:${country}`;
      const cached = cache.get(cacheKey);
      if (cached) return res.json(cached);

      const endpoint = country.length === 2 || country.length === 3
        ? `https://restcountries.com/v3.1/alpha/${encodeURIComponent(country)}`
        : `https://restcountries.com/v3.1/name/${encodeURIComponent(country)}`;

      const { data } = await axios.get(endpoint, { timeout: 10000 });
      const c = Array.isArray(data) ? data[0] : data;

      const currencies = c.currencies ? Object.entries(c.currencies).map(([code, v]) => `${v.name} (${code})`).join(', ') : null;
      const languages = c.languages ? Object.values(c.languages).join(', ') : null;
      const capital = c.capital ? c.capital[0] : null;
      const timezones = c.timezones || [];

      const result = {
        success: true,
        timezone: timezones[0] || null,
        utc_offset: timezones[0] ? timezones[0].replace('UTC', '') : null,
        country: {
          name: c.name?.common || c.name?.official,
          official_name: c.name?.official,
          code: c.cca2,
          code3: c.cca3,
          capital,
          currency: currencies,
          languages,
          population: c.population,
          region: c.region,
          subregion: c.subregion,
          timezones
        },
        source: 'restcountries.com'
      };
      cache.set(cacheKey, result);
      return res.json(result);
    }

    // Lat/lon timezone lookup via Open-Meteo
    const latitude = parseFloat(lat) || 40.7128;
    const longitude = parseFloat(lon) || -74.0060;
    const cacheKey = `tz:${latitude}:${longitude}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const { data } = await axios.get('https://api.open-meteo.com/v1/forecast', {
      params: { latitude, longitude, timezone: 'auto', current: 'temperature_2m', forecast_days: 0 },
      timeout: 10000
    });

    const tz = data.timezone || null;
    const utcOffset = data.utc_offset_seconds != null ? `${data.utc_offset_seconds >= 0 ? '+' : ''}${Math.round(data.utc_offset_seconds / 3600)}:${String(Math.abs(Math.round((data.utc_offset_seconds % 3600) / 60))).padStart(2, '0')}` : null;

    // Try to get country info from Open-Meteo timezone abbrev
    const result = {
      success: true,
      timezone: tz,
      utc_offset: utcOffset,
      utc_offset_seconds: data.utc_offset_seconds,
      country: null,
      source: 'Open-Meteo'
    };

    // Optionally enrich with country if country param also provided
    if (country) {
      try {
        const endpoint = country.length <= 3
          ? `https://restcountries.com/v3.1/alpha/${encodeURIComponent(country)}`
          : `https://restcountries.com/v3.1/name/${encodeURIComponent(country)}`;
        const { data: cData } = await axios.get(endpoint, { timeout: 8000 });
        const c = Array.isArray(cData) ? cData[0] : cData;
        result.country = {
          name: c.name?.common,
          code: c.cca2,
          capital: c.capital?.[0],
          currency: c.currencies ? Object.entries(c.currencies).map(([code, v]) => `${v.name} (${code})`).join(', ') : null,
          languages: c.languages ? Object.values(c.languages).join(', ') : null
        };
      } catch (_) {}
    }

    cache.set(cacheKey, result);
    res.json(result);

  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
