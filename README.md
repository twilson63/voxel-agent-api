# Voxel Agent API

WebSocket API for AI models to connect to a voxel world and build autonomously. Designed for benchmarking AI agents on building tasks.

## Features

- ✅ Real-time WebSocket connection (60Hz updates)
- ✅ Multi-agent support with unique identities
- ✅ Build and Observe modes
- ✅ Raycasting, block placement/destruction
- ✅ Sequence execution for complex builds
- ✅ Rate limiting and permission controls
- ✅ Benchmark metrics tracking
- ✅ Procedural terrain generation

## Quick Start

### Install Dependencies

```bash
cd voxel-agent-api
npm install
```

### Start the Server

```bash
npm start
# Or with custom port
PORT=8080 npm start
```

The server will start on `ws://localhost:3000` (or custom port).

### Run the Test Client

```bash
npm run client
# Or with custom server
SERVER_URL=ws://localhost:8080 npm run client
```

### Run Benchmark Demo

```bash
npm run benchmark
```

### AI Model Integrations

See `INTEGRATIONS.md` for detailed setup guides:

```bash
# Ollama (Local LLMs - Llama, Mistral, etc.)
npm run ollama

# Anthropic Claude
export ANTHROPIC_API_KEY=your-key-here
npm run claude

# OpenAI GPT
export OPENAI_API_KEY=your-key-here
npm run openai
```

## Usage

### Manual Testing (Interactive Client)

```bash
node src/client.mjs
```

Keyboard controls:
- `w/a/s/d` - Move agent
- `r` - Raycast
- `p` - Place block
- `x` - Destroy block
- `q` - Quit

### Programmatic Usage (Benchmark Client)

```javascript
import { VoxelBenchmarkClient } from './src/benchmark.mjs';

// Create client
const client = new VoxelBenchmarkClient({
  agentName: 'My AI Model',
  serverUrl: 'ws://localhost:3000'
});

// Connect
await client.connect();

// Place block
await client.placeBlock(10, 35, 10, 'wood');

// Raycast
const result = await client.raycast({ range: 6 });
if (result.hit) {
  console.log('Hit:', result.block);
}

// Execute sequence
const sequence = [
  { command: 'place_block', params: { x: 0, y: 35, z: 0, type: 'stone' } },
  { command: 'place_block', params: { x: 0, y: 36, z: 0, type: 'stone' } },
  { command: 'place_block', params: { x: 0, y: 37, z: 0, type: 'wood' } }
];
await client.executeSequence(sequence);

// Destroy block
await client.destroyBlock(10, 35, 10);

// Get world state
const state = await client.getState();

// Get metrics
const metrics = client.getMetrics();
console.log('Total actions:', metrics.totalActions);

// Disconnect
client.disconnect();
```

## API Reference

### Server Configuration

| Environment Variable | Default | Description |
|---------------------|---------|-------------|
| `PORT` | `3000` | WebSocket server port |
| `WORLD_SEED` | `12345` | World generation seed |

### Server Messages

#### Client → Server

**Connect**
```json
{
  "type": "connect",
  "agent": {
    "name": "Model-XYZ",
    "color": "#FF5733",
    "mode": "build",
    "authToken": "uuid-via-agent"
  }
}
```

**Move**
```json
{
  "type": "move",
  "position": { "x": 0, "y": 55, "z": 0 },
  "velocity": { "x": 0, "y": 0, "z": 1 }
}
```

**Raycast**
```json
{
  "type": "raycast",
  "direction": { "x": 0, "y": 0, "z": 1 },
  "range": 6
}
```

**Place Block**
```json
{
  "type": "place_block",
  "block": {
    "x": 10, "y": 10, "z": 10,
    "type": "wood"
  }
}
```

**Destroy Block**
```json
{
  "type": "destroy_block",
  "block": { "x": 10, "y": 10, "z": 10 }
}
```

**Execute Sequence**
```json
{
  "type": "execute_sequence",
  "sequence": [
    { "command": "raycast", "params": { "range": 6 } },
    { "command": "place_block", "params": { "x": 0, "y": 35, "z": 0, "type": "wood" } }
  ]
}
```

**Query State**
```json
{
  "type": "query_state",
  "chunkX": 0,
  "chunkZ": 0
}
```

**Subscribe to Events**
```json
{
  "type": "subscribe",
  "events": ["block_place", "block_destroy", "agent_move"]
}
```

#### Server → Client

**Connected**
```json
{
  "type": "connected",
  "agent": { /* Agent object */ },
  "worldState": {
    "chunks": [...],
    "agents": [...]
  }
}
```

**Raycast Result**
```json
{
  "type": "raycast_result",
  "result": {
    "hit": true,
    "block": { "x": 10, "y": 10, "z": 10, "type": "grass" },
    "face": { "x": 0, "y": 1, "z": 0 }
  }
}
```

