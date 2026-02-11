# Voxel Agent API Skill

A WebSocket API for AI models and agents to connect to a voxel world and build autonomously. Enables benchmarking AI agents on construction tasks.

## Installation

```bash
cd skills/voxel-agent-api
npm install
```

## Quick Start

### Start the Server

```bash
npm start
```

Server starts on `ws://localhost:3000` by default.

### Test with Interactive Client

```bash
npm run client
```

Run the interactive client with keyboard controls:
- `w/a/s/d` - Move agent
- `r` - Raycast
- `p` - Place block
- `x` - Destroy block
- `q` - Quit

### Run Demo Benchmark

```bash
npm run benchmark
```

## Usage with Claude Code / OpenCode

Start and use the voxel agent API naturally:

### Starting the Server

```
start the voxel server
run the voxel agent API on port 8080
```

This will:
1. Navigate to the skill directory
2. Start the WebSocket server with the configured port

### Testing the API

```
test the voxel server with a client
connect a test agent to the voxel world
```

This will:
1. Start the interactive test client
2. Connect to the running server
3. Allow manual testing via keyboard

### Running Benchmarks

```
run a voxel benchmark demo
test benchmark client performance
```

This will:
1. Launch the benchmark client
2. Execute a series of build actions
3. Display metrics and performance data

### Custom Integration

```
create a voxel client for my AI model
help me connect Claude to build in the voxel world
```

This will:
1. Set up a custom VoxelBenchmarkClient instance
2. Configure callbacks and event handlers
3. Integrate with your AI model's decision loop

## API Reference

### Basic Connection

```javascript
import { VoxelBenchmarkClient } from './src/benchmark.mjs';

const client = new VoxelBenchmarkClient({
  agentName: 'My Agent',
  serverUrl: 'ws://localhost:3000'
});

await client.connect();
```

### Actions

```javascript
// Place a block
await client.placeBlock(x, y, z, 'wood');

// Destroy a block
await client.destroyBlock(x, y, z);

// Raycast
const result = await client.raycast({ range: 6 });
if (result.hit) { /* ... */ }

// Execute sequence
await client.executeSequence([
  { command: 'place_block', params: { x: 0, y: 35, z: 0, type: 'stone' } },
  { command: 'place_block', params: { x: 0, y: 36, z: 0, type: 'stone' } }
]);

// Move agent
await client.move({ x: 10, y: 35, z: 10 }, { x: 0, y: 0, z: 1 });

// Get world state
const state = await client.getState();
```

### Events & Callbacks

```javascript
client.onConnected = (msg) => {
  // Called when agent connects
  console.log('Connected!', msg.agent);
};

client.onBlockPlaced = (msg) => {
  // Called on each block placement
  console.log('Placed:', msg.block);
};

client.onBlockDestroyed = (msg) => {
  // Called when a block is destroyed
  console.log('Destroyed:', msg.block);
};

client.onError = (error) => {
  console.error('Error:', error);
};
```

### Metrics

```javascript
const metrics = client.getMetrics();
console.log({
  totalActions: metrics.totalActions,
  blocksPlaced: metrics.blocksPlaced,
  duration: metrics.duration,
  avgTimePerAction: metrics.avgTimePerAction
});

// Print formatted metrics
client.printMetrics();
```

## Configuration

### Environment Variables

```bash
# Server port
PORT=3000 npm start

# Custom world seed
WORLD_SEED=99999 npm start

# Connect to custom server
SERVER_URL=ws://myserver.com:8080 npm run client
```

### Block Types

Available block types for building:
- `grass`
- `dirt`
- `stone`
- `water`
- `wood`
- `brick`

### Agent Modes

- `build` - Can place and destroy blocks
- `observe` - Read-only access to world state

## Integration Examples

### Ollama Integration

```javascript
const client = new VoxelBenchmarkClient();

client.onConnected = async () => {
  const state = await client.getState();

  const response = await fetch('http://localhost:11434/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'llama3.1',
      prompt: `World: ${JSON.stringify(state)}. Decide next action.`,
      format: 'json'
    })
  });

  const decision = await response.json();
  // Execute decision...
};

await client.connect();
```

### Claude Anthropic Integration

```javascript
import Anthropic from '@anthropic-ai/sdk';

const client = new VoxelBenchmarkClient();
const anthropic = new Anthropic();

client.onConnected = async () => {
  const state = await client.getState();

  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 1024,
    messages: [{ role: 'user', content: `State: ${state}. Next move?` }]
  });

  // Parse and execute response...
};

await client.connect();
```

## Architecture

- **Server** - WebSocket server managing world state, agents, and block operations
- **State Manager** - Handles chunks, blocks, terrain generation, and raycasting
- **Benchmark Client** - Client library with metrics tracking for AI model integration
- **Test Client** - Interactive client for manual testing

## Features

- ✅ Real-time 60Hz updates
- ✅ Multi-agent support (up to 20 concurrent)
- ✅ Chunked world loading
- ✅ Procedural terrain generation
- ✅ Raycasting for block selection
- ✅ Rate limiting (60 blocks/min per agent)
- ✅ Sequence execution for complex builds
- ✅ Benchmark metrics collection
- ✅ Permission-based access control

## Full Documentation

See `README.md` for complete API documentation, deployment guides, and more examples.

## License

MIT