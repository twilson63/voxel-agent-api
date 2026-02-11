#!/usr/bin/env node

/**
 * Voxel Agent WebSocket Server
 * Real-time API for AI agents to build in voxel world
 */

import { WebSocketServer } from 'ws';
import { WorldState, BLOCK_TYPES } from './state.mjs';

const PORT = process.env.PORT || 3000;
const WORLD_SEED = process.env.WORLD_SEED || 12345;

// Configuration
const MAX_AGENTS = 20;
const MAX_BLOCKS_PER_MINUTE = 60;
const UPDATE_INTERVAL_MS = 1000 / 60; // 60Hz

const world = new WorldState(parseInt(WORLD_SEED));

// Track rate limits per agent
const agentRateLimits = new Map();

// Error codes
const ERROR_CODES = {
  INVALID_AUTH: 'INVALID_AUTH',
  AGENT_LIMIT_REACHED: 'AGENT_LIMIT_REACHED',
  INVALID_COMMAND: 'INVALID_COMMAND',
  INVALID_POSITION: 'INVALID_POSITION',
  CHUNK_NOT_FOUND: 'CHUNK_NOT_FOUND',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  BLOCK_EXISTS: 'BLOCK_EXISTS',
  AGENT_NOT_FOUND: 'AGENT_NOT_FOUND',
  INVALID_SEQUENCE: 'INVALID_SEQUENCE'
};

// WebSocket server
const wss = new WebSocketServer({ port: PORT });

console.log(`🌍 Voxel Agent Server started on port ${PORT}`);
console.log(`📊 World seed: ${WORLD_SEED}`);

// Send error to client
function sendError(ws, code, message) {
  ws.send(JSON.stringify({
    type: 'error',
    code,
    message
  }));
}

