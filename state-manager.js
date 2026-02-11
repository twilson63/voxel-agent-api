#!/usr/bin/env node

/**
 * State Manager
 * Handles world state: chunks, agents, block operations, and spawn positions
 */

import { ChunkSerializer } from './chunk-serializer.js';

const CHUNK_SIZE = 16;
const RENDER_DISTANCE = 4;  // 4 chunks radius
const CHUNK_HEIGHT = 64;
const MAX_LOADED_CHUNKS = 50;

// Block types from current implementation
const BLOCK_TYPES = ['grass', 'dirt', 'stone', 'water', 'wood', 'brick', 'glass'];

export class Block {
  constructor(x, y, z, type = 'grass') {
    this.x = x;
    this.y = y;
    this.z = z;
    this.type = type;
  }
}

export class Chunk {
  constructor(chunkX, chunkZ) {
    this.x = chunkX;
    this.z = chunkZ;
    this.blocks = new Set();  // Set of Block objects
    this.dirty = true;        // Needs rebuild of mesh
  }

  addBlock(x, y, z, type = 'grass') {
    const block = new Block(x, y, z, type);
    this.blocks.add(block);
    this.dirty = true;
    return block;
  }

  removeBlock(x, y, z) {
    const block = new Block(x, y, z);
    if (this.blocks.has(block)) {
      this.blocks.delete(block);
      this.dirty = true;
      return true;
    }
    return false;
  }

  getBlock(x, y, z) {
    return [...this.blocks].find(b => b.x === x && b.y === y && b.z === z);
  }

  hasBlock(x, y, z) {
    return [...this.blocks].some(b => b.x === x && b.y === y && b.z === z);
  }
}

export class WorldState {
  constructor(worldSeed = 12345) {
    this.chunks = new Map();  // Key: "x,z", Value: Chunk
    this.worldSeed = worldSeed;
    this.agents = new Map();  // Key: agentId, Value: Agent
    this.authorizedAgents = new Map();  // Key: agentId, Value: Set of chunkX,Z pairs

    // Initialize world
    this.generateInitialChunks();
  }

  generateInitialChunks() {
    // Generate chunks around spawn point (0, 0)
    for (let dx = -RENDER_DISTANCE; dx <= RENDER_DISTANCE; dx++) {
      for (let dz = -RENDER_DISTANCE; dz <= RENDER_DISTANCE; dz++) {
        this.loadChunk(dx, dz, false);
      }
    }
  }

  getChunk(chunkX, chunkZ) {
    const key = `${chunkX},${chunkZ}`;
    return this.chunks.get(key);
  }

  loadChunk(chunkX, chunkZ, generate = true) {
    const key = `${chunkX},${chunkZ}`;

    if (!generate && this.chunks.has(key)) {
      return this.chunks.get(key);
    }

    const chunk = new Chunk(chunkX, chunkZ);

    if (generate) {
      this.generateTerrain(chunk);
    }

    this.chunks.set(key, chunk);
    return chunk;
  }

