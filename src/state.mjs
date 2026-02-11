/**
 * World State Management
 * Handles chunks, blocks, and agent tracking
 */

const CHUNK_SIZE = 16;
const WORLD_HEIGHT = 64;
const SEA_LEVEL = 32;
const DEFAULT_SEED = 12345;

// Block types
const BLOCK_TYPES = ['air', 'grass', 'dirt', 'stone', 'water', 'wood', 'brick'];
const BLOCK_VALUES = {
  air: 0,
  grass: 1,
  dirt: 2,
  stone: 3,
  water: 4,
  wood: 5,
  brick: 6
};

// Simple deterministic seeded random
class SeededRandom {
  constructor(seed) {
    this.seed = seed;
  }

  next() {
    this.seed = (this.seed * 9301 + 49297) % 233280;
    return this.seed / 233280;
  }

  nextInt(min, max) {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }
}

class WorldState {
  constructor(seed = DEFAULT_SEED) {
    this.seed = seed;
    this.random = new SeededRandom(seed);
    this.chunks = new Map();
    this.agents = new Map();
    this.events = [];

    // Initialize world
    this.initializeWorld();
  }

  initializeWorld() {
    // Generate initial chunks around origin
    for (let cx = -2; cx <= 2; cx++) {
      for (let cz = -2; cz <= 2; cz++) {
        this.generateChunk(cx, cz);
      }
    }
  }

  generateChunk(chunkX, chunkZ) {
    const key = `${chunkX},${chunkZ}`;
    if (this.chunks.has(key)) return;

    const blocks = [];
    const startX = chunkX * CHUNK_SIZE;
    const startZ = chunkZ * CHUNK_SIZE;

    // Simple terrain generation
    for (let x = 0; x < CHUNK_SIZE; x++) {
      for (let z = 0; z < CHUNK_SIZE; z++) {
        const wx = startX + x;
        const wz = startZ + z;

        // Generate height using simple noise
        const height = this.getHeight(wx, wz);

        // Generate column
        for (let y = 0; y < WORLD_HEIGHT; y++) {
          let type = BLOCK_TYPES[0]; // air

          if (y === 0 || y < height - 4) {
            type = 'stone';
          } else if (y < height - 1) {
            type = 'dirt';
          } else if (y <= height) {
            type = height <= SEA_LEVEL ? 'water' : 'grass';
          } else if (y === SEA_LEVEL && height < SEA_LEVEL) {
            type = 'water';
          }

          if (type !== 'air') {
            blocks.push({
              x: wx,
              y: y,
              z: wz,
              type
            });
          }
        }
      }
    }

    this.chunks.set(key, {
      x: chunkX,
      z: chunkZ,
      blocks,
      dirty: true
    });
  }

  getHeight(x, z) {
    // Simple pseudo-noise based on position
    const noise = Math.sin(x * 0.05) * Math.cos(z * 0.05) * 0.5 +
                  Math.sin(x * 0.1 + z * 0.1) * 0.3 +
                  Math.sin(x * 0.02 - z * 0.02) * 0.2;
    return Math.floor(SEA_LEVEL + noise * 10 + 5);
  }

  getChunk(x, z) {
    const chunkX = Math.floor(x / CHUNK_SIZE);
    const chunkZ = Math.floor(z / CHUNK_SIZE);
    const key = `${chunkX},${chunkZ}`;

    if (!this.chunks.has(key)) {
      this.generateChunk(chunkX, chunkZ);
    }

    return this.chunks.get(key);
  }

  getChunkAt(chunkX, chunkZ) {
    const key = `${chunkX},${chunkZ}`;
    if (!this.chunks.has(key)) {
      this.generateChunk(chunkX, chunkZ);
    }
    return this.chunks.get(key);
  }

  getBlock(x, y, z) {
    const chunk = this.getChunk(x, z);
    if (!chunk) return null;

    return chunk.blocks.find(b => b.x === x && b.y === y && b.z === z);
  }

