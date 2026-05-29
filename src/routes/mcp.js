const express = require('express');
const axios = require('axios');
const router = express.Router();

const { geocodeLocation } = require('./geocode');

const NOMINATIM_UA = 'AgentGeo/1.0 (contact@memoryapi.org)';

const TOOLS = [
  {
    name: 'geocode_address',
    description: 'Forward or reverse geocoding using OpenStreetMap Nominatim. Forward: convert an address to lat/lon. Reverse: convert lat/lon to an address.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Address or place name to forward geocode' },
        lat: { type: 'number', description: 'Latitude for reverse geocoding' },
        lon: { type: 'number', description: 'Longitude for reverse geocoding' },
        limit: { type: 'number', description: 'Number of results (max 5)', default: 3 }
      }
    }
  },
  {
    name: 'get_weather',
    description: 'Current weather and multi-day forecast for any location. Provide coordinates or a city name.',
    inputSchema: {
      type: 'object',
      properties: {
        lat: { type: 'number', description: 'Latitude' },
        lon: { type: 'number', description: 'Longitude' },
        location: { type: 'string', description: 'City name (geocoded automatically)' },
        days: { type: 'number', description: 'Forecast days (1-7, default 3)', default: 3 },
        units: { type: 'string', description: 'metric or imperial', default: 'metric' }
      }
    }
  },
  {
    name: 'get_timezone',
    description: 'Get timezone and country information by coordinates, country code/name, or IP address.',
    inputSchema: {
      type: 'object',
      properties: {
        lat: { type: 'number', description: 'Latitude' },
        lon: { type: 'number', description: 'Longitude' },
        country: { type: 'string', description: 'ISO country code (US, DE) or country name' },
        ip: { type: 'string', description: 'IP address for timezone lookup' }
      }
    }
  }
];

