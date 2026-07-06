import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import RequireRole from './components/RequireRole';
import DistrictOverview from './pages/DistrictOverview';
import HotspotMap from './pages/HotspotMap';
import NetworkAnalysis from './pages/NetworkAnalysis';
import TrendAnalytics from './pages/TrendAnalytics';
import RiskForecast from './pages/RiskForecast';

export default function App() {
  return (
    <BrowserRouter basename="/app">
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<DistrictOverview />} />
          <Route path="hotspots" element={<HotspotMap />} />
          <Route
            path="network"
            element={
              <RequireRole roles={['Investigator', 'Analyst']}>
                <NetworkAnalysis />
              </RequireRole>
            }
          />
          <Route path="trends" element={<TrendAnalytics />} />
          <Route path="risk" element={<RiskForecast />} />
        </Route>
        {/* Catalyst serves the app at /app/index.html - redirect to the app root */}
        <Route path="/index.html" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}