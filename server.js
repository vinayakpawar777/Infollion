// server.js
const express = require('express');
const crypto = require('crypto');

const app = express();
app.use(express.json());

// CORS middleware — allows the Next.js dashboard (port 3000) to call our API
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
});

// ==========================================
// CONFIGURATION & STATE
// ==========================================
const VIRTUAL_NODES_PER_WEIGHT = 100;
let hashRing = []; // Sorted array of hash values
let hashToNodeMap = new Map(); // Mapping of hash -> physical node name
let nodeMetrics = {}; // Tracking requests per node

// List of nodes
const nodes = ["Node-A", "Node-B", "Node-C"];

// Nodes configuration with weights and health status
const nodesConfig = {};
nodes.forEach(node => {
    // Give Node-A weight 2 for the bonus challenge, others 1
    nodesConfig[node] = { weight: node === "Node-A" ? 2 : 1, status: 'active' };
});

// Rate limiting state
const rateLimits = new Map(); // ip -> { count, windowStart }
const RATE_LIMIT_WINDOW_MS = 60000; // 1 minute window
const MAX_REQUESTS_PER_WINDOW = 100; // Bumped for simulation-friendly testing

// ==========================================
// CORE HASHING UTILITIES
// ==========================================

/**
 * Generate an MD5 hash for a given string.
 * MD5 is fast and distributes keys evenly, perfect for consistent hashing.
 */
function getHash(key) {
    return crypto.createHash('md5').update(key).digest('hex');
}

/**
 * Rebuilds the hash ring. Called on initialization and whenever
 * node weights change or a node's health status changes.
 */
function rebuildHashRing() {
    hashRing = [];
    hashToNodeMap.clear();

    for (const [nodeName, config] of Object.entries(nodesConfig)) {
        if (config.status === 'active') {
            // Determine virtual nodes based on weight
            const numVirtualNodes = config.weight * VIRTUAL_NODES_PER_WEIGHT;
            for (let i = 0; i < numVirtualNodes; i++) {
                const virtualNodeKey = `${nodeName}-VN-${i}`;
                const hash = getHash(virtualNodeKey);
                hashRing.push(hash);
                hashToNodeMap.set(hash, nodeName);
            }
        }
    }

    // Sort hashes alphabetically (hex strings) to form the "ring"
    hashRing.sort();
}

/**
 * Find the closest node on the ring using Binary Search
 * for O(log N) lookup time instead of O(N).
 */
function findNextNodeIndex(ipHash) {
    if (hashRing.length === 0) return -1;

    let left = 0;
    let right = hashRing.length - 1;
    let result = -1;

    while (left <= right) {
        let mid = Math.floor((left + right) / 2);
        if (hashRing[mid] >= ipHash) {
            result = mid;
            right = mid - 1; // Look left for a smaller matching hash
        } else {
            left = mid + 1; // Look right
        }
    }

    // If no hash in the ring is >= ipHash, wrap around to index 0
    return result === -1 ? 0 : result;
}

// ==========================================
// RATE LIMITER
// ==========================================

/**
 * Checks if an IP has exceeded the allowed request limit.
 */
function isRateLimited(ip) {
    const now = Date.now();
    let record = rateLimits.get(ip);

    if (!record) {
        record = { count: 0, windowStart: now };
        rateLimits.set(ip, record);
    }

    // Reset window if it has expired
    if (now - record.windowStart > RATE_LIMIT_WINDOW_MS) {
        record.windowStart = now;
        record.count = 1;
        return false;
    }

    if (record.count >= MAX_REQUESTS_PER_WINDOW) {
        return true; // Block request
    }

    record.count++;
    return false; // Allow request
}

// ==========================================
// REQUIRED BASE CODE & LOAD BALANCER
// ==========================================

function generateRandomIP() {
    return Array.from({ length: 4 }, () => Math.floor(Math.random() * 256)).join(".");
}

function identifyNode(ip, selectedNode) {
    console.log(`Incoming IP: ${ip} | Routed to: ${selectedNode}`);
}

/**
 * Main Load Balancer Logic
 */
function LoadBalancer(ip) {
    // 1. Rate Limiting Check
    if (isRateLimited(ip)) {
        console.log(`Incoming IP: ${ip} | BLOCKED (Rate Limited)`);
        return null;
    }

    if (hashRing.length === 0) {
        console.log(`Incoming IP: ${ip} | ERROR: No healthy nodes available`);
        return null;
    }

    // 2. Consistent Hashing Lookup
    const ipHash = getHash(ip);
    const index = findNextNodeIndex(ipHash);
    const targetHash = hashRing[index];
    const selectedNode = hashToNodeMap.get(targetHash);

    // 3. Update Metrics
    if (!nodeMetrics[selectedNode]) {
        nodeMetrics[selectedNode] = 0;
    }
    nodeMetrics[selectedNode]++;

    // 4. Log Output (Required Base Code Function)
    identifyNode(ip, selectedNode);
    return selectedNode;
}

function simulateTraffic(requestCount = 5) {
    console.log(`\n--- Starting Simulation (${requestCount} requests) ---`);
    for (let i = 0; i < requestCount; i++) {
        const ip = generateRandomIP();
        LoadBalancer(ip);
    }
    console.log("--- Simulation Complete ---\n");
}

// ==========================================
// EXPRESS API ENDPOINTS
// ==========================================