async function executeTool(name, args) {
  switch (name) {
    case 'geocode_address': {
      const { q, lat, lon, limit = 3 } = args;
      if (lat != null && lon != null) {
        const { data } = await axios.get('https://nominatim.openstreetmap.org/reverse', {
          params: { lat, lon, format: 'json', addressdetails: 1 },
          headers: { 'User-Agent': NOMINATIM_UA }, timeout: 10000
        });
        return { success: true, type: 'reverse', count: data.display_name ? 1 : 0,
          results: data.display_name ? [{ display_name: data.display_name, lat: data.lat, lon: data.lon, type: data.type, importance: data.importance || null, address: mapAddr(data.address) }] : [],
          attribution: '© OpenStreetMap contributors', source: 'Nominatim / OpenStreetMap' };
      } else {
        const query = q || 'Times Square, New York';
        const maxLimit = Math.min(parseInt(limit) || 3, 5);
        const { data } = await axios.get('https://nominatim.openstreetmap.org/search', {
          params: { q: query, format: 'json', limit: maxLimit, addressdetails: 1 },
          headers: { 'User-Agent': NOMINATIM_UA }, timeout: 10000
        });
        return { success: true, type: 'forward', count: data.length,
          results: data.map(r => ({ display_name: r.display_name, lat: r.lat, lon: r.lon, type: r.type, importance: r.importance, address: mapAddr(r.address) })),
          attribution: '© OpenStreetMap contributors', source: 'Nominatim / OpenStreetMap' };
      }
    }

    case 'get_weather': {
      let { lat, lon, location, days = 3, units = 'metric' } = args;
      days = Math.min(Math.max(parseInt(days) || 3, 1), 7);
      if (location && (lat == null || lon == null)) {
        const geo = await geocodeLocation(location);
        lat = geo.lat; lon = geo.lon;
      }
      lat = parseFloat(lat) || 40.7128;
      lon = parseFloat(lon) || -74.0060;

      const WMO = { 0:'Clear sky',1:'Mainly clear',2:'Partly cloudy',3:'Overcast',45:'Fog',48:'Icy fog',51:'Light drizzle',53:'Moderate drizzle',55:'Dense drizzle',61:'Slight rain',63:'Moderate rain',65:'Heavy rain',71:'Slight snow',73:'Moderate snow',75:'Heavy snow',77:'Snow grains',80:'Rain showers',81:'Moderate rain showers',82:'Violent rain showers',85:'Slight snow showers',86:'Heavy snow showers',95:'Thunderstorm',96:'Thunderstorm with slight hail',99:'Thunderstorm with heavy hail' };
      const { data } = await axios.get('https://api.open-meteo.com/v1/forecast', {
        params: { latitude: lat, longitude: lon, current: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,wind_speed_10m,wind_direction_10m,weather_code', daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max', timezone: 'auto', forecast_days: days },
        timeout: 10000
      });
      const c = data.current; const d = data.daily;
      return { success: true,
        location: { lat, lon, timezone: data.timezone },
        current: { temp_c: c.temperature_2m, feels_like_c: c.apparent_temperature, humidity: c.relative_humidity_2m, wind_kmh: c.wind_speed_10m, condition: WMO[c.weather_code] || `WMO ${c.weather_code}` },
        forecast: (d.time||[]).map((date, i) => ({ date, max_c: d.temperature_2m_max[i], min_c: d.temperature_2m_min[i], rain_mm: d.precipitation_sum[i], wind_max_kmh: d.wind_speed_10m_max[i] })),
        source: 'Open-Meteo (CC BY 4.0)' };
    }

    case 'get_timezone': {
      const { lat, lon, country, ip } = args;
      if (ip) {
        const { data } = await axios.get(`http://ip-api.com/json/${ip}`, { params: { fields: 'country,countryCode,region,regionName,city,lat,lon,timezone,isp' }, timeout: 10000 });
        return { success: true, ip, timezone: data.timezone, utc_offset: null, location: { city: data.city, region: data.regionName, country: data.country, country_code: data.countryCode, lat: data.lat, lon: data.lon }, isp: data.isp, source: 'ip-api.com' };
      }
      if (country && lat == null && lon == null) {
        const endpoint = (country.length === 2 || country.length === 3) ? `https://restcountries.com/v3.1/alpha/${encodeURIComponent(country)}` : `https://restcountries.com/v3.1/name/${encodeURIComponent(country)}`;
        const { data } = await axios.get(endpoint, { timeout: 10000 });
        const cc = Array.isArray(data) ? data[0] : data;
        return { success: true, timezone: (cc.timezones||[])[0] || null, utc_offset: (cc.timezones||[])[0]?.replace('UTC','') || null, country: { name: cc.name?.common, code: cc.cca2, capital: cc.capital?.[0], currency: cc.currencies ? Object.entries(cc.currencies).map(([k,v])=>`${v.name} (${k})`).join(', ') : null, languages: cc.languages ? Object.values(cc.languages).join(', ') : null }, source: 'restcountries.com' };
      }
      const latitude = parseFloat(lat) || 40.7128;
      const longitude = parseFloat(lon) || -74.0060;
      const { data } = await axios.get('https://api.open-meteo.com/v1/forecast', { params: { latitude, longitude, timezone: 'auto', current: 'temperature_2m', forecast_days: 0 }, timeout: 10000 });
      const utcOff = data.utc_offset_seconds != null ? `${data.utc_offset_seconds >= 0 ? '+' : ''}${Math.round(data.utc_offset_seconds/3600)}:${String(Math.abs(Math.round((data.utc_offset_seconds%3600)/60))).padStart(2,'0')}` : null;
      return { success: true, timezone: data.timezone, utc_offset: utcOff, utc_offset_seconds: data.utc_offset_seconds, country: null, source: 'Open-Meteo' };
    }

    default: throw new Error(`Unknown tool: ${name}`);
  }
}

function mapAddr(addr = {}) {
  return { house_number: addr.house_number || null, road: addr.road || addr.pedestrian || null, city: addr.city || addr.town || addr.village || null, state: addr.state || null, country: addr.country || null, postcode: addr.postcode || null };
}

router.get('/', (req, res) => {
  res.json({ name: 'AgentGeo', version: '1.0.0', transport: 'http', protocol: 'mcp', tools: TOOLS.map(t => t.name) });
});

router.post('/', async (req, res) => {
  const { method, params, id } = req.body;
  try {
    let result;
    switch (method) {
      case 'initialize':
        result = { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'AgentGeo', version: '1.0.0' } };
        break;
      case 'tools/list':
        result = { tools: TOOLS };
        break;
      case 'tools/call': {
        const { name, arguments: args = {} } = params;
        const toolResult = await executeTool(name, args);
        result = { content: [{ type: 'text', text: JSON.stringify(toolResult, null, 2) }] };
        break;
      }
      default:
        return res.json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } });
    }
    res.json({ jsonrpc: '2.0', id, result });
  } catch (err) {
    res.json({ jsonrpc: '2.0', id, error: { code: -32000, message: err.message } });
  }
});

module.exports = router;
