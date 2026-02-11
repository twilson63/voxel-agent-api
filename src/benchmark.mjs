#!/usr/bin/env node

/**
 * Benchmark Client for Voxel Agent API
 * Designed for integration with AI models for autonomous building
 */

import WebSocket from 'ws';

class VoxelBenchmarkClient {
  constructor(options = {}) {
    this.serverUrl = options.serverUrl || 'ws://localhost:3000';
    this.agentName = options.agentName || 'Benchmark Agent';
    this.agentMode = options.agentMode || 'build';
    this.authToken = options.authToken || crypto.randomUUID();
    this.agentId = null;
    this.position = null;

    this.ws = null;
    this.connected = false;

    // Metrics tracking
    this.metrics = {
      sessionId: crypto.randomUUID(),
      startTime: null,
      endTime: null,
      totalActions: 0,
      blocksPlaced: 0,
      blocksDestroyed: 0,
      moveCount: 0,
      raycastCount: 0,
      errors: 0,
      timings: []
    };

    // Callbacks
    this.onConnected = null;
    this.onBlockPlaced = null;
    this.onBlockDestroyed = null;
    this.onError = null;
    this.onWorldUpdate = null;

    return this;
  }

  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.serverUrl);

      this.ws.on('open', () => {
        console.log(`🔗 Connecting to ${this.serverUrl} as ${this.agentName}`);

        this.ws.send(JSON.stringify({
          type: 'connect',
          agent: {
            name: this.agentName,
            color: this.agentColor(),
            mode: this.agentMode,
            authToken: this.authToken
          }
        }));
      });

      this.ws.on('message', (data) => {
        this.handleMessage(JSON.parse(data.toString()));
      });

      this.ws.on('error', (error) => {
        console.error('❌ WebSocket error:', error.message);
        this.metrics.errors++;
        if (this.onError) this.onError(error);
        reject(error);
      });

      this.ws.on('close', () => {
        console.log('🔌 Connection closed');
        this.connected = false;
        this.metrics.endTime = Date.now();
      });

      // Resolve when connected
      this.waitForConnection().then(resolve).catch(reject);
    });
  }

  waitForConnection(timeout = 10000) {
    return new Promise((resolve, reject) => {
      const startTime = Date.now();
      const checkInterval = setInterval(() => {
        if (this.connected) {
          clearInterval(checkInterval);
          resolve();
        } else if (Date.now() - startTime > timeout) {
          clearInterval(checkInterval);
          reject(new Error('Connection timeout'));
        }
      }, 100);
    });
  }

  handleMessage(message) {
    switch (message.type) {
      case 'connected':
        this.connected = true;
        this.agentId = message.agent.id;
        this.position = message.agent.position;
        this.metrics.startTime = Date.now();

        console.log(`✅ Connected as ${message.agent.name}`);
        console.log(`📍 Position:`, this.position);
        console.log(`🌍 World: ${message.worldState.chunks.length} chunks`);

        if (this.onConnected) this.onConnected(message);
        break;

      case 'moved':
        this.position = message.agent.position;
        this.metrics.moveCount++;
        break;

      case 'raycast_result':
        this.metrics.raycastCount++;
        this.recordTiming('raycast', this.metrics.raycastCount);
        return message.result;

      case 'block_placed':
        this.metrics.blocksPlaced++;
        this.metrics.totalActions++;
        console.log(`🧱 Placed ${message.block.type} at (${message.block.x}, ${message.block.y}, ${message.block.z})`);
        if (this.onBlockPlaced) this.onBlockPlaced(message);
        break;

      case 'block_destroyed':
        this.metrics.blocksDestroyed++;
        this.metrics.totalActions++;
        console.log(`💥 Destroyed block at (${message.block.block?.x}, ${message.block.block?.y}, ${message.block.block?.z})`);
        if (this.onBlockDestroyed) this.onBlockDestroyed(message);
        break;

      case 'sequence_complete':
        this.metrics.totalActions += message.results.length;
        console.log(`✅ Sequence complete: ${message.results.length} commands`);
        break;

      case 'error':
        this.metrics.errors++;
        console.error(`❌ Error: [${message.code}] ${message.message}`);
        if (this.onError) this.onError(message);
        break;

      case 'world_update':
        if (this.onWorldUpdate) this.onWorldUpdate(message);
        break;

      case 'agent_joined':
        console.log(`👋 Agent joined: ${message.agent.name}`);
        break;

      case 'agent_left':
        console.log(`👋 Agent left`);
        break;
    }
  }

  recordTiming(operation, count) {
    this.metrics.timings.push({
      operation,
      count,
      timestamp: Date.now()
    });
  }

  agentColor() {
    return '#' + '0123456789ABCDEF'.split('').sort(() => Math.random() - 0.5).slice(0, 6).join('');
  }

  // API Methods

  async move(position, velocity) {
    if (!this.connected) throw new Error('Not connected');

    return new Promise((resolve, reject) => {
      const start = Date.now();

      const timeout = setTimeout(() => {
        reject(new Error('Move timeout'));
      }, 5000);

      this.ws.send(JSON.stringify({
        type: 'move',
        position,
        velocity
      }));

      // Move response comes as 'moved' message
      // For simplicity, we track via metrics
      clearTimeout(timeout);
      resolve({ position, velocity });
    });
  }

  async raycast(options = {}) {
    if (!this.connected) throw new Error('Not connected');

    return new Promise((resolve, reject) => {
      const start = Date.now();

      const timeout = setTimeout(() => {
        reject(new Error('Raycast timeout'));
      }, 5000);

      // Store callback for this specific raycast
      const originalHandler = this.ws._events?.message || this.ws.onmessage;
      const handler = (data, isBinary) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'raycast_result') {
          this.ws.off('message', handler);
          clearTimeout(timeout);
          resolve(msg.result);
        }
      };

      this.ws.on('message', handler);

      this.ws.send(JSON.stringify({
        type: 'raycast',
        direction: options.direction,
        range: options.range || 6
      }));
    });
  }

  async placeBlock(x, y, z, type = 'wood') {
    if (!this.connected) throw new Error('Not connected');

    return new Promise((resolve, reject) => {
      const start = Date.now();

      const timeout = setTimeout(() => {
        reject(new Error('Place block timeout'));
      }, 5000);

      const originalHandler = this.ws.onmessage;
      const handler = (data, isBinary) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'block_placed' || msg.type === 'error') {
          this.ws.off('message', handler);
          clearTimeout(timeout);

          if (msg.type === 'error') {
            reject(new Error(msg.message));
          } else {
            resolve(msg.block);
          }
        }
      };

      this.ws.on('message', handler);

      this.ws.send(JSON.stringify({
        type: 'place_block',
        block: { x, y, z, type }
      }));
    });
  }

  async destroyBlock(x, y, z) {
    if (!this.connected) throw new Error('Not connected');

    return new Promise((resolve, reject) => {
      const start = Date.now();

      const timeout = setTimeout(() => {
        reject(new Error('Destroy block timeout'));
      }, 5000);

      const originalHandler = this.ws.onmessage;
      const handler = (data, isBinary) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'block_destroyed' || msg.type === 'error') {
          this.ws.off('message', handler);
          clearTimeout(timeout);

          if (msg.type === 'error') {
            reject(new Error(msg.message));
          } else {
            resolve(msg.block);
          }
        }
      };

      this.ws.on('message', handler);

      this.ws.send(JSON.stringify({
        type: 'destroy_block',
        block: { x, y, z }
      }));
    });
  }

  async executeSequence(sequence) {
    if (!this.connected) throw new Error('Not connected');

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Sequence timeout'));
      }, 30000);

      const originalHandler = this.ws.onmessage;
      const handler = (data, isBinary) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'sequence_complete' || msg.type === 'error') {
          this.ws.off('message', handler);
          clearTimeout(timeout);

          if (msg.type === 'error') {
            reject(new Error(msg.message));
          } else {
            resolve(msg.results);
          }
        }
      };

      this.ws.on('message', handler);

      this.ws.send(JSON.stringify({
        type: 'execute_sequence',
        sequence
      }));
    });
  }

  async queryState(chunkX, chunkZ) {
    if (!this.connected) throw new Error('Not connected');

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Query timeout'));
      }, 5000);

      const originalHandler = this.ws.onmessage;
      const handler = (data, isBinary) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'world_state' || msg.type === 'error') {
          this.ws.off('message', handler);
          clearTimeout(timeout);

          if (msg.type === 'error') {
            reject(new Error(msg.message));
          } else {
            resolve(msg);
          }
        }
      };

      this.ws.on('message', handler);

      this.ws.send(JSON.stringify({
        type: 'query_state',
        chunkX,
        chunkZ
      }));
    });
  }

  async getState() {
    if (!this.connected) throw new Error('Not connected');
    return await this.queryState();
  }

  subscribe(events) {
    if (!this.connected) throw new Error('Not connected');

    this.ws.send(JSON.stringify({
      type: 'subscribe',
      events
    }));
  }

  disconnect() {
    if (this.ws) {
      this.ws.close();
    }
  }

  getMetrics() {
    this.metrics.endTime = this.metrics.endTime || Date.now();
    return {
      ...this.metrics,
      duration: this.metrics.endTime - this.metrics.startTime,
      avgTimePerAction: this.metrics.totalActions > 0
        ? (this.metrics.endTime - this.metrics.startTime) / this.metrics.totalActions
        : 0
    };
  }

  printMetrics() {
    const metrics = this.getMetrics();
    console.log('\n📊 Benchmark Metrics:');
    console.log(`  Session: ${metrics.sessionId}`);
    console.log(`  Duration: ${(metrics.duration / 1000).toFixed(2)}s`);
    console.log(`  Total Actions: ${metrics.totalActions}`);
    console.log(`  Blocks Placed: ${metrics.blocksPlaced}`);
    console.log(`  Blocks Destroyed: ${metrics.blocksDestroyed}`);
    console.log(`  Moves: ${metrics.moveCount}`);
    console.log(`  Raycasts: ${metrics.raycastCount}`);
    console.log(`  Errors: ${metrics.errors}`);
    console.log(`  Avg Time/Action: ${metrics.avgTimePerAction.toFixed(2)}ms`);
    console.log('');
  }
}

