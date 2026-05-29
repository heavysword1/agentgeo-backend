require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), override: true });
const express = require('express');
const cors = require('cors');
const { paymentMiddleware, x402ResourceServer } = require('@x402/express');
const { bazaarResourceServerExtension } = require('@x402/extensions');
const { ExactEvmScheme } = require('@x402/evm/exact/server');
const { HTTPFacilitatorClient } = require('@x402/core/server');

const geocodeRouter = require('./routes/geocode');
const weatherRouter = require('./routes/weather');
const timezoneRouter = require('./routes/timezone');
const poiRouter = require('./routes/poi');
const mcpRouter = require('./routes/mcp');

const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3020;
const PAY_TO = process.env.PAY_TO_ADDRESS || '0x24FAcafEB49b4e3FACF0B3e69604A2F4640c9bf2';
const X402_NETWORK = process.env.X402_NETWORK || 'eip155:8453';
const FACILITATOR_URL = process.env.FACILITATOR_URL || 'https://x402.org/facilitator';

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'agentgeo', port: PORT }));
app.get('/.well-known/oauth-protected-resource', (req, res) => {
  res.json({ resource: 'https://geo.memoryapi.org/mcp', authorization_servers: [], bearer_methods_supported: [], resource_documentation: 'https://memoryapi.org' });
});
app.get('/.well-known/oauth-authorization-server', (req, res) => {
  res.status(404).json({ error: 'No OAuth required.' });
});
app.get('/openapi.json', (req, res) => res.sendFile(require('path').join(__dirname, 'openapi.json')));

app.use('/mcp', mcpRouter);

