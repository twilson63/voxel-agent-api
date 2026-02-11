#!/usr/bin/env node

/**
 * Ollama Integration for Voxel Agent
 * Demonstrates connecting Ollama LLM to build autonomously
 */

import { VoxelBenchmarkClient } from './benchmark.mjs';

// Configuration
const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.1';
const VOXEL_SERVER = process.env.VOXEL_SERVER || 'ws://localhost:3000';

async function checkOllamaRunning() {
  try {
    const response = await fetch(`${OLLAMA_HOST}/api/tags`);
    return response.ok;
  } catch (error) {
    return false;
  }
}

async function askOllama(prompt) {
  const response = await fetch(`${OLLAMA_HOST}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      prompt,
      format: 'json',
      stream: false
    })
  });

  const data = await response.json();
  return JSON.parse(data.response);
}

async function runBuildingSession(client) {
  console.log(`\n🤖 Starting ${OLLAMA_MODEL} building session...\n`);

  let iteration = 0;
  const maxIterations = 20;

  while (iteration < maxIterations) {
    iteration++;

    // Get current world state
    const state = await client.getState();
    const nearbyBlocks = state.chunks
      .flatMap(c => c.blocks)
      .filter(b => {
        const dx = b.x - client.position.x;
        const dy = b.y - client.position.y;
        const dz = b.z - client.position.z;
        return Math.sqrt(dx*dx + dy*dy + dz*dz) < 10;
      });

    // Raycast to see what's in front
    const raycast = await client.raycast({ range: 6 });

    // Build prompt for Ollama
    const prompt = `You are building in a voxel world. Your current position: (${client.position.x.toFixed(0)}, ${client.position.y.toFixed(0)}, ${client.position.z.toFixed(0)})

Raycast result: ${raycast.hit ? `Hit ${raycast.block.type} block at (${raycast.block.x}, ${raycast.block.y}, ${raycast.block.z}) with face (${raycast.face.x}, ${raycast.face.y}, ${raycast.face.z})` : 'No block in range'}

Nearby blocks (${nearbyBlocks.length}): ${nearbyBlocks.slice(0, 10).map(b => `${b.type} at (${b.x},${b.y},${b.z})`).join(', ')}

Goal: Build a structure (tower, house, or wall). Decide your next action.

Respond ONLY with this JSON format:
{
  "action": "move" | "raycast" | "place_block" | "destroy_block" | "done",
  "params": {
    "x": 0,
    "y": 0,
    "z": 0,
    "type": "wood|stone|brick|grass|dirt",
    "note": "description of what you're building"
  }
}

For "place_block": Set x,y,z to absolute position. If raycast hit, you can use face normal to place adjacent to hit block.
For "move": Set x,y,z relative to current position.
For "done": Set action to "done" when you want to stop.`;

    console.log(`\n📝 Iteration ${iteration}: Asking ${OLLAMA_MODEL}...`);

    try {
      const decision = await askOllama(prompt);
      console.log(`🎯 Decision: ${decision.action}`);

      if (decision.action === 'done') {
        console.log(`✅ ${OLLAMA_MODEL} finished building: ${decision.params?.note || 'Done'}`);
        break;
      }

      // Execute the decision
      switch (decision.action) {
        case 'move': {
          const newX = client.position.x + (decision.params.x || 0);
          const newY = client.position.y + (decision.params.y || 0);
          const newZ = client.position.z + (decision.params.z || 0);
          await client.move({ x: newX, y: newY, z: newZ });
          console.log(`🚀 Moved to (${newX}, ${newY}, ${newZ})`);
          break;
        }

        case 'place_block': {
          const { x, y, z, type = 'wood' } = decision.params;

          // If coordinates are relative (small values), add to position
          const absX = Math.abs(x) < 50 ? client.position.x + x : x;
          const absY = Math.abs(y) < 50 ? client.position.y + y : y;
          const absZ = Math.abs(z) < 50 ? client.position.z + z : z;

          await client.placeBlock(absX, absY, absZ, type);
          console.log(`🧱 Placed ${type} at (${absX}, ${absY}, ${absZ}) - ${decision.params.note}`);
          break;
        }

        case 'destroy_block': {
          const { x, y, z } = decision.params;
          await client.destroyBlock(x, y, z);
          console.log(`💥 Destroyed block at (${x}, ${y}, ${z})`);
          break;
        }

        case 'raycast': {
          const result = await client.raycast({ range: 6 });
          console.log(`👀 Raycast: ${result.hit ? `Hit ${result.block.type}` : 'Nothing in range'}`);
          break;
        }

        default:
          console.log(`⚠️  Unknown action: ${decision.action}`);
      }

      // Small delay between actions
      await new Promise(resolve => setTimeout(resolve, 500));

    } catch (error) {
      console.error(`❌ Error in iteration ${iteration}:`, error.message);
      console.log('Retrying...');
    }
  }

  console.log('\n📊 Session complete!');
  client.printMetrics();
}

// Main
async function main() {
  console.log('🔗 Voxel Agent - Ollama Integration');
  console.log(`🌍 Voxel Server: ${VOXEL_SERVER}`);
  console.log(`🤖 Ollama Model: ${OLLAMA_MODEL} at ${OLLAMA_HOST}\n`);

  // Check Ollama
  console.log('🔍 Checking if Ollama is running...');
  const ollamaRunning = await checkOllamaRunning();

  if (!ollamaRunning) {
    console.error(`❌ Ollama not running at ${OLLAMA_HOST}`);
    console.log('Start Ollama: ollama serve');
    console.log('Pull model: ollama pull llama3.1');
    process.exit(1);
  }

  console.log('✅ Ollama is running\n');

  // Create client
  const client = new VoxelBenchmarkClient({
    agentName: `Ollama-${OLLAMA_MODEL}`,
    serverUrl: VOXEL_SERVER
  });

  client.onConnected = async () => {
    console.log('✅ Connected to voxel world');
    console.log(`📍 Starting position: ${JSON.stringify(client.position)}\n`);
    await runBuildingSession(client);

    setTimeout(() => {
      client.disconnect();
      process.exit(0);
    }, 1000);
  };

  try {
    await client.connect();
  } catch (error) {
    console.error('❌ Failed to connect:', error);
    process.exit(1);
  }
}

main();