// Export for use in other scripts
export { VoxelBenchmarkClient };

// Demo/Usage example
if (import.meta.url === `file://${process.argv[1]}`) {
  // Run demo
  const client = new VoxelBenchmarkClient({
    agentName: 'Demo Agent',
    serverUrl: process.env.SERVER_URL || 'ws://localhost:3000'
  });

  client.onConnected = async (msg) => {
    console.log('🚀 Starting demo tasks...\n');

    try {
      // Build a small tower at agent's position (above ground)
      console.log('🏗️  Building tower...');
      const baseX = client.position.x;
      const baseY = Math.floor(client.position.y) + 1;
      const baseZ = client.position.z;

      for (let i = 0; i < 5; i++) {
        await client.placeBlock(baseX, baseY + i, baseZ, 'wood');
      }

      // Perform raycast
      console.log('\n👀 Doing raycast...');
      const result = await client.raycast({ range: 10 });
      console.log(`🎯 Raycast hit: ${result.hit}`);

      // Build a sequence
      console.log('\n📋 Executing sequence...');
      const sequence = [];
      const baseX2 = baseX + 5;
      const baseY2 = baseY;
      const baseZ2 = baseZ + 5;

      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          sequence.push({
            command: 'place_block',
            params: { x: baseX2 + i, y: baseY2, z: baseZ2 + j, type: 'brick' }
          });
        }
      }
      await client.executeSequence(sequence);

      // Get final state
      console.log('\n🌍 Getting world state...');
      const state = await client.getState();
      console.log(`📦 Total blocks in view: ${state.chunks.reduce((sum, c) => sum + c.blocks.length, 0)}`);

      // Print metrics
      client.printMetrics();

    } catch (error) {
      console.error('❌ Demo error:', error);
    } finally {
      setTimeout(() => {
        client.disconnect();
        process.exit(0);
      }, 1000);
    }
  };

  client.connect().catch(err => {
    console.error('❌ Failed to connect:', err);
    process.exit(1);
  });
}