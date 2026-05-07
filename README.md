# Load Balancer Simulation with Consistent Hashing

This project implements a Node.js/Express-based Load Balancer simulation utilizing a **Consistent Hashing** algorithm. It solves the problem of sticky routing where an incoming IP address must always route to the same server node, while minimizing disruption if a node goes down or a new node is added.

## Why Consistent Hashing?
Standard modulo-based routing (`hash(ip) % num_nodes`) works until the number of nodes changes. If a node is added or removed, `num_nodes` changes, completely scrambling the routing table and breaking sticky sessions for almost all users. 

**Consistent Hashing** places both the nodes and the requested IPs onto a circular "Hash Ring". When a request comes in, the load balancer hashes the IP and finds the next closest node on the ring. 
* **Scalability:** When a node is removed or added, only the fraction of requests physically adjacent to that node on the ring are re-routed.
* **Sticky Routing:** As long as the ring topology doesn't change, the IP will always consistently map to the exact same node.

### Bonus Challenges Implemented
- **Virtual Nodes & Weighted Routing:** Nodes are placed on the ring multiple times (Virtual Nodes) based on their assigned `weight`. E.g., `Node-A` has a weight of 2, so it receives ~2x more traffic than `Node-B`.
- **Health Checks:** A node can be marked as `dead`. It is immediately pulled from the Hash Ring, routing its traffic gracefully to remaining active nodes.
- **Rate Limiting:** An in-memory rate limiter per IP address before hitting the balancer (max 5 requests per minute).
- **Metrics API:** Tracks and reports total requests served by each node.

## Setup Instructions

1. **Install Dependencies:**
   Ensure Node.js is installed. Then run:
   ```bash
   npm install
   ```

2. **Run the Server:**
   ```bash
   npm start
   ```
   *The server runs on `http://localhost:3000` and automatically performs a simulation of 10 random IP requests on startup.*

## API Endpoints & Testing with Postman/cURL

### 1. Trigger Traffic Simulation
Simulates `n` requests from random IP addresses. Look at the Node server console for output logs.
```bash
curl -X POST http://localhost:3000/simulate \
-H "Content-Type: application/json" \
-d '{"count": 5}'
```

### 2. Manual Request (Test Sticky Routing)
Send a request from a specific IP to see sticky routing in action.
```bash
# First request routes to a specific node
curl http://localhost:3000/request?ip=192.168.1.100

# Second request to the same IP will predictably route to the exact same node!
curl http://localhost:3000/request?ip=192.168.1.100
```

### 3. Test Rate Limiting
Hit the same IP 6 times in a row quickly. The 6th attempt will be blocked.
```bash
for i in {1..6}; do curl -s http://localhost:3000/request?ip=10.0.0.1; echo ""; done
```

### 4. Health Checks (Mark a node dead)
Simulate a node crash. Mark `Node-A` as `dead`.
```bash
curl -X POST http://localhost:3000/health \
-H "Content-Type: application/json" \
-d '{"node": "Node-A", "status": "dead"}'
```
*Note: Any IPs previously routed to Node-A will now seamlessly fallback to Node-B or Node-C. IPs already routing to Node-B/Node-C remain unaffected!*

### 5. Metrics API
View a summary of how many requests each node handled.
```bash
curl http://localhost:3000/metrics
```
