#!/usr/bin/env node

/**
 * Voxel Agent Server
 * WebSocket server for multiple agents to connect and build in a shared voxel world
 */

import { WebSocketServer } from 'ws';
import { createServer } from 'http';
import { generateId } from './chunk-serializer.js';
import { WorldState } from './state-manager.js';

const PORT = process.env.PORT || 3000;
const MAX_AGENTS = parseInt(process.env.MAX_AGENTS || '20');
const CHUNK_SERIALIZATION_ENABLED = process.env.CHUNK_SERIALIZATION !== 'false';

class Agent {
  constructor(id, name, color, mode, authToken) {
    this.id = id;
    this.name = name;
    this.color = color;
    this.mode = mode; // 'build' | 'observe'
    this.authToken = authToken;
    this.position = { x: 0, y: 55, z: 0 };
    this.chunkX = 0;
    this.chunkZ = 0;
    this.createdAt = Date.now();
  }

  toJSON() {
    return {
      id: this.id,
      name: this.name,
      color: this.color,
      mode: this.mode,
      position: this.position,
      chunkX: this.chunkX,
      chunkZ: this.chunkZ,
      createdAt: this.createdAt
    };
  }
}

class AgentManager {
  constructor() {
    this.agents = new Map();
    this.tokens = new Map();
  }

  register(agent) {
    if (this.agents.size >= MAX_AGENTS) {
      throw new Error('AGENT_LIMIT_REACHED');
    }

    this.agents.set(agent.id, agent);
    this.tokens.set(agent.authToken, agent.id);
    return agent;
  }

  unregister(token) {
    const agentId = this.tokens.get(token);
    if (agentId) {
      this.agents.delete(agentId);
      this.tokens.delete(token);
    }
  }

  getAgent(token) {
    const agentId = this.tokens.get(token);
    return agentId ? this.agents.get(agentId) : null;
  }

  getAllAgents() {
    return Array.from(this.agents.values()).map(a => a.toJSON());
  }

  getAgentById(id) {
    return this.agents.get(id);
  }
}

const agentManager = new AgentManager();
const worldState = new WorldState();

const httpServer = createServer();
const wss = new WebSocketServer({
  server: httpServer,
  path: '/voxel',
  perMessageDeflate: false
});

// Broadcast function
function broadcast(type, data) {
  const message = JSON.stringify({ type, ...data });
  wss.clients.forEach(client => {
    if (client.readyState === WebSocketServer.OPEN) {
      client.send(message);
    }
  });
}

// Handle WebSocket connection
wss.on('connection', (ws, req) => {
  console.log('Agent connected');

  ws.on('message', (data) => {
    try {
      const message = JSON.parse(data.toString());

      switch (message.type) {
        case 'connect':
          handleConnect(ws, message.agent);
          break;
        case 'move':
          handleMove(ws, message);
          break;
        case 'raycast':
          handleRaycast(ws);
          break;
        case 'place_block':
          handlePlaceBlock(ws, message.block, message.face);
          break;
        case 'destroy_block':
          handleDestroyBlock(ws, message.block);
          break;
        case 'execute_sequence':
          handleExecuteSequence(ws, message.sequence);
          break;
        case 'query_state':
          handleQueryState(ws, message.chunkX, message.chunkZ);
          break;
        case 'subscribe':
          handleSubscribe(ws, message.events);
          break;
        default:
          sendError(ws, 'INVALID_COMMAND', `Unknown command: ${message.type}`);
      }
    } catch (error) {
      console.error('Error handling message:', error);
      sendError(ws, 'INVALID_COMMAND', error.message);
    }
  });

  ws.on('close', () => {
    const agent = getAgentFromWS(ws);
    if (agent) {
      console.log(`Agent disconnected: ${agent.name}`);
      agentManager.unregister(agent.authToken);
      broadcast('agent_left', { agentId: agent.id });

      // Remove agent from world state
      worldState.removeAgent(agent.id);
    }
  });

  ws.on('error', (error) => {
    console.error('WebSocket error:', error);
  });
});

function getAgentFromWS(ws) {
  return ws.agentData;
}

