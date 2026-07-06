# VEDA — Crime Intelligence Platform

**An AI-powered crime analytics platform built for the Karnataka State Police (SCRB), on Zoho Catalyst.**

VEDA turns raw FIR/case records into actionable intelligence: it maps crime hotspots, surfaces statistically anomalous surges, ranks districts by an explainable risk score, and visualises criminal networks — all behind role-based access control appropriate to a law-enforcement setting.

> **Note on data:** All case data, offenders, and socio-economic indicators in this project are **synthetic**, generated for demonstration. A deliberate crime surge was planted in one district (Ballari) so the analytics can be seen detecting it. No real personal or police data is used.

---

## Live Demo

- **Application:** https://project-rainfall-60076491659.development.catalystserverless.in/app/
- Access is credential-gated (no public signup). Demo accounts are provisioned per role.

---

## The Problem

Police departments hold large volumes of case data but limited tooling to *interrogate* it. Officers need to answer operational questions quickly: Where is crime clustering? Which districts are trending worse? Is an unusual surge happening right now? Who are the repeat offenders and how are they connected? — and different ranks need different views of the same data, with the most sensitive information restricted.

VEDA is a single platform that answers these questions, with each role seeing exactly what it is permitted to.

---

## What It Does

| Module | Question it answers | Technique |
|---|---|---|
| **District Overview** | Where do we stand statewide? | KPI command dashboard + ranked districts on an interactive map |
| **Hotspot Map** | Where exactly is crime clustering? | **DBSCAN** spatial clustering, tunable live (eps / min-samples) |
| **Network Analysis** | Who is connected to whom? | Force-directed offender–case–associate graph |
| **Trend Analytics** | Is something unusual happening? | Monthly volume with an **anomaly-detection overlay** |
| **Risk Forecast** | Which districts are highest risk, and *why*? | **Explainable composite score** (volume + severity + trend) with socio-economic context |

The planted Ballari surge is caught across the platform: it is the top spatial hotspot (444 cases), the #1 risk district (score 82.2), and its spike months (May/June 2026) are flagged as anomalies at **~44σ** and **~34σ** above the norm.

---

## Architecture

VEDA is a three-tier serverless application on Zoho Catalyst:

```
Browser (React SPA, Catalyst Web Hosting)
        |  session cookie (Catalyst hosted auth)
        v
Node.js API  (Catalyst Advanced I/O Function)
   - authentication + role enforcement
   - ZCQL data access over the Data Store
   - API gateway/proxy to the ML service
        |  internal service key (server-side only)
        v
Python ML Service  (Catalyst AppSail)
   - DBSCAN hotspot clustering
   - statistical anomaly detection
   - explainable risk scoring
        ^
        |
Catalyst Data Store  (26 relational tables, ~2,000 cases)
```

**Stack:** React + Vite + Leaflet + Recharts (frontend) · Node.js 22 (API) · Python 3.13 + NumPy + pandas (ML) · Zoho Catalyst (auth, functions, AppSail, Data Store, hosting).

---

## Machine Learning Approach

The ML service is intentionally implemented in **pure NumPy/pandas** (no scikit-learn), keeping it lightweight enough for the deployment tier while remaining fully transparent.

- **Hotspot clustering** — a grid-accelerated DBSCAN over case lat/long. Clusters emerge from density, not administrative boundaries, and the parameters (`eps`, `min_samples`) are tunable live in the UI so an analyst can watch clusters form and dissolve.
- **Anomaly detection** — a robust z-score (median / MAD) on district-month case counts. Months far above the statewide norm are flagged automatically, with **no hand-set threshold**. This is deliberately explainable: every flag can be stated as "N standard deviations above the typical district-month."
- **Risk scoring** — a transparent weighted composite rather than a black box: `volume (40%) + severity (30%) + trend (30%)`. Each factor is shown per district, so an officer can see *why* a district scored the way it did — satisfying the brief's emphasis on explainable, transparent analytics.

---

## Security & Access Control

Security is treated as a first-class concern:

- **Perimeter authentication** — Catalyst hosted login; public signup disabled.
- **Server-enforced RBAC** — three roles (Investigator, Analyst, Policymaker). Role checks run in the **backend middleware**, not just the UI. A Policymaker is blocked from the sensitive offender-network view both in the navigation and at the API level.
- **Service-to-service auth** — the ML service is not publicly reachable. The browser never calls it directly; requests are proxied through the authenticated Node API, which forwards them with an internal key that lives only in server-side environment variables.
- **Fail-safe defaults** — if the internal key is unset, the service rejects rather than opens.
- **No secrets in the repository** — keys are held in Catalyst console environment variables; committed config carries placeholders only.

**Production roadmap (not implemented in this demo):** rate limiting, audit logging, session-timeout policies, and security headers.

---

## Repository Structure

```
.
├── client/                         # React SPA (Vite)
│   └── src/
│       ├── pages/                  # DistrictOverview, HotspotMap, NetworkAnalysis, TrendAnalytics, RiskForecast
│       ├── components/             # Layout (auth guard, role-filtered nav), RequireRole
│       └── api/client.js           # API layer
├── functions/
│   └── project_rainfall_function/  # Node.js API (auth, RBAC, ZCQL, ML proxy)
├── ml-service/                     # Python ML service (DBSCAN, anomaly, risk)
└── catalyst.json                   # Catalyst project config
```

---

## Running / Deploying

The application is deployed on Zoho Catalyst. To deploy from source you need the Catalyst CLI and access to a Catalyst project.

1. Set `INTERNAL_API_KEY` (and other secrets) in the Catalyst **console** environment variables for both the Node function and the AppSail service — the committed configs contain placeholders only.
2. Build the client: `cd client && npm install && npm run build`.
3. Deploy: `catalyst deploy` (or `catalyst deploy --only client,functions` for frontend/API-only changes).

---

## Credits

Built by **Sameer Kumar Panda** as a solo submission.
GitHub: [@SameerPanda06](https://github.com/SameerPanda06)

*Platform, data, and branding are for demonstration purposes. The state emblem is used to illustrate the intended deployment context and does not represent an official Karnataka State Police product.*
