const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 86400 });

const NOMINATIM_UA = 'AgentGeo/1.0 (contact@memoryapi.org)';
const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org';

function mapAddress(addr = {}) {
  return {
    house_number: addr.house_number || null,
    road: addr.road || addr.pedestrian || addr.path || null,
    city: addr.city || addr.town || addr.village || addr.municipality || null,
    state: addr.state || null,
    country: addr.country || null,
    postcode: addr.postcode || null
  };
}

router.get('/', async (req, res) => {
  try {
    const { q, lat, lon, limit = 3, type } = req.query;
    const isReverse = (lat && lon) || type === 'reverse';

    if (isReverse) {
      const latitude = parseFloat(lat) || 40.7128;
      const longitude = parseFloat(lon) || -74.0060;
      const cacheKey = `rev:${latitude}:${longitude}`;
      const cached = cache.get(cacheKey);
      if (cached) return res.json(cached);

      const { data } = await axios.get(`${NOMINATIM_BASE}/reverse`, {
        params: { lat: latitude, lon: longitude, format: 'json', addressdetails: 1 },
        headers: { 'User-Agent': NOMINATIM_UA },
        timeout: 10000
      });

      const result = {
        success: true,
        type: 'reverse',
        count: data.display_name ? 1 : 0,
        results: data.display_name ? [{
          display_name: data.display_name,
          lat: data.lat,
          lon: data.lon,
          type: data.type,
          importance: data.importance || null,
          address: mapAddress(data.address)
        }] : [],
        attribution: '© OpenStreetMap contributors',
        source: 'Nominatim / OpenStreetMap'
      };
      cache.set(cacheKey, result);
      return res.json(result);

    } else {
      const query = q || 'Times Square, New York';
      const maxLimit = Math.min(parseInt(limit) || 3, 5);
      const cacheKey = `fwd:${query}:${maxLimit}`;
      const cached = cache.get(cacheKey);
      if (cached) return res.json(cached);

      const { data } = await axios.get(`${NOMINATIM_BASE}/search`, {
        params: { q: query, format: 'json', limit: maxLimit, addressdetails: 1 },
        headers: { 'User-Agent': NOMINATIM_UA },
        timeout: 10000
      });

      const result = {
        success: true,
        type: 'forward',
        count: data.length,
        results: data.map(r => ({
          display_name: r.display_name,
          lat: r.lat,
          lon: r.lon,
          type: r.type,
          importance: r.importance,
          address: mapAddress(r.address)
        })),
        attribution: '© OpenStreetMap contributors',
        source: 'Nominatim / OpenStreetMap'
      };
      cache.set(cacheKey, result);
      return res.json(result);
    }

  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
module.exports.geocodeLocation = async function(query) {
  const { data } = await axios.get(`${NOMINATIM_BASE}/search`, {
    params: { q: query, format: 'json', limit: 1, addressdetails: 1 },
    headers: { 'User-Agent': NOMINATIM_UA },
    timeout: 10000
  });
  if (!data.length) throw new Error(`Location not found: ${query}`);
  return { lat: parseFloat(data[0].lat), lon: parseFloat(data[0].lon), display_name: data[0].display_name };
};