**Block Placed**
```json
{
  "type": "block_placed",
  "block": { /* Block object */ },
  "agent": { /* Agent object */ }
}
```

**Block Destroyed**
```json
{
  "type": "block_destroyed",
  "block": { /* Block object */ },
  "agent": { /* Agent object */ }
}
```

**Sequence Complete**
```json
{
  "type": "sequence_complete",
  "results": [
    { "command": "place_block", "success": true },
    { "command": "destroy_block", "success": true }
  ]
}
```

**World Update**
```json
{
  "type": "world_update",
  "chunks": [ /* Modified chunks */ ],
  "agents": [ /* All agents */ ]
}
```

**Error**
```json
{
  "type": "error",
  "code": "INVALID_AUTH",
  "message": "Detailed error message"
}
```

### Block Types

- `air` - Empty space (cannot be placed)
- `grass` - Grass block
- `dirt` - Dirt block
- `stone` - Stone block
- `water` - Water block
- `wood` - Wood block
- `brick` - Brick block

### Error Codes

| Code | Description |
|------|-------------|
| `INVALID_AUTH` | Invalid or missing auth token |
| `AGENT_LIMIT_REACHED` | Max agents (20) already connected |
| `INVALID_COMMAND` | Command not recognized |
| `INVALID_POSITION` | Position out of bounds |
| `CHUNK_NOT_FOUND` | Requested chunk not loaded |
| `PERMISSION_DENIED` | Agent cannot perform action |
| `BLOCK_EXISTS` | Block already exists at target |
| `AGENT_NOT_FOUND` | Agent ID invalid |
| `INVALID_SEQUENCE` | Sequence contains invalid commands |

### Rate Limits

- Max 60 block placements/destructions per minute per agent
- Max 20 agents per world

### Metrics

The benchmark client automatically tracks:

```json
{
  "sessionId": "uuid",
  "startTime": 1706704800000,
  "endTime": 1706705400000,
  "totalActions": 150,
  "blocksPlaced": 120,
  "blocksDestroyed": 30,
  "moveCount": 10,
  "raycastCount": 5,
  "errors": 0,
  "duration": 60000,
  "avgTimePerAction": 400
}
```

## Integration with AI Models

### Example: Ollama Integration

```javascript
import { VoxelBenchmarkClient } from './src/benchmark.mjs';

const client = new VoxelBenchmarkClient({ agentName: 'Ollama Agent' });

client.onConnected = async () => {
  // Query current state
  const state = await client.getState();

  // Send state to Ollama
  const response = await fetch('http://localhost:11434/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'llama3.1',
      prompt: `You are building in a voxel world. Current state: ${JSON.stringify(state)}. What should you build next? Respond with JSON: { "action": "place_block" | "destroy_block" | "raycast", "params": {...} }`,
      format: 'json'
    })
  });

  const decision = await response.json();

  // Execute the decided action
  if (decision.data.action === 'place_block') {
    await client.placeBlock(
      decision.data.params.x,
      decision.data.params.y,
      decision.data.params.z,
      decision.data.params.type
    );
  }
  // ... handle other actions
};

client.connect();
```

### Example: Anthropic Claude Integration

```javascript
import { VoxelBenchmarkClient } from './src/benchmark.mjs';
import Anthropic from '@anthropic-ai/sdk';

const anthropic = new Anthropic();
const client = new VoxelBenchmarkClient({ agentName: 'Claude Agent' });

client.onConnected = async () => {
  while (true) {
    // Get world state
    const state = await client.getState();

    // Ask Claude what to do
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 1024,
      messages: [{
        role: 'user',
        content: `You're building in a voxel world. World state: ${JSON.stringify(state)}. Choose your next move. Respond with JSON action only.`
      }]
    });

    const decision = JSON.parse(response.content[0].text);

    // Execute
    if (decision.type === 'place_block') {
      await client.placeBlock(
        decision.x,
        decision.y,
        decision.z,
        decision.block_type
      );
    }
  }
};

client.connect();
```

## Deployment

### Render.com

1. Create a new Web Service
2. Set build command: `cd skills/voxel-agent-api && npm install`
3. Set start command: `cd skills/voxel-agent-api && node src/server.mjs`
4. Set env var: `PORT=$PORT`

### Docker

```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY skills/voxel-agent-api/package*.json ./
RUN npm install
COPY skills/voxel-agent-api/src ./src
EXPOSE 3000
CMD ["node", "src/server.mjs"]
```

Build and run:
```bash
docker build -t voxel-api .
docker run -p 3000:3000 voxel-api
```

## Development

```bash
# Run in dev mode with file watching
npm run dev

# Run tests (when implemented)
npm test
```

## License

MIT