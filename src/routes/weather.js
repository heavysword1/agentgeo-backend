const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 1800 });
const { geocodeLocation } = require('./geocode');

const WMO_CODES = {
  0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Fog', 48: 'Icy fog',
  51: 'Light drizzle', 53: 'Moderate drizzle', 55: 'Dense drizzle',
  61: 'Slight rain', 63: 'Moderate rain', 65: 'Heavy rain',
  71: 'Slight snow', 73: 'Moderate snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Rain showers', 81: 'Moderate rain showers', 82: 'Violent rain showers',
  85: 'Slight snow showers', 86: 'Heavy snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm with slight hail', 99: 'Thunderstorm with heavy hail'
};

function cToF(c) { return Math.round((c * 9/5 + 32) * 10) / 10; }
function kmhToMph(k) { return Math.round(k * 0.621371 * 10) / 10; }

router.get('/', async (req, res) => {
  try {
    let { lat, lon, location, days = 3, units = 'metric' } = req.query;
    days = Math.min(Math.max(parseInt(days) || 3, 1), 7);

    if (location && (!lat || !lon)) {
      const geo = await geocodeLocation(location);
      lat = geo.lat;
      lon = geo.lon;
    }

    lat = parseFloat(lat) || 40.7128;
    lon = parseFloat(lon) || -74.0060;

    const cacheKey = `weather:${lat}:${lon}:${days}:${units}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const { data } = await axios.get('https://api.open-meteo.com/v1/forecast', {
      params: {
        latitude: lat, longitude: lon,
        current: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,wind_speed_10m,wind_direction_10m,weather_code',
        daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max',
        timezone: 'auto',
        forecast_days: days
      },
      timeout: 10000
    });

    const c = data.current;
    const d = data.daily;
    const imperial = units === 'imperial';

    const current = {
      temp_c: c.temperature_2m,
      feels_like_c: c.apparent_temperature,
      humidity: c.relative_humidity_2m,
      wind_kmh: c.wind_speed_10m,
      wind_direction: c.wind_direction_10m,
      precipitation_mm: c.precipitation,
      condition: WMO_CODES[c.weather_code] || `WMO ${c.weather_code}`
    };
    if (imperial) {
      current.temp_f = cToF(c.temperature_2m);
      current.feels_like_f = cToF(c.apparent_temperature);
      current.wind_mph = kmhToMph(c.wind_speed_10m);
    }

    const forecast = (d.time || []).map((date, i) => {
      const entry = {
        date,
        max_c: d.temperature_2m_max[i],
        min_c: d.temperature_2m_min[i],
        rain_mm: d.precipitation_sum[i],
        wind_max_kmh: d.wind_speed_10m_max[i],
        condition: WMO_CODES[d.weather_code_max?.[i]] || null
      };
      if (imperial) {
        entry.max_f = cToF(d.temperature_2m_max[i]);
        entry.min_f = cToF(d.temperature_2m_min[i]);
        entry.wind_max_mph = kmhToMph(d.wind_speed_10m_max[i]);
      }
      return entry;
    });

    const result = {
      success: true,
      location: { lat, lon, timezone: data.timezone },
      current,
      forecast,
      source: 'Open-Meteo (CC BY 4.0)'
    };

    cache.set(cacheKey, result);
    res.json(result);

  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