// Broadcast to all clients or specific agent
function broadcast(message, excludeWs = null) {
  const data = JSON.stringify(message);
  for (const client of wss.clients) {
    if (client !== excludeWs && client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  }
}

// Check rate limit
function checkRateLimit(agentId) {
  const now = Date.now();
  const limit = agentRateLimits.get(agentId) || { count: 0, resetTime: now + 60000 };

  if (now > limit.resetTime) {
    limit.count = 0;
    limit.resetTime = now + 60000;
  }

  if (limit.count >= MAX_BLOCKS_PER_MINUTE) {
    return false;
  }

  limit.count++;
  agentRateLimits.set(agentId, limit);
  return true;
}

// Handle client connection
wss.on('connection', (ws, req) => {
  let agent = null;
  let subscribedEvents = [];

  console.log('🔌 New connection from', req.socket.remoteAddress);

  ws.on('message', (data) => {
    try {
      const message = JSON.parse(data.toString());
      handleMessage(ws, message);
    } catch (error) {
      console.error('❌ Error handling message:', error);
      sendError(ws, ERROR_CODES.INVALID_COMMAND, 'Invalid message format');
    }
  });

  function handleMessage(ws, message) {
    if (!message || !message.type) {
      sendError(ws, ERROR_CODES.INVALID_COMMAND, 'Missing message type');
      return;
    }

    switch (message.type) {
      case 'connect':
        handleConnect(ws, message);
        break;

      case 'move':
        handleMove(ws, message);
        break;

      case 'raycast':
        handleRaycast(ws, message);
        break;

      case 'place_block':
        handlePlaceBlock(ws, message);
        break;

      case 'destroy_block':
        handleDestroyBlock(ws, message);
        break;

      case 'execute_sequence':
        handleExecuteSequence(ws, message);
        break;

      case 'query_state':
        handleQueryState(ws, message);
        break;

      case 'subscribe':
        handleSubscribe(ws, message);
        break;

      case 'start_benchmark':
        handleStartBenchmark(ws, message);
        break;

      default:
        sendError(ws, ERROR_CODES.INVALID_COMMAND, `Unknown command: ${message.type}`);
    }
  }

  function handleConnect(ws, message) {
    const { agent: agentData } = message;

    if (!agentData) {
      sendError(ws, ERROR_CODES.INVALID_COMMAND, 'Missing agent data');
      return;
    }

    const { name, color, mode, authToken } = agentData;

    if (!authToken) {
      sendError(ws, ERROR_CODES.INVALID_AUTH, 'Missing auth token');
      return;
    }

    // Check if already connected
    const existing = world.getAgent(authToken);
    if (existing) {
      sendError(ws, ERROR_CODES.INVALID_AUTH, 'Agent already connected');
      return;
    }

    // Check agent limit
    if (world.agents.size >= MAX_AGENTS) {
      sendError(ws, ERROR_CODES.AGENT_LIMIT_REACHED, 'Maximum agents reached');
      return;
    }

    // Validate colors
    const validColor = color && /^#[0-9A-Fa-f]{6}$/.test(color) ? color : '#' +
      '0123456789ABCDEF'.split('').sort(() => Math.random() - 0.5).slice(0, 6).join('');

    const validMode = mode === 'observe' ? 'observe' : 'build';

    // Create agent
    agent = {
      id: crypto.randomUUID(),
      name: name || 'Unknown',
      color: validColor,
      mode: validMode,
      authToken,
      position: world.findSpawnPosition(),
      velocity: { x: 0, y: 0, z: 0 },
      chunkX: 0,
      chunkZ: 0,
      created_at: Date.now()
    };

    world.addAgent(agent);

    console.log(`✅ Agent connected: ${agent.name} (${agent.id})`);

    // Send initial state
    ws.send(JSON.stringify({
      type: 'connected',
      agent,
      worldState: world.getWorldStateSnapshot()
    }));

    // Broadcast to other agents
    broadcast({
      type: 'agent_joined',
      agent
    }, ws);
  }

  function handleMove(ws, message) {
    if (!agent) {
      sendError(ws, ERROR_CODES.AGENT_NOT_FOUND, 'Not connected');
      return;
    }

    const { position, velocity } = message;

    if (position) {
      // Validate position
      if (typeof position.x !== 'number' || typeof position.y !== 'number' || typeof position.z !== 'number') {
        sendError(ws, ERROR_CODES.INVALID_POSITION, 'Invalid position format');
        return;
      }

      agent.position = { ...position };
    }

    if (velocity) {
      agent.velocity = { ...velocity };
    }

    // Update chunk position
    agent.chunkX = Math.floor(agent.position.x / 16);
    agent.chunkZ = Math.floor(agent.position.z / 16);

    world.updateAgent(agent.id, {
      position: agent.position,
      velocity: agent.velocity,
      chunkX: agent.chunkX,
      chunkZ: agent.chunkZ
    });

    ws.send(JSON.stringify({
      type: 'moved',
      agent
    }));

    // Broadcast movement if subscribed
    if (subscribedEvents.includes('agent_move')) {
      broadcast({
        type: 'agent_moved',
        agentId: agent.id,
        position: agent.position
      });
    }
  }

  function handleRaycast(ws, message) {
    if (!agent) {
      sendError(ws, ERROR_CODES.AGENT_NOT_FOUND, 'Not connected');
      return;
    }

    const range = message.range || 6;
    const start = agent.position;

    // Default to looking forward
    const dirX = message.direction?.x || agent.velocity.x || 0;
    const dirY = message.direction?.y || agent.velocity.y || 0;
    const dirZ = message.direction?.z || agent.velocity.z || 1;

    const result = world.raycast(
      Math.floor(start.x),
      Math.floor(start.y),
      Math.floor(start.z),
      dirX,
      dirY,
      dirZ,
      range
    );

    ws.send(JSON.stringify({
      type: 'raycast_result',
      result
    }));
  }

  function handlePlaceBlock(ws, message) {
    if (!agent) {
      sendError(ws, ERROR_CODES.AGENT_NOT_FOUND, 'Not connected');
      return;
    }

    if (agent.mode !== 'build') {
      sendError(ws, ERROR_CODES.PERMISSION_DENIED, 'Agent is in observe mode');
      return;
    }

    if (!checkRateLimit(agent.id)) {
      sendError(ws, ERROR_CODES.PERMISSION_DENIED, 'Rate limit exceeded');
      return;
    }

    const { block, face } = message;

    if (!block) {
      sendError(ws, ERROR_CODES.INVALID_COMMAND, 'Missing block data');
      return;
    }

    // Validate block type
    if (!BLOCK_TYPES.includes(block.type)) {
      sendError(ws, ERROR_CODES.INVALID_COMMAND, `Invalid block type: ${block.type}`);
      return;
    }

    // Validate position
    if (typeof block.x !== 'number' || typeof block.y !== 'number' || typeof block.z !== 'number') {
      sendError(ws, ERROR_CODES.INVALID_POSITION, 'Invalid position format');
      return;
    }

    // Check if block already exists
    const existing = world.getBlock(block.x, block.y, block.z);
    if (existing) {
      sendError(ws, ERROR_CODES.BLOCK_EXISTS, 'Block already exists at position');
      return;
    }

    // Place block
    const success = world.setBlock(block.x, block.y, block.z, block.type, agent.id);

    if (!success) {
      sendError(ws, ERROR_CODES.CHUNK_NOT_FOUND, 'Could not access chunk');
      return;
    }

    ws.send(JSON.stringify({
      type: 'block_placed',
      block: { ...block },
      agent
    }));

    // Broadcast block event if subscribed
    if (subscribedEvents.includes('block_place')) {
      broadcast({
        type: 'block_event',
        event: {
          type: 'place',
          block: { ...block },
          agentId: agent.id,
          timestamp: Date.now()
        }
      });
    }

    console.log(`🧱 ${agent.name} placed ${block.type} at (${block.x}, ${block.y}, ${block.z})`);
  }

  function handleDestroyBlock(ws, message) {
    if (!agent) {
      sendError(ws, ERROR_CODES.AGENT_NOT_FOUND, 'Not connected');
      return;
    }

    if (agent.mode !== 'build') {
      sendError(ws, ERROR_CODES.PERMISSION_DENIED, 'Agent is in observe mode');
      return;
    }

    if (!checkRateLimit(agent.id)) {
      sendError(ws, ERROR_CODES.PERMISSION_DENIED, 'Rate limit exceeded');
      return;
    }

    const { block } = message;

    if (!block) {
      sendError(ws, ERROR_CODES.INVALID_COMMAND, 'Missing block data');
      return;
    }

    // Check if block exists
    const existing = world.getBlock(block.x, block.y, block.z);
    if (!existing) {
      sendError(ws, ERROR_CODES.CHUNK_NOT_FOUND, 'No block at position');
      return;
    }

    // Remove block
    const success = world.removeBlock(block.x, block.y, block.z, agent.id);

    if (!success) {
      sendError(ws, ERROR_CODES.CHUNK_NOT_FOUND, 'Could not access chunk');
      return;
    }

    ws.send(JSON.stringify({
      type: 'block_destroyed',
      block: existing,
      agent
    }));

    // Broadcast block event if subscribed
    if (subscribedEvents.includes('block_destroy')) {
      broadcast({
        type: 'block_event',
        event: {
          type: 'destroy',
          block: existing,
          agentId: agent.id,
          timestamp: Date.now()
        }
      });
    }

    console.log(`💥 ${agent.name} destroyed block at (${block.x}, ${block.y}, ${block.z})`);
  }

  function handleExecuteSequence(ws, message) {
    if (!agent) {
      sendError(ws, ERROR_CODES.AGENT_NOT_FOUND, 'Not connected');
      return;
    }

    const { sequence } = message;

    if (!Array.isArray(sequence)) {
      sendError(ws, ERROR_CODES.INVALID_COMMAND, 'Sequence must be an array');
      return;
    }

    const results = [];

    for (const item of sequence) {
      const { command, params } = item;

      switch (command) {
        case 'raycast':
          // Raycast doesn't modify state, so we can execute it
          const r = world.raycast(
            Math.floor(agent.position.x),
            Math.floor(agent.position.y),
            Math.floor(agent.position.z),
            params.direction?.x || 0,
            params.direction?.y || 0,
            params.direction?.z || 1,
            params.range || 6
          );
          results.push({ command, result: r });
          break;

        case 'place_block': {
          const success = world.setBlock(
            params.x || agent.position.x,
            params.y || agent.position.y,
            params.z || agent.position.z,
            params.type,
            agent.id
          );
          results.push({ command, success });
          break;
        }

        case 'destroy_block': {
          const success = world.removeBlock(
            params.x,
            params.y,
            params.z,
            agent.id
          );
          results.push({ command, success });
          break;
        }

        case 'move':
          if (params.position) {
            agent.position = { ...params.position };
            world.updateAgent(agent.id, { position: agent.position });
          }
          results.push({ command, position: agent.position });
          break;

        default:
          results.push({ command, error: 'Unknown command' });
      }
    }

    ws.send(JSON.stringify({
      type: 'sequence_complete',
      results
    }));
  }

  function handleQueryState(ws, message) {
    if (!agent) {
      sendError(ws, ERROR_CODES.AGENT_NOT_FOUND, 'Not connected');
      return;
    }

    const { chunkX, chunkZ } = message;

    if (chunkX !== undefined && chunkZ !== undefined) {
      // Query specific chunks
      const chunk = world.getChunkAt(chunkX, chunkZ);
      ws.send(JSON.stringify({
        type: 'world_state',
        chunks: [chunk],
        agents: Array.from(world.agents.values())
      }));
    } else {
      // Query all modified chunks
      ws.send(JSON.stringify({
        type: 'world_state',
        chunks: world.getModifiedChunks(),
        agents: Array.from(world.agents.values())
      }));
    }
  }

  function handleSubscribe(ws, message) {
    if (!agent) {
      sendError(ws, ERROR_CODES.AGENT_NOT_FOUND, 'Not connected');
      return;
    }

    const { events } = message;

    if (!Array.isArray(events)) {
      sendError(ws, ERROR_CODES.INVALID_COMMAND, 'Events must be an array');
      return;
    }

    const validEvents = ['block_place', 'block_destroy', 'agent_move'];
    subscribedEvents = events.filter(e => validEvents.includes(e));

    ws.send(JSON.stringify({
      type: 'subscribed',
      events: subscribedEvents,
      agent
    }));

    console.log(`📡 ${agent.name} subscribed to: ${subscribedEvents.join(', ')}`);
  }

  function handleStartBenchmark(ws, message) {
    // Placeholder for benchmark initialization
    ws.send(JSON.stringify({
      type: 'benchmark_started',
      sessionId: crypto.randomUUID(),
      task: message.task,
      startTime: Date.now()
    }));
  }

  ws.on('close', () => {
    if (agent) {
      console.log(`🔌 Agent disconnected: ${agent.name}`);
      world.removeAgent(agent.id);
      broadcast({
        type: 'agent_left',
        agentId: agent.id
      });
    }
  });

  ws.on('error', (error) => {
    console.error('❌ WebSocket error:', error);
  });
});

// World update loop
setInterval(() => {
  const modifiedChunks = world.getModifiedChunks();

  if (modifiedChunks.length > 0) {
    broadcast({
      type: 'world_update',
      chunks: modifiedChunks,
      agents: Array.from(world.agents.values())
    });

    world.clearDirtyFlags();
  }
}, UPDATE_INTERVAL_MS);

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n🛑 Shutting down server...');
  wss.close(() => {
    console.log('✅ Server stopped');
    process.exit(0);
  });
});

export { WorldState };