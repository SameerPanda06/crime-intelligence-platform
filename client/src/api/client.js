import axios from 'axios';

// API base URLs. Default to the deployed production services; override for
// local dev by creating client/.env.local with VITE_NODE_API_BASE pointing
// at localhost.
const NODE_API_BASE =
  import.meta.env.VITE_NODE_API_BASE ||
  'https://project-rainfall-60076491659.development.catalystserverless.in/server/project_rainfall_function';

export const nodeApi = axios.create({
  baseURL: NODE_API_BASE,
  withCredentials: true, // sends the Catalyst auth session cookie
});

// --- Node API calls ---
export const getCases = (limit = 50) => nodeApi.get(`/cases?limit=${limit}`);
export const getDistrictSummary = () => nodeApi.get('/districts/summary');
export const getRepeatOffenders = (limit = 25) => nodeApi.get(`/offenders/repeat?limit=${limit}`);
export const getOffenderProfile = (name) => nodeApi.get(`/offender/profile?name=${encodeURIComponent(name)}`);
export const getNetworkProfile = (name) => nodeApi.get(`/network/profile?name=${encodeURIComponent(name)}`);
export const getTrends = () => nodeApi.get('/trends');
export const getCurrentUser = () => nodeApi.get('/whoami');
export const getSocioEconomic = () => nodeApi.get('/districts/socioeconomic');

// --- ML analytics (proxied through the Node API gateway) ---
// The browser never talks to the ML service directly; Node authenticates the
// session and forwards the request with the internal service key.
export const getHotspots = (eps = 0.05, minSamples = 8) =>
  nodeApi.get(`/ml/hotspots?eps=${eps}&min_samples=${minSamples}`);
export const getAnomalies = () => nodeApi.get('/ml/anomaly');
export const getRiskScores = () => nodeApi.get('/ml/risk-score');