// 0. Root Route - Dashboard
app.get('/', (req, res) => {
    const activeNodes = Object.entries(nodesConfig)
        .filter(([, c]) => c.status === 'active')
        .map(([name]) => name);
    const deadNodes = Object.entries(nodesConfig)
        .filter(([, c]) => c.status === 'dead')
        .map(([name]) => name);

    res.send(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Load Balancer Dashboard</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: 'Segoe UI', system-ui, sans-serif; background: #0f172a; color: #e2e8f0; min-height: 100vh; padding: 2rem; }
        h1 { font-size: 2rem; margin-bottom: .5rem; background: linear-gradient(135deg, #38bdf8, #818cf8); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
        .subtitle { color: #94a3b8; margin-bottom: 2rem; }
        .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 1.5rem; margin-bottom: 2rem; }
        .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 1.5rem; }
        .card h2 { font-size: 1.1rem; color: #38bdf8; margin-bottom: 1rem; }
        .stat { display: flex; justify-content: space-between; padding: .5rem 0; border-bottom: 1px solid #334155; }
        .stat:last-child { border-bottom: none; }
        .badge { display: inline-block; padding: 2px 10px; border-radius: 9999px; font-size: .8rem; font-weight: 600; }
        .badge.active { background: #065f46; color: #6ee7b7; }
        .badge.dead { background: #7f1d1d; color: #fca5a5; }
        .endpoint { background: #0f172a; border-radius: 8px; padding: 1rem; margin-bottom: .75rem; font-family: monospace; font-size: .9rem; }
        .method { font-weight: 700; margin-right: .5rem; }
        .method.get { color: #4ade80; }
        .method.post { color: #facc15; }
        .desc { color: #94a3b8; font-family: 'Segoe UI', sans-serif; font-size: .85rem; margin-top: .25rem; }
        a { color: #38bdf8; text-decoration: none; }
        a:hover { text-decoration: underline; }
    </style>
</head>
<body>
    <h1>⚡ Load Balancer Dashboard</h1>
    <p class="subtitle">Consistent Hashing Ring &mdash; ${hashRing.length} virtual nodes</p>

    <div class="grid">
        <div class="card">
            <h2>Node Status</h2>
            ${Object.entries(nodesConfig).map(([name, cfg]) => `
                <div class="stat">
                    <span>${name} (weight: ${cfg.weight})</span>
                    <span class="badge ${cfg.status}">${cfg.status}</span>
                </div>
            `).join('')}
        </div>

        <div class="card">
            <h2>Request Metrics</h2>
            ${Object.keys(nodesConfig).map(name => `
                <div class="stat">
                    <span>${name}</span>
                    <span>${nodeMetrics[name] || 0} requests</span>
                </div>
            `).join('')}
        </div>

        <div class="card">
            <h2>Configuration</h2>
            <div class="stat"><span>Active Nodes</span><span>${activeNodes.length}</span></div>
            <div class="stat"><span>Dead Nodes</span><span>${deadNodes.length}</span></div>
            <div class="stat"><span>Rate Limit</span><span>${MAX_REQUESTS_PER_WINDOW} req/min per IP</span></div>
            <div class="stat"><span>Virtual Nodes / Weight</span><span>${VIRTUAL_NODES_PER_WEIGHT}</span></div>
        </div>
    </div>

    <div class="card">
        <h2>API Endpoints</h2>
        <div class="endpoint">
            <span class="method get">GET</span> <a href="/request?ip=192.168.1.100">/request?ip=192.168.1.100</a>
            <div class="desc">Route a specific IP through the load balancer (test sticky routing)</div>
        </div>
        <div class="endpoint">
            <span class="method get">GET</span> <a href="/metrics">/metrics</a>
            <div class="desc">JSON summary of per-node request counts and ring status</div>
        </div>
        <div class="endpoint">
            <span class="method post">POST</span> /simulate
            <div class="desc">Body: {"count": 10} &mdash; Simulate N random-IP requests (check terminal)</div>
        </div>
        <div class="endpoint">
            <span class="method post">POST</span> /health
            <div class="desc">Body: {"node": "Node-A", "status": "dead"} &mdash; Toggle node health</div>
        </div>
    </div>
</body>
</html>
    `);
});

// 1. Metrics API (Bonus Challenge)
// Returns per-node data in the shape the Next.js dashboard expects:
//   { "Node-A": { requests: N, status: "healthy"|"dead", weight: W }, ... }
app.get('/metrics', (req, res) => {
    const result = {};
    for (const [name, cfg] of Object.entries(nodesConfig)) {
        result[name] = {
            requests: nodeMetrics[name] || 0,
            status: cfg.status === 'active' ? 'healthy' : 'dead',
            weight: cfg.weight
        };
    }
    res.json(result);
});

// 2. Trigger Simulation
app.post('/simulate', (req, res) => {
    const { count = 5 } = req.body;
    simulateTraffic(count);
    res.json({ message: `Simulated ${count} requests. Check terminal logs.` });
});

// 3. Health Checks (Bonus Challenge) - Mark a node 'dead' or 'active'
app.post('/health', (req, res) => {
    const { node, status } = req.body;
    if (nodesConfig[node] && (status === 'active' || status === 'dead')) {
        nodesConfig[node].status = status;
        rebuildHashRing(); // Rebuild ring automatically
        res.json({
            message: `Node ${node} status updated to ${status}. Hash ring rebuilt.`,
            hashRingVirtualNodes: hashRing.length
        });
    } else {
        res.status(400).json({ error: "Invalid node or status. Use 'active' or 'dead'." });
    }
});

// 3b. Toggle Health endpoint — used by the Next.js dashboard
app.post('/toggle-health/:nodeId', (req, res) => {
    const { nodeId } = req.params;
    if (!nodesConfig[nodeId]) {
        return res.status(404).json({ error: `Node '${nodeId}' not found.` });
    }
    // Toggle between active ↔ dead
    nodesConfig[nodeId].status = nodesConfig[nodeId].status === 'active' ? 'dead' : 'active';
    rebuildHashRing();
    const newStatus = nodesConfig[nodeId].status === 'active' ? 'healthy' : 'dead';
    console.log(`[Health Toggle] ${nodeId} is now ${newStatus}`);
    res.json({ node: nodeId, status: newStatus, hashRingVirtualNodes: hashRing.length });
});

// 4. Manual Request Endpoint - Test consistent hashing and rate limiting per IP
app.get('/request', (req, res) => {
    // Allows overriding IP via query param for testing sticky routing and rate limits
    const ip = req.query.ip || req.ip || generateRandomIP();

    const routedNode = LoadBalancer(ip);

    if (!routedNode) {
        if (hashRing.length === 0) {
            return res.status(503).json({ error: "Service Unavailable: No healthy nodes" });
        }
        return res.status(429).json({ error: "Too Many Requests (Rate Limited)" });
    }

    res.json({
        message: "Request successfully routed",
        ip: ip,
        routedNode: routedNode
    });
});

// Initialize the hash ring before starting the server
rebuildHashRing();

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
    console.log(`🚀 Load Balancer simulation server running on http://localhost:${PORT}`);
    console.log(`Initial Hash Ring built with ${hashRing.length} virtual nodes.`);

    // Run an initial simulation of 10 requests automatically
    simulateTraffic(10);
});