  getChunksInRange(centerX, centerZ, radius) {
    const chunks = [];

    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        const chunk = this.getChunk(centerX + dx, centerZ + dz);
        if (chunk) {
          chunks.push(chunk);
        }
      }
    }

    return chunks;
  }

  getChunkForPosition(x, z) {
    const chunkX = Math.floor(x / CHUNK_SIZE);
    const chunkZ = Math.floor(z / CHUNK_SIZE);
    return this.getChunk(chunkX, chunkZ);
  }

  generateTerrain(chunk) {
    // Simple noise-based terrain generation
    // In production, use simplex noise library
    for (let x = 0; x < CHUNK_SIZE; x++) {
      for (let z = 0; z < CHUNK_SIZE; z++) {
        const worldX = chunk.x * CHUNK_SIZE + x;
        const worldZ = chunk.z * CHUNK_SIZE + z;

        // Simple height calculation (mock noise)
        const height = Math.floor(
          Math.sin(worldX * 0.02) * 2 +
          Math.sin(worldZ * 0.02) * 2 +
          32  // Base height
        );

        // Fill column
        for (let y = 0; y < height; y++) {
          let blockType = 'stone';
          if (y === height) {
            blockType = 'grass';
          } else if (y > height - 3) {
            blockType = 'dirt';
          }

          chunk.addBlock(x, y, z, blockType);
        }

        // Bedrock at bottom
        chunk.addBlock(x, 0, z, 'stone');
      }
    }
  }

  getBlock(x, y, z) {
    const chunk = this.getChunkForPosition(x, z);
    if (chunk) {
      return chunk.getBlock(x, y, z);
    }
    return null;
  }

  placeBlock(agentId, x, y, z, type = 'grass') {
    const chunk = this.getChunkForPosition(x, z);
    if (!chunk) return false;

    // Check if block already exists
    if (chunk.hasBlock(x, y, z)) {
      return false;
    }

    // Validate bounds
    if (x < 0 || x >= CHUNK_SIZE || y < 0 || y >= CHUNK_HEIGHT || z < 0 || z >= CHUNK_SIZE) {
      return false;
    }

    // Place block
    chunk.addBlock(x, y, z, type);

    // Save agent's chunk for immediate update
    if (!this.authorizedAgents.has(agentId)) {
      this.authorizedAgents.set(agentId, new Set());
    }
    this.authorizedAgents.get(agentId).add(`${chunk.x},${chunk.z}`);

    return true;
  }

  destroyBlock(agentId, x, y, z) {
    const chunk = this.getChunkForPosition(x, z);
    if (!chunk) return false;

    // Check if agent is authorized in this chunk
    const agentChunks = this.authorizedAgents.get(agentId);
    if (agentChunks && !agentChunks.has(`${chunk.x},${chunk.z}`)) {
      return false;
    }

    // Destroy block
    return chunk.removeBlock(x, y, z);
  }

  addAgent(agent) {
    this.agents.set(agent.id, agent);

    // Give agent chunks around its spawn position
    if (!this.authorizedAgents.has(agent.id)) {
      this.authorizedAgents.set(agent.id, new Set());
    }

    const chunk = this.getChunkForPosition(agent.position.x, agent.position.z);
    if (chunk) {
      this.authorizedAgents.get(agent.id).add(`${chunk.x},${chunk.z}`);
    }
  }

  removeAgent(agentId) {
    this.agents.delete(agentId);
    this.authorizedAgents.delete(agentId);
  }

  updateAgentPosition(agentId, position) {
    const agent = this.agents.get(agentId);
    if (agent) {
      agent.position = { ...position };
      agent.chunkX = Math.floor(position.x / CHUNK_SIZE);
      agent.chunkZ = Math.floor(position.z / CHUNK_SIZE);

      // Add new chunks around agent
      const chunks = this.getChunksInRange(agent.chunkX, agent.chunkZ, 2);
      if (!this.authorizedAgents.has(agentId)) {
        this.authorizedAgents.set(agentId, new Set());
      }

      chunks.forEach(chunk => {
        this.authorizedAgents.get(agentId).add(`${chunk.x},${chunk.z}`);
      });
    }
  }

  getSpawnPosition() {
    // Return valid spawn position (x: 0, y: 55, z: 0)
    return { x: 0, y: 55, z: 0 };
  }

  raycast(position, range = 6) {
    // Simple raycast from camera position
    const { x, y, z } = position;
    const dx = 0, dy = 1, dz = 0;  // Ray direction (looking up by default)

    let step = 0;
    const maxSteps = range * 5;  // Safety limit

    while (step < maxSteps) {
      step++;

      // Move along ray
      const nextX = x + dx * step;
      const nextY = y + dy * step;
      const nextZ = z + dz * step;

      const block = this.getBlock(nextX, nextY, nextZ);

      if (block) {
        return {
          hit: true,
          block: {
            x: block.x,
            y: block.y,
            z: block.z,
            type: block.type
          },
          face: { x: dx, y: dy, z: dz }
        };
      }
    }

    return {
      hit: false
    };
  }

  serializeChunk(chunk) {
    return {
      x: chunk.x,
      z: chunk.z,
      blocks: Array.from(chunk.blocks),
      dirty: chunk.dirty
    };
  }

  serializeChunkSerialized(chunk) {
    return ChunkSerializer.serialize({
      x: chunk.x,
      z: chunk.z,
      blocks: Array.from(chunk.blocks),
      dirty: chunk.dirty
    });
  }

  // Get chunks that need to be sent to agent
  getAgentChunks(agentId) {
    const chunks = [];
    const agentChunks = this.authorizedAgents.get(agentId) || new Set();

    for (const chunkKey of agentChunks) {
      const [chunkX, chunkZ] = chunkKey.split(',').map(Number);
      const chunk = this.getChunk(chunkX, chunkZ);
      if (chunk) {
        chunks.push(chunk);
      }
    }

    return chunks;
  }
}

export function generateId() {
  return crypto.randomUUID();
}
