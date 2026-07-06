'use strict';

const catalyst = require('zcatalyst-sdk-node');
const express = require('express');
const cors = require('cors');
const app = express();

// Allowed frontend origins - add your deployed Web Client Hosting URL here later
const ALLOWED_ORIGINS = [
	'http://localhost:5173',
	'http://127.0.0.1:5173',
];

app.use(cors({
	origin: function (origin, callback) {
		if (!origin || ALLOWED_ORIGINS.includes(origin)) {
			callback(null, true);
		} else {
			callback(new Error('Not allowed by CORS'));
		}
	},
	credentials: true,
}));

app.use(express.json());

// ZCQL caps LIMIT at 300 rows per query - this helper pages through a base
// query (no LIMIT clause included) until all matching rows are fetched.
async function fetchAllRows(zcql, baseQuery, pageSize = 300) {
	let all = [];
	let offset = 0;
	while (true) {
		const page = await zcql.executeZCQLQuery(`${baseQuery} LIMIT ${offset}, ${pageSize}`);
		if (!page || page.length === 0) break;
		all = all.concat(page);
		if (page.length < pageSize) break;
		offset += pageSize;
	}
	return all;
}

// Escapes single quotes for safe use inside ZCQL string literals
function escapeZcql(str) {
	return String(str).replace(/'/g, "''");
}

// --- AUTH MIDDLEWARE ---
// requireAuth: blocks anyone without a valid logged-in Catalyst session
// requireRole: blocks logged-in users whose role isn't in the allowed list
// allowInternalOrAuth: for service-to-service routes - accepts a valid internal
//   key OR falls through to normal user auth + role check
// Usage: app.get('/route', requireAuth, requireRole('Investigator', 'Analyst'), handler)

async function requireAuth(req, res, next) {
	// TEMPORARY LOCAL-DEV BYPASS - controlled by env var, only for building/testing
	// the frontend UI before real login is wired up. MUST be unset (or false)
	// before deploying to production. See catalyst-config.json env_variables.
	if (process.env.DISABLE_AUTH_LOCAL_DEV === 'true') {
		req.currentUser = {
			email_id: 'dev-local@veda.test',
			first_name: 'Dev',
			role_details: { role_name: 'Investigator' } // highest access, so all routes work in dev
		};
		return next();
	}

	try {
		const catalystApp = catalyst.initialize(req);
		const user = await catalystApp.userManagement().getCurrentUser();
		if (!user) {
			return res.status(401).json({ error: 'Not authenticated. Please log in.' });
		}
		req.currentUser = user;
		next();
	} catch (err) {
		res.status(401).json({ error: 'Not authenticated. Please log in.' });
	}
}

function requireRole(...allowedRoles) {
	return (req, res, next) => {
		const roleName = req.currentUser && req.currentUser.role_details
			? req.currentUser.role_details.role_name
			: null;

		if (!roleName || !allowedRoles.includes(roleName)) {
			return res.status(403).json({
				error: `Access denied. This endpoint requires one of: ${allowedRoles.join(', ')}`
			});
		}
		next();
	};
}

// allowInternalOrAuth: for service-to-service routes (the Python ML service).
// If a valid internal key is present, treat the caller as a trusted backend
// and skip user auth. Otherwise fall through to normal user auth + role check.
// Browser/user traffic is never affected - only requests bearing the correct
// X-Internal-Key header take the internal path.
//
// Safe failure mode: if INTERNAL_API_KEY is not set on this server, expectedKey
// is undefined and the internal branch is skipped entirely - the route behaves
// like a normal auth-gated route. An attacker cannot bypass auth with an
// empty/missing key against a misconfigured server.
function allowInternalOrAuth(...allowedRoles) {
	return (req, res, next) => {
		const providedKey = req.get('X-Internal-Key');
		const expectedKey = process.env.INTERNAL_API_KEY;

		if (expectedKey && providedKey && providedKey === expectedKey) {
			// Trusted internal caller - synthesize a service identity and proceed.
			req.currentUser = {
				email_id: 'ml-service@veda.internal',
				first_name: 'MLService',
				role_details: { role_name: 'Investigator' }
			};
			return next();
		}

		// Not an internal call - run the normal user auth chain, then role check.
		return requireAuth(req, res, (err) => {
			if (err) return next(err);
			return requireRole(...allowedRoles)(req, res, next);
		});
	};
}

// GET /whoami - test endpoint to confirm login + role once frontend is wired up
app.get('/whoami', requireAuth, (req, res) => {
	res.status(200).json({
		email: req.currentUser.email_id,
		firstName: req.currentUser.first_name,
		role: req.currentUser.role_details ? req.currentUser.role_details.role_name : 'unknown'
	});
});

// Simple health check - visit this first to confirm the function is alive
app.get('/', (req, res) => {
	res.status(200).json({ status: 'ok', message: 'VEDA Crime Intelligence API is running' });
});

// GET /cases - returns a list of FIR cases, optionally filtered by district
app.get('/cases', requireAuth, requireRole('Investigator', 'Analyst'), async (req, res) => {
	try {
		const catalystApp = catalyst.initialize(req);
		const zcql = catalystApp.zcql();

		const limit = req.query.limit ? parseInt(req.query.limit) : 50;

		const query = `SELECT CaseMasterID, CrimeNo, CaseNo, CrimeRegisteredDate, PoliceStationID, CaseCategoryID, GravityOffenceID, CrimeMajorHeadID, CrimeMinorHeadID, CaseStatusID, latitude, longitude, BriefFacts FROM CaseMaster LIMIT ${limit}`;

		const result = await zcql.executeZCQLQuery(query);

		// ZCQL returns rows nested under the table name - flatten them
		const cases = result.map(row => row.CaseMaster);

		res.status(200).json({ count: cases.length, data: cases });
	} catch (err) {
		res.status(500).json({ error: err.message });
	}
});

// GET /districts/summary - case counts per district (for the map view)
app.get('/districts/summary', allowInternalOrAuth('Investigator', 'Analyst', 'Policymaker'), async (req, res) => {
	try {
		const catalystApp = catalyst.initialize(req);
		const zcql = catalystApp.zcql();

		const allCases = await fetchAllRows(zcql, 'SELECT CaseMasterID, PoliceStationID FROM CaseMaster');

		const unitsResult = await zcql.executeZCQLQuery(
			'SELECT UnitID, DistrictID FROM Unit LIMIT 100'
		);
		const districtsResult = await zcql.executeZCQLQuery(
			'SELECT DistrictID, DistrictName FROM District LIMIT 100'
		);

		const unitToDistrict = {};
		unitsResult.forEach(row => {
			unitToDistrict[row.Unit.UnitID] = row.Unit.DistrictID;
		});

		const districtNames = {};
		districtsResult.forEach(row => {
			districtNames[row.District.DistrictID] = row.District.DistrictName;
		});

		const counts = {};
		allCases.forEach(row => {
			const unitId = row.CaseMaster.PoliceStationID;
			const districtId = unitToDistrict[unitId];
			if (districtId) {
				counts[districtId] = (counts[districtId] || 0) + 1;
			}
		});

		const summary = Object.keys(counts).map(districtId => ({
			districtId: parseInt(districtId),
			districtName: districtNames[districtId] || 'Unknown',
			caseCount: counts[districtId]
		}));

		res.status(200).json({ totalCases: allCases.length, data: summary });
	} catch (err) {
		res.status(500).json({ error: err.message });
	}
});

// GET /offenders/repeat - offenders linked to multiple cases, sorted by case count
// This is the source list for your network-analysis / repeat-offender feature.
app.get('/offenders/repeat', requireAuth, requireRole('Investigator', 'Analyst'), async (req, res) => {
	try {
		const catalystApp = catalyst.initialize(req);
		const zcql = catalystApp.zcql();

		const allAccused = await fetchAllRows(zcql, 'SELECT AccusedMasterID, CaseMasterID, AccusedName FROM Accused');

		const grouped = {};
		allAccused.forEach(row => {
			const name = row.Accused.AccusedName;
			if (!grouped[name]) grouped[name] = new Set();
			grouped[name].add(row.Accused.CaseMasterID);
		});

		const repeatOffenders = Object.keys(grouped)
			.map(name => ({ name, caseCount: grouped[name].size }))
			.filter(o => o.caseCount > 1)
			.sort((a, b) => b.caseCount - a.caseCount);

		const limit = req.query.limit ? parseInt(req.query.limit) : 25;

		res.status(200).json({ count: repeatOffenders.length, data: repeatOffenders.slice(0, limit) });
	} catch (err) {
		res.status(500).json({ error: err.message });
	}
});

// GET /offender/profile?name=... - full case history for one offender by name
app.get('/offender/profile', requireAuth, requireRole('Investigator', 'Analyst'), async (req, res) => {
	try {
		const name = req.query.name;
		if (!name) {
			return res.status(400).json({ error: 'name query parameter is required' });
		}

		const catalystApp = catalyst.initialize(req);
		const zcql = catalystApp.zcql();

		const accusedRows = await zcql.executeZCQLQuery(
			`SELECT AccusedMasterID, CaseMasterID, AgeYear, GenderID, PersonID FROM Accused WHERE AccusedName = '${escapeZcql(name)}' LIMIT 300`
		);

		if (accusedRows.length === 0) {
			return res.status(404).json({ error: 'No offender found with that name' });
		}

		const caseIds = accusedRows.map(r => r.Accused.CaseMasterID);

		const cases = [];
		for (const caseId of caseIds) {
			const caseData = await zcql.executeZCQLQuery(
				`SELECT CaseMasterID, CrimeNo, CrimeRegisteredDate, CrimeMajorHeadID, CrimeMinorHeadID, CaseStatusID, PoliceStationID, latitude, longitude FROM CaseMaster WHERE CaseMasterID = ${caseId}`
			);
			if (caseData.length > 0) cases.push(caseData[0].CaseMaster);
		}

		cases.sort((a, b) => new Date(a.CrimeRegisteredDate) - new Date(b.CrimeRegisteredDate));

		res.status(200).json({ name, totalCases: cases.length, cases });
	} catch (err) {
		res.status(500).json({ error: err.message });
	}
});

// GET /trends - crime type distribution and monthly case volume
app.get('/trends', requireAuth, requireRole('Investigator', 'Analyst', 'Policymaker'), async (req, res) => {
	try {
		const catalystApp = catalyst.initialize(req);
		const zcql = catalystApp.zcql();

		const allCases = await fetchAllRows(
			zcql,
			'SELECT CaseMasterID, CrimeMinorHeadID, CrimeRegisteredDate FROM CaseMaster'
		);

		const subHeadsResult = await zcql.executeZCQLQuery(
			'SELECT CrimeSubHeadID, CrimeHeadName FROM CrimeSubHead LIMIT 100'
		);
		const subHeadNames = {};
		subHeadsResult.forEach(row => {
			subHeadNames[row.CrimeSubHead.CrimeSubHeadID] = row.CrimeSubHead.CrimeHeadName;
		});

		const typeCounts = {};
		allCases.forEach(row => {
			const id = row.CaseMaster.CrimeMinorHeadID;
			typeCounts[id] = (typeCounts[id] || 0) + 1;
		});
		const crimeTypeDistribution = Object.keys(typeCounts)
			.map(id => ({ crimeType: subHeadNames[id] || 'Unknown', count: typeCounts[id] }))
			.sort((a, b) => b.count - a.count);

		const monthCounts = {};
		allCases.forEach(row => {
			const dateStr = row.CaseMaster.CrimeRegisteredDate;
			if (!dateStr) return;
			const yearMonth = dateStr.substring(0, 7);
			monthCounts[yearMonth] = (monthCounts[yearMonth] || 0) + 1;
		});
		const monthlyTrend = Object.keys(monthCounts).sort().map(month => ({ month, count: monthCounts[month] }));

		res.status(200).json({ totalCases: allCases.length, crimeTypeDistribution, monthlyTrend });
	} catch (err) {
		res.status(500).json({ error: err.message });
	}
});

// GET /network/profile?name=... - builds a graph (nodes + edges) for an offender:
// their cases, and any co-accused people linked through those same cases.
// Feed this straight into react-force-graph or vis.js on the frontend.
app.get('/network/profile', requireAuth, requireRole('Investigator', 'Analyst'), async (req, res) => {
	try {
		const name = req.query.name;
		if (!name) {
			return res.status(400).json({ error: 'name query parameter is required' });
		}

		const catalystApp = catalyst.initialize(req);
		const zcql = catalystApp.zcql();

		const accusedRows = await zcql.executeZCQLQuery(
			`SELECT AccusedMasterID, CaseMasterID FROM Accused WHERE AccusedName = '${escapeZcql(name)}' LIMIT 300`
		);

		if (accusedRows.length === 0) {
			return res.status(404).json({ error: 'No offender found with that name' });
		}

		const caseIds = [...new Set(accusedRows.map(r => r.Accused.CaseMasterID))];

		const nodes = [{ id: name, type: 'offender', label: name }];
		const edges = [];
		const seenAssociates = new Set();

		for (const caseId of caseIds) {
			// Find every accused person in this same case (co-accused = associates)
			const coAccused = await zcql.executeZCQLQuery(
				`SELECT AccusedMasterID, AccusedName FROM Accused WHERE CaseMasterID = ${caseId} LIMIT 50`
			);
			// Find the case record for context (crime type, date)
			const caseData = await zcql.executeZCQLQuery(
				`SELECT CrimeNo, CrimeRegisteredDate, CrimeMinorHeadID FROM CaseMaster WHERE CaseMasterID = ${caseId}`
			);
			const crimeNo = caseData.length > 0 ? caseData[0].CaseMaster.CrimeNo : `Case ${caseId}`;

			nodes.push({ id: crimeNo, type: 'case', label: crimeNo, caseMasterId: caseId });
			edges.push({ source: name, target: crimeNo, relation: 'accused_in' });

			coAccused.forEach(row => {
				const assocName = row.Accused.AccusedName;
				if (assocName === name) return; // skip self
				if (!seenAssociates.has(assocName)) {
					nodes.push({ id: assocName, type: 'associate', label: assocName });
					seenAssociates.add(assocName);
				}
				edges.push({ source: assocName, target: crimeNo, relation: 'accused_in' });
			});
		}

		res.status(200).json({
			centerNode: name,
			totalCases: caseIds.length,
			totalAssociates: seenAssociates.size,
			nodes,
			edges
		});
	} catch (err) {
		res.status(500).json({ error: err.message });
	}
});



// GET /districts/socioeconomic - SYNTHETIC socio-economic indicators per district.
// This data is synthetic, generated for demonstration alongside the synthetic
// case data. It provides plausible context (unemployment, literacy, migration,
// etc.) for the risk scores; it is not real census data.
app.get('/districts/socioeconomic', requireAuth, requireRole('Investigator', 'Analyst', 'Policymaker'), async (req, res) => {
	try {
		const catalystApp = catalyst.initialize(req);
		const zcql = catalystApp.zcql();

		const rows = await fetchAllRows(
			zcql,
			'SELECT DistrictID, PopulationDensity, LiteracyRatePct, UnemploymentRatePct, UrbanizationPct, MigrationIndex FROM DistrictSocioEconomic'
		);

		const data = rows.map((row) => {
			const d = row.DistrictSocioEconomic;
			return {
				districtId: parseInt(d.DistrictID),
				populationDensity: parseFloat(d.PopulationDensity),
				literacyRate: parseFloat(d.LiteracyRatePct),
				unemploymentRate: parseFloat(d.UnemploymentRatePct),
				urbanizationRate: parseFloat(d.UrbanizationPct),
				migrationIndex: parseFloat(d.MigrationIndex),
			};
		});

		res.status(200).json({ synthetic: true, count: data.length, data });
	} catch (err) {
		res.status(500).json({ error: err.message });
	}
});

// --- ML SERVICE PROXY ---
// The browser never calls the ML service directly. These routes authenticate
// the user session (same as every other route), then forward the request to
// the ML service on AppSail with the internal service key. The ML service
// rejects any request without that key, so it is not publicly reachable.
const ML_API_BASE = process.env.ML_API_BASE ||
	'https://mlservice-50043626761.development.catalystappsail.in';

function proxyToMl(path) {
	return async (req, res) => {
		try {
			const qs = new URLSearchParams(req.query).toString();
			const url = `${ML_API_BASE}${path}${qs ? '?' + qs : ''}`;
			const mlRes = await fetch(url, {
				headers: { 'X-Internal-Key': process.env.INTERNAL_API_KEY || '' }
			});
			const body = await mlRes.json();
			res.status(mlRes.status).json(body);
		} catch (err) {
			res.status(502).json({ error: 'ML service unavailable: ' + err.message });
		}
	};
}

// All three roles may view aggregate ML analytics (no PII in these outputs).
app.get('/ml/hotspots', requireAuth, requireRole('Investigator', 'Analyst', 'Policymaker'), proxyToMl('/hotspots'));
app.get('/ml/anomaly', requireAuth, requireRole('Investigator', 'Analyst', 'Policymaker'), proxyToMl('/anomaly'));
app.get('/ml/risk-score', requireAuth, requireRole('Investigator', 'Analyst', 'Policymaker'), proxyToMl('/risk-score'));

// GET /cases/all - full case dataset with lat/long, for the Python ML service
// (hotspot clustering and risk scoring need every row, not a capped preview)
app.get('/cases/all', allowInternalOrAuth('Investigator', 'Analyst'), async (req, res) => {
	try {
		const catalystApp = catalyst.initialize(req);
		const zcql = catalystApp.zcql();

		const allCases = await fetchAllRows(
			zcql,
			'SELECT CaseMasterID, CrimeRegisteredDate, PoliceStationID, CrimeMajorHeadID, CrimeMinorHeadID, CaseStatusID, latitude, longitude FROM CaseMaster'
		);

		const unitsResult = await zcql.executeZCQLQuery('SELECT UnitID, DistrictID FROM Unit LIMIT 100');
		const unitToDistrict = {};
		unitsResult.forEach(row => {
			unitToDistrict[row.Unit.UnitID] = row.Unit.DistrictID;
		});

		const cases = allCases.map(row => {
			const c = row.CaseMaster;
			const rawDistrictId = unitToDistrict[c.PoliceStationID];
			return {
				caseMasterId: parseInt(c.CaseMasterID),
				crimeRegisteredDate: c.CrimeRegisteredDate,
				districtId: rawDistrictId !== undefined ? parseInt(rawDistrictId) : null,
				crimeMajorHeadId: parseInt(c.CrimeMajorHeadID),
				crimeMinorHeadId: parseInt(c.CrimeMinorHeadID),
				caseStatusId: parseInt(c.CaseStatusID),
				latitude: parseFloat(c.latitude),
				longitude: parseFloat(c.longitude)
			};
		});

		res.status(200).json({ count: cases.length, data: cases });
	} catch (err) {
		res.status(500).json({ error: err.message });
	}
});

module.exports = app;