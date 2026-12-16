/* Claude connector: lets Claude read (never change) the QC reports over MCP.
   Runs as its own process with its own read-only database user, see
   docs/connector.md. Not part of the app server. */
const path = require('path');
const express = require('express');
const brand = require('../brand');
const { errorHandler } = require('../middleware/error');

const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
if (!PUBLIC_URL) throw new Error('PUBLIC_URL is required, e.g. https://app.example.com');
const auth = require('./auth')({
  publicUrl: PUBLIC_URL,
  appUrl: process.env.APP_URL || 'http://qc_app:3000',
  file: path.join(process.env.CONNECTOR_DATA || '/data', 'grants.json'),
  name: brand.name,
});
const mcp = require('./mcp')({ publicUrl: PUBLIC_URL, name: brand.name });

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // exactly one proxy in front (Caddy)
app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
app.get('/api/connector/health', (req, res) => res.json({ ok: true }));
app.use(auth.routes);
app.all('/mcp', auth.required, express.json({ limit: '200kb' }), mcp);
app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use(errorHandler);

if (require.main === module) {
  const port = parseInt(process.env.PORT || '3000', 10);
  app.listen(port, () => console.log(`${brand.name} connector listening on :${port}`));
}
module.exports = app;