  setBlock(x, y, z, type, agentId) {
    const chunk = this.getChunk(x, z);
    if (!chunk) return false;

    const existingIndex = chunk.blocks.findIndex(b => b.x === x && b.y === y && b.z === z);

    // Record event
    this.events.push({
      type: existingIndex >= 0 ? 'destroy' : 'place',
      block: { x, y, z, type },
      agentId,
      timestamp: Date.now()
    });

    // Keep events buffer manageable
    if (this.events.length > 1000) {
      this.events.shift();
    }

    if (existingIndex >= 0) {
      if (type === 'air') {
        // Remove block
        chunk.blocks.splice(existingIndex, 1);
      } else {
        // Update block
        chunk.blocks[existingIndex].type = type;
      }
    } else {
      if (type !== 'air') {
        // Add new block
        chunk.blocks.push({ x, y, z, type });
      }
    }

    chunk.dirty = true;
    return true;
  }

  removeBlock(x, y, z, agentId) {
    return this.setBlock(x, y, z, 'air', agentId);
  }

  raycast(startX, startY, startZ, dirX, dirY, dirZ, maxDist = 6) {
    let x = startX;
    let y = startY;
    let z = startZ;

    const stepX = dirX > 0 ? 1 : (dirX < 0 ? -1 : 0);
    const stepY = dirY > 0 ? 1 : (dirY < 0 ? -1 : 0);
    const stepZ = dirZ > 0 ? 1 : (dirZ < 0 ? -1 : 0);

    const tDeltaX = stepX !== 0 ? Math.abs(1 / dirX) : Infinity;
    const tDeltaY = stepY !== 0 ? Math.abs(1 / dirY) : Infinity;
    const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dirZ) : Infinity;

    let tMaxX = tDeltaX;
    let tMaxY = tDeltaY;
    let tMaxZ = tDeltaZ;

    let faceX = 0, faceY = 0, faceZ = 0;

    for (let i = 0; i < maxDist; i++) {
      const block = this.getBlock(Math.floor(x), Math.floor(y), Math.floor(z));
      if (block && block.type !== 'air') {
        return {
          hit: true,
          block: { ...block },
          face: { x: -faceX, y: -faceY, z: -faceZ }
        };
      }

      if (tMaxX < tMaxY) {
        if (tMaxX < tMaxZ) {
          x += stepX;
          faceX = stepX;
          faceY = 0;
          faceZ = 0;
          tMaxX += tDeltaX;
        } else {
          z += stepZ;
          faceX = 0;
          faceY = 0;
          faceZ = stepZ;
          tMaxZ += tDeltaZ;
        }
      } else {
        if (tMaxY < tMaxZ) {
          y += stepY;
          faceX = 0;
          faceY = stepY;
          faceZ = 0;
          tMaxY += tDeltaY;
        } else {
          z += stepZ;
          faceX = 0;
          faceY = 0;
          faceZ = stepZ;
          tMaxZ += tDeltaZ;
        }
      }
    }

    return { hit: false };
  }

  getWorldStateSnapshot() {
    return {
      chunks: Array.from(this.chunks.values()),
      agents: Array.from(this.agents.values())
    };
  }

  getModifiedChunks() {
    return Array.from(this.chunks.values()).filter(c => c.dirty);
  }

  clearDirtyFlags() {
    for (const chunk of this.chunks.values()) {
      chunk.dirty = false;
    }
  }

  addAgent(agent) {
    this.agents.set(agent.id, {
      ...agent,
      created_at: Date.now()
    });
  }

  updateAgent(agentId, updates) {
    const agent = this.agents.get(agentId);
    if (!agent) return false;

    Object.assign(agent, updates);
    this.agents.set(agentId, agent);
    return true;
  }

  removeAgent(agentId) {
    return this.agents.delete(agentId);
  }

  getAgent(token) {
    return Array.from(this.agents.values()).find(a => a.authToken === token);
  }

  findSpawnPosition() {
    // Find a valid spawn position above ground
    for (let attempts = 0; attempts < 100; attempts++) {
      const x = this.random.nextInt(-50, 50);
      const z = this.random.nextInt(-50, 50);

      for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
        const block = this.getBlock(x, y, z);
        if (block && block.type !== 'air' && block.type !== 'water') {
          // Found ground, spawn above it
          return { x, y: y + 1, z };
        }
      }
    }

    // Fallback
    return { x: 0, y: SEA_LEVEL + 1, z: 0 };
  }
}

export { WorldState, BLOCK_TYPES, BLOCK_VALUES, CHUNK_SIZE, WORLD_HEIGHT };