function handleConnect(ws, agentData) {
  const { name, color, mode, authToken } = agentData;

  if (!authToken || typeof authToken !== 'string') {
    sendError(ws, 'INVALID_AUTH', 'Missing or invalid auth token');
    return;
  }

  if (!name || typeof name !== 'string') {
    sendError(ws, 'INVALID_AUTH', 'Invalid agent name');
    return;
  }

  try {
    // Check if token already in use
    if (agentManager.getAgent(authToken)) {
      sendError(ws, 'INVALID_AUTH', 'Auth token already in use');
      return;
    }

    const agent = new Agent(
      generateId(),
      name,
      color || '#FF5733',
      mode || 'build',
      authToken
    );

    // Spawn at random valid position
    agent.position = worldState.getSpawnPosition();
    agent.chunkX = Math.floor(agent.position.x / 16);
    agent.chunkZ = Math.floor(agent.position.z / 16);

    // Add to world state
    worldState.addAgent(agent);

    // Register agent
    agentManager.register(agent);

    // Store agent on WebSocket
    ws.agentData = agent;

    console.log(`Agent joined: ${agent.name} (${agent.id})`);

    // Send initial world state
    const chunks = worldState.getChunksInRange(
      agent.chunkX,
      agent.chunkZ,
      2  // Load 2 chunks around
    );

    send(ws, 'connected', {
      agent: agent.toJSON(),
      worldState: {
        chunks: chunks.map(c => worldState.serializeChunk(c)),
        agents: agentManager.getAllAgents()
      }
    });

    // Notify others
    broadcast('agent_joined', { agent: agent.toJSON() });

  } catch (error) {
    if (error.message === 'AGENT_LIMIT_REACHED') {
      sendError(ws, 'AGENT_LIMIT_REACHED', `Maximum agents (${MAX_AGENTS}) reached`);
    } else {
      sendError(ws, 'INVALID_AUTH', error.message);
    }
  }
}

function handleMove(ws, message) {
  const agent = getAgentFromWS(ws);
  if (!agent) return;

  const { position, velocity } = message;

  if (!position || typeof position.x !== 'number') {
    sendError(ws, 'INVALID_COMMAND', 'Invalid position');
    return;
  }

  // Validate bounds (0-63 on Y)
  const maxX = 255 * 16;
  const maxZ = 255 * 16;

  if (position.x < 0 || position.x > maxX || position.z < 0 || position.z > maxZ) {
    sendError(ws, 'INVALID_POSITION', 'Position out of bounds');
    return;
  }

  // Update position
  agent.position = { ...position };
  agent.chunkX = Math.floor(agent.position.x / 16);
  agent.chunkZ = Math.floor(agent.position.z / 16);

  // Update in world state
  worldState.updateAgentPosition(agent.id, agent.position);

  // Send update
  send(ws, 'moved', { agent: agent.toJSON() });

  // Broadcast to others
  broadcast('world_update', {
    agents: agentManager.getAllAgents()
  });
}

function handleRaycast(ws) {
  const agent = getAgentFromWS(ws);
  if (!agent) return;

  const result = worldState.raycast(agent.position);

  send(ws, 'raycast_result', {
    result: result
  });
}

function handlePlaceBlock(ws, block, face) {
  const agent = getAgentFromWS(ws);
  if (!agent) return;

  if (!block || typeof block.x !== 'number' || !block.type) {
    sendError(ws, 'INVALID_COMMAND', 'Invalid block data');
    return;
  }

  // Validate block position (within world bounds)
  const maxX = 255 * 16;
  const maxZ = 255 * 16;

  if (block.x < 0 || block.x > maxX || block.y < 0 || block.y > 63 || block.z < 0 || block.z > maxZ) {
    sendError(ws, 'INVALID_POSITION', 'Block position out of bounds');
    return;
  }

  // Place block
  const success = worldState.placeBlock(agent.id, block.x, block.y, block.z, block.type);

  if (!success) {
    sendError(ws, 'INVALID_COMMAND', 'Failed to place block');
    return;
  }

  // Update agent's visible chunks
  const chunkX = Math.floor(block.x / 16);
  const chunkZ = Math.floor(block.z / 16);

  send(ws, 'block_placed', {
    block: {
      x: block.x,
      y: block.y,
      z: block.z,
      type: block.type
    },
    agent: agent.toJSON()
  });

  // Notify others
  broadcast('world_update', {
    chunks: [worldState.serializeChunk(chunkX, chunkZ)],
    agents: agentManager.getAllAgents()
  });

  broadcast('block_event', {
    event: {
      type: 'place',
      block: {
        x: block.x,
        y: block.y,
        z: block.z,
        type: block.type
      },
      agentId: agent.id,
      timestamp: Date.now()
    }
  });
}

