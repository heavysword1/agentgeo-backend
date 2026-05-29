const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();
const cache = new NodeCache({ stdTTL: 3600 });

const NOMINATIM = 'https://nominatim.openstreetmap.org';
const HEADERS = { 'User-Agent': 'AgentGeo/1.0 (contact@memoryapi.org)', 'Accept-Language': 'en' };

const POI_TYPES = ['cafe','restaurant','hotel','hospital','pharmacy','bank','supermarket','parking','fuel','gym','school','police','bar','pub','fast_food','atm','library','museum','cinema','theatre','bus_station','train_station'];

router.get('/', async (req, res) => {
  try {
    let { amenity = 'restaurant', city, lat, lon, limit = 10, country } = req.query;
    limit = Math.min(parseInt(limit) || 10, 25);

    if (!POI_TYPES.includes(amenity)) {
      return res.status(400).json({ error: `amenity must be one of: ${POI_TYPES.join(', ')}` });
    }

    // Default to NYC if no location
    if (!lat && !lon && !city) city = 'New York';

    // If city provided but no coordinates, geocode first
    if (city && !lat) {
      const geoRes = await axios.get(`${NOMINATIM}/search`, {
        params: { q: city + (country ? `, ${country}` : ''), format: 'json', limit: 1 },
        headers: HEADERS, timeout: 8000
      });
      if (geoRes.data?.[0]) { lat = geoRes.data[0].lat; lon = geoRes.data[0].lon; }
    }

    const cacheKey = `poi:${amenity}:${city||''}:${lat||''}:${lon||''}:${limit}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const params = { amenity, format: 'json', limit, addressdetails: 1 };
    if (lat && lon) { params.lat = lat; params.lon = lon; params.nearby = 1; }
    else if (city) { params.q = amenity; params.city = city; if (country) params.country = country; }

    const { data } = await axios.get(`${NOMINATIM}/search`, { params, headers: HEADERS, timeout: 10000 });

    const pois = (data || []).slice(0, limit).map(p => ({
      name: p.display_name.split(',')[0].trim(),
      full_address: p.display_name,
      lat: parseFloat(p.lat),
      lon: parseFloat(p.lon),
      type: p.type,
      address: {
        road: p.address?.road,
        city: p.address?.city || p.address?.town || p.address?.village,
        state: p.address?.state,
        postcode: p.address?.postcode,
        country: p.address?.country
      }
    }));

    const result = {
      success: true,
      amenity,
      location: city || `${lat},${lon}`,
      count: pois.length,
      pois,
      available_types: POI_TYPES,
      attribution: '© OpenStreetMap contributors',
      source: 'Nominatim / OpenStreetMap'
    };

    cache.set(cacheKey, result);
    res.json(result);
  } catch (err) {
    console.error('[geo/poi]', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