try {
  const { createFacilitatorConfig } = require('@coinbase/x402');
  const rawConfig = createFacilitatorConfig(process.env.CDP_API_KEY_NAME, process.env.CDP_API_KEY_PRIVATE_KEY);
  const facilitatorClient = new HTTPFacilitatorClient({ url: rawConfig.url, createAuthHeaders: rawConfig.createAuthHeaders });
  const x402Server = new x402ResourceServer(facilitatorClient)
    .register(X402_NETWORK, new ExactEvmScheme())
    .registerExtension(bazaarResourceServerExtension);

  app.use(paymentMiddleware(
    {
      'GET /x402/geo/geocode': {
        accepts: [{ scheme: 'exact', price: '$0.001', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'Forward and reverse geocoding via OpenStreetMap Nominatim. Convert addresses to coordinates or coordinates to addresses.',
        extensions: { bazaar: { info: {
          description: 'Forward and reverse geocoding using OpenStreetMap Nominatim (ODbL license). Convert address strings to lat/lon or coordinates to human-readable addresses.',
          input: { type: 'http', method: 'GET',
            queryParams: { q: 'Times Square, New York', limit: '3' },
            schema: { properties: {
              q: { type: 'string', description: 'Address or place for forward geocoding' },
              lat: { type: 'string', description: 'Latitude for reverse geocoding' },
              lon: { type: 'string', description: 'Longitude for reverse geocoding' },
              limit: { type: 'string', description: 'Max results (1-5)' }
            }, required: [] }
          },
          output: { example: { success: true, type: 'forward', count: 1, results: [{ display_name: 'Times Square, Manhattan, New York', lat: '40.7580', lon: '-73.9855', address: { city: 'New York', state: 'New York', country: 'United States', postcode: '10036' } }], attribution: '© OpenStreetMap contributors' } }
        }}}
      },

      'GET /x402/geo/weather': {
        accepts: [{ scheme: 'exact', price: '$0.001', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'Current weather conditions and multi-day forecast for any location. Powered by Open-Meteo.',
        extensions: { bazaar: { info: {
          description: 'Real-time weather and forecast data from Open-Meteo (CC BY 4.0, free). Supports coordinates or city name lookup with metric/imperial units.',
          input: { type: 'http', method: 'GET',
            queryParams: { location: 'London', days: '3', units: 'metric' },
            schema: { properties: {
              lat: { type: 'string', description: 'Latitude' },
              lon: { type: 'string', description: 'Longitude' },
              location: { type: 'string', description: 'City name (geocoded automatically)' },
              days: { type: 'string', description: 'Forecast days (1-7, default 3)' },
              units: { type: 'string', description: 'metric or imperial' }
            }, required: [] }
          },
          output: { example: { success: true, location: { lat: 51.5074, lon: -0.1278, timezone: 'Europe/London' }, current: { temp_c: 15.2, feels_like_c: 13.8, humidity: 72, wind_kmh: 18.4, condition: 'Partly cloudy' }, forecast: [{ date: '2025-01-01', max_c: 16, min_c: 9, rain_mm: 0.2, wind_max_kmh: 22 }] } }
        }}}
      },

      'GET /x402/geo/poi': {
        accepts: [{ scheme: 'exact', price: '$0.001', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'Find Points of Interest (POI) near a location. Search for restaurants, cafes, hotels, hospitals, pharmacies, banks, and 20+ other amenity types using OpenStreetMap.',
        extensions: { bazaar: { info: {
          description: 'Find Points of Interest near a city or coordinates using OpenStreetMap. Supports 20+ amenity types: restaurant, cafe, hotel, hospital, pharmacy, bank, supermarket, etc.',
          input: { type: 'http', method: 'GET',
            queryParams: { amenity: 'restaurant', city: 'New York', limit: '10' },
            schema: { properties: {
              amenity: { type: 'string', description: 'POI type: restaurant, cafe, hotel, hospital, pharmacy, bank, supermarket, parking, fuel, gym, school, police, bar, pub, atm, library, museum' },
              city: { type: 'string', description: 'City name' },
              lat: { type: 'string', description: 'Latitude (use with lon instead of city)' },
              lon: { type: 'string', description: 'Longitude' },
              limit: { type: 'string', description: 'Number of results (max 25)' }
            }, required: [] }
          },
          output: { example: { success: true, amenity: 'restaurant', location: 'New York', count: 10, pois: [{ name: 'Shake Shack', lat: 40.757, lon: -73.985, address: { road: 'Broadway', city: 'New York' } }] } }
        }}}
      },

      'GET /x402/geo/timezone': {
        accepts: [{ scheme: 'exact', price: '$0.001', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'Timezone lookup by coordinates, IP address, or country code/name. Includes country details.',
        extensions: { bazaar: { info: {
          description: 'Get timezone and country information. Supports lat/lon coordinates, IP address geolocation, or country code/name lookup.',
          input: { type: 'http', method: 'GET',
            queryParams: { country: 'DE' },
            schema: { properties: {
              lat: { type: 'string', description: 'Latitude' },
              lon: { type: 'string', description: 'Longitude' },
              country: { type: 'string', description: 'ISO country code (US, DE) or country name' },
              ip: { type: 'string', description: 'IP address for timezone lookup' }
            }, required: [] }
          },
          output: { example: { success: true, timezone: 'Europe/Berlin', utc_offset: '+1:00', country: { name: 'Germany', code: 'DE', capital: 'Berlin', currency: 'Euro (EUR)', languages: 'German' } } }
        }}}
      }
    },
    x402Server,
    { afterSettle: (req, res, next, s) => { const e = s?.extensionResponses; if (e) console.log('[CDP] EXTENSION-RESPONSES:', JSON.stringify(e)); next(); } },
    null, true
  ));

  console.log('✅ x402 payment middleware registered');
} catch (err) {
  console.warn('⚠️  x402 middleware skipped:', err.message);
}

app.use('/x402/geo/geocode', geocodeRouter);
app.use('/x402/geo/weather', weatherRouter);
app.use('/x402/geo/poi', poiRouter);
app.use('/x402/geo/timezone', timezoneRouter);

app.listen(PORT, () => console.log(`AgentGeo running on port ${PORT}`));
