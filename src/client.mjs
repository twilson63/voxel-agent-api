#!/usr/bin/env node

/**
 * Simple Voxel Agent Client for testing
 */

import WebSocket from 'ws';
import { createHash } from 'crypto';

const SERVER_URL = process.env.SERVER_URL || 'ws://localhost:3000';
const AGENT_NAME = process.env.AGENT_NAME || 'Test Agent';
const AGENT_MODE = process.env.AGENT_MODE || 'build';

// Generate auth token
const authToken = crypto.randomUUID();

console.log(`🔗 Connecting to ${SERVER_URL} as ${AGENT_NAME} (${AGENT_MODE})`);

const ws = new WebSocket(SERVER_URL);

let connected = false;
let agentId = null;

ws.on('open', () => {
  console.log('📡 Connection opened');

  // Send connect message
  ws.send(JSON.stringify({
    type: 'connect',
    agent: {
      name: AGENT_NAME,
      color: '#FF5733',
      mode: AGENT_MODE,
      authToken
    }
  }));
});

ws.on('message', (data) => {
  const message = JSON.parse(data.toString());
  handleMessage(message);
});

ws.on('error', (error) => {
  console.error('❌ WebSocket error:', error.message);
});

ws.on('close', () => {
  console.log('🔌 Connection closed');
});

function handleMessage(message) {
  switch (message.type) {
    case 'connected':
      connected = true;
      agentId = message.agent.id;
      console.log(`✅ Connected as ${message.agent.name}`);
      console.log(`📍 Position:`, message.agent.position);
      console.log(`🌍 Initial chunks: ${message.worldState.chunks.length}`);
      console.log(`👥 Other agents: ${message.worldState.agents.length}`);

      // Start building after a short delay
      setTimeout(() => {
        startBuildingDemo();
      }, 1000);
      break;

    case 'moved':
      console.log(`🚀 Moved to:`, message.agent.position);
      break;

    case 'raycast_result':
      if (message.result.hit) {
        console.log(`🎯 Hit block: ${message.result.block.type} at (${message.result.block.x}, ${message.result.block.y}, ${message.result.block.z})`);
      } else {
        console.log(`👀 Nothing in range`);
      }
      break;

    case 'block_placed':
      console.log(`🧱 Placed ${message.block.type} at (${message.block.x}, ${message.block.y}, ${message.block.z})`);
      break;

    case 'block_destroyed':
      console.log(`💥 Destroyed block at (${message.block.block?.x}, ${message.block.block?.y}, ${message.block.block?.z})`);
      break;

    case 'sequence_complete':
      console.log(`✅ Sequence complete: ${message.results.length} commands`);
      break;

    case 'error':
      console.error(`❌ Error: [${message.code}] ${message.message}`);
      break;

    case 'world_update':
      console.log(`🌍 World update: ${message.chunks.length} chunks modified`);
      break;

    case 'agent_joined':
      console.log(`👋 Agent joined: ${message.agent.name}`);
      break;

    case 'agent_left':
      console.log(`👋 Agent left`);
      break;

    default:
      console.log(`📩 Received: ${message.type}`);
  }
}

function startBuildingDemo() {
  console.log('🏗️  Starting building demo...');

  // Build a simple tower
  const sequence = [];
  const startX = Math.floor(Math.random() * 10);
  const startZ = Math.floor(Math.random() * 10);

  for (let i = 0; i < 5; i++) {
    sequence.push({
      command: 'place_block',
      params: {
        x: startX,
        y: 35 + i,
        z: startZ,
        type: 'wood'
      }
    });
  }

  console.log(`📋 Executing ${sequence.length} commands...`);

  ws.send(JSON.stringify({
    type: 'execute_sequence',
    sequence
  }));

  // Test raycast after building
  setTimeout(() => {
    ws.send(JSON.stringify({
      type: 'raycast',
      range: 10
    }));
  }, 2000);
}

// Handle keyboard input for manual control
if (process.stdin.isTTY) {
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding('utf8');

  console.log('\n🎮 Keyboard controls:');
  console.log('  w/a/s/d - Move');
  console.log('  r - Raycast');
  console.log('  p - Place block at position');
  console.log('  d - Destroy block');
  console.log('  q - Quit\n');

  process.stdin.on('data', (key) => {
    if (!connected) {
      console.log('❌ Not connected yet');
      return;
    }

    switch (key) {
      case 'q': {
        ws.close();
        process.exit(0);
        break;
      }

      case 'w': {
        ws.send(JSON.stringify({
          type: 'move',
          position: {
            x: 0,
            y: 0,
            z: 1
          },
          velocity: { x: 0, y: 0, z: 1 }
        }));
        break;
      }

      case 's': {
        ws.send(JSON.stringify({
          type: 'move',
          position: {
            x: 0,
            y: 0,
            z: -1
          },
          velocity: { x: 0, y: 0, z: -1 }
        }));
        break;
      }

      case 'a': {
        ws.send(JSON.stringify({
          type: 'move',
          position: {
            x: -1,
            y: 0,
            z: 0
          },
          velocity: { x: -1, y: 0, z: 0 }
        }));
        break;
      }

      case 'd': {
        ws.send(JSON.stringify({
          type: 'move',
          position: {
            x: 1,
            y: 0,
            z: 0
          },
          velocity: { x: 1, y: 0, z: 0 }
        }));
        break;
      }

      case 'r': {
        ws.send(JSON.stringify({
          type: 'raycast',
          range: 6
        }));
        break;
      }

      case 'p': {
        ws.send(JSON.stringify({
          type: 'place_block',
          block: {
            x: Math.floor(Math.random() * 10),
            y: 35,
            z: Math.floor(Math.random() * 10),
            type: 'brick'
          }
        }));
        break;
      }

      case 'x': {
        ws.send(JSON.stringify({
          type: 'destroy_block',
          block: {
            x: Math.floor(Math.random() * 10),
            y: 35,
            z: Math.floor(Math.random() * 10)
          }
        }));
        break;
      }
    }
  });
}