function handleDestroyBlock(ws, block) {
  const agent = getAgentFromWS(ws);
  if (!agent) return;

  if (!block || typeof block.x !== 'number' || typeof block.y !== 'number' || typeof block.z !== 'number') {
    sendError(ws, 'INVALID_COMMAND', 'Invalid block data');
    return;
  }

  // Destroy block
  const success = worldState.destroyBlock(agent.id, block.x, block.y, block.z);

  if (!success) {
    sendError(ws, 'INVALID_COMMAND', 'Failed to destroy block (not found)');
    return;
  }

  // Update agent's visible chunks
  const chunkX = Math.floor(block.x / 16);
  const chunkZ = Math.floor(block.z / 16);

  send(ws, 'block_destroyed', {
    block: {
      x: block.x,
      y: block.y,
      z: block.z
    },
    agent: agent.toJSON()
  });

  // Notify others
  broadcast('world_update', {
    chunks: [worldState.serializeChunk(chunkX, chunkZ)],
    agents: agentManager.getAllAgents()
  });

  broadcast('block_event', {
    event: {
      type: 'destroy',
      block: {
        x: block.x,
        y: block.y,
        z: block.z
      },
      agentId: agent.id,
      timestamp: Date.now()
    }
  });
}

function handleExecuteSequence(ws, sequence) {
  const agent = getAgentFromWS(ws);
  if (!agent) return;

  if (!Array.isArray(sequence)) {
    sendError(ws, 'INVALID_COMMAND', 'Invalid sequence');
    return;
  }

  const results = [];

  for (const command of sequence) {
    const result = executeCommand(agent, command);
    results.push({
      command: command,
      success: result.success,
      error: result.error,
      data: result.data
    });
  }

  send(ws, 'sequence_complete', {
    results: results
  });
}

function executeCommand(agent, command) {
  switch (command.command) {
    case 'raycast':
      return {
        success: true,
        data: worldState.raycast(agent.position)
      };

    case 'place_block':
      if (!command.params || !command.params.type) {
        return { success: false, error: 'Missing type parameter' };
      }

      return {
        success: worldState.placeBlock(agent.id, command.params.x || 0, command.params.y || 0, command.params.z || 0, command.params.type)
      };

    case 'destroy_block':
      return {
        success: worldState.destroyBlock(agent.id, command.params.x, command.params.y, command.params.z)
      };

    case 'move':
      return {
        success: true,
        data: { position: { ...command.params } }
      };

    default:
      return {
        success: false,
        error: `Unknown command: ${command.command}`
      };
  }
}

function handleQueryState(ws, chunkX, chunkZ) {
  const agent = getAgentFromWS(ws);
  if (!agent) return;

  if (chunkX === undefined || chunkZ === undefined) {
    chunkX = agent.chunkX;
    chunkZ = agent.chunkZ;
  }

  const chunks = worldState.getChunksInRange(chunkX, chunkZ, 2);

  send(ws, 'world_state', {
    chunks: chunks.map(c => worldState.serializeChunk(c)),
    agents: agentManager.getAllAgents()
  });
}

function handleSubscribe(ws, events) {
  const agent = getAgentFromWS(ws);
  if (!agent) return;

  // Subscription is implicit - all messages are sent automatically

  send(ws, 'subscribed', {
    agent: agent.toJSON(),
    subscribedEvents: events || ['block_place', 'block_destroy', 'agent_move']
  });
}

function send(ws, type, data) {
  if (ws.readyState === WebSocketServer.OPEN) {
    ws.send(JSON.stringify({ type, ...data }));
  }
}

function sendError(ws, code, message) {
  send(ws, 'error', {
    code,
    message
  });
}

// Start server
httpServer.listen(PORT, () => {
  console.log(`Voxel Agent Server running on ws://localhost:${PORT}/voxel`);
  console.log(`Max agents: ${MAX_AGENTS}`);
  console.log(`Chunk serialization: ${CHUNK_SERIALIZATION_ENABLED ? 'enabled' : 'disabled'}`);
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\nShutting down server...');
  wss.clients.forEach(client => client.close());
  httpServer.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});
