#!/usr/bin/env node

/**
 * OpenAI GPT Integration for Voxel Agent
 * Demonstrates connecting GPT models to build autonomously
 */

import { VoxelBenchmarkClient } from './benchmark.mjs';

// Configuration
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4-turbo-preview';
const VOXEL_SERVER = process.env.VOXEL_SERVER || 'ws://localhost:3000';

async function askOpenAI(messages) {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${OPENAI_API_KEY}`
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      messages,
      response_format: { type: "json_object" },
      max_tokens: 1024
    })
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`OpenAI API error: ${response.status} - ${error}`);
  }

  const data = await response.json();
  return JSON.parse(data.choices[0].message.content);
}

async function runBuildingSession(client) {
  console.log(`\n🤖 Starting ${OPENAI_MODEL} building session...\n`);

  let iteration = 0;
  const maxIterations = 20;

  while (iteration < maxIterations) {
    iteration++;

    // Get state and raycast
    const state = await client.getState();
    const raycast = await client.raycast({ range: 6 });

    // Build context
    const nearbyBlocks = state.chunks
      .flatMap(c => c.blocks)
      .filter(b => {
        const dx = b.x - client.position.x;
        const dy = b.y - client.position.y;
        const dz = b.z - client.position.z;
        return Math.sqrt(dx*dx + dy*dy + dz*dz) < 10;
      });

    const messages = [
      {
        role: "system",
        content: `You are an AI builder in a voxel (Minecraft-style) world. Your position is (${client.position.x.toFixed(0)}, ${client.position.y.toFixed(0)}, ${client.position.z.toFixed(0)}).

Blocks you can place: wood, stone, brick, grass, dirt, water

Your goal: Build an interesting structure (tower, house, bridge, statue - whatever you want).

Available actions:
- move: Change position
- place_block: Place a block
- destroy_block: Remove a block
- done: Finish building

Coordinates: Use small numbers (<50) for relative to current position, use >=50 for absolute position.
Example: x: 1 means +1 from current position. x: 100 means position 100.`
      },
      {
        role: "user",
        content: `Current state:

Position: (${client.position.x.toFixed(0)}, ${client.position.y.toFixed(0)}, ${client.position.z.toFixed(0)})
Raycast: ${raycast.hit ? `Hit ${raycast.block.type} at (${raycast.block.x}, ${raycast.block.y}, ${raycast.block.z})` : 'Nothing in range'}
Raycast face: ${raycast.face ? `(${raycast.face.x}, ${raycast.face.y}, ${raycast.face.z})` : 'none'}
Nearby blocks: ${nearbyBlocks.slice(0, 8).map(b => `${b.type} at (${b.x},${b.y},${b.z})`).join(', ')}
Blocks placed so far: ${client.metrics?.blocksPlaced || 0}

What's your next action? Respond with JSON:
{
  "action": "move" | "place_block" | "destroy_block" | "done",
  "params": {
    "x": number,
    "y": number,
    "z": number,
    "type": "wood|stone|brick|grass|dirt|water",
    "thought": "brief explanation"
  }
}`
      }
    ];

    console.log(`\n📝 Iteration ${iteration}: Asking ${OPENAI_MODEL}...`);

    try {
      const decision = await askOpenAI(messages);

      if (decision.action === 'done') {
        console.log(`✅ ${OPENAI_MODEL} finished: ${decision.params?.thought || 'Done'}`);
        break;
      }

      console.log(`🎯 ${decision.action}: ${decision.params?.thought || ''}`);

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
          const { x = 0, y = 0, z = 0, type = 'wood' } = decision.params;
          const absX = Math.abs(x) < 50 ? client.position.x + x : x;
          const absY = Math.abs(y) < 50 ? client.position.y + y : y;
          const absZ = Math.abs(z) < 50 ? client.position.z + z : z;

          await client.placeBlock(absX, absY, absZ, type);
          console.log(`🧱 Placed ${type} at (${absX}, ${absY}, ${absZ})`);
          break;
        }

        case 'destroy_block': {
          const { x, y, z } = decision.params;
          await client.destroyBlock(x, y, z);
          console.log(`💥 Destroyed at (${x}, ${y}, ${z})`);
          break;
        }

        default:
          console.log(`⚠️  Unknown action: ${decision.action}`);
      }

      await new Promise(resolve => setTimeout(resolve, 500));

    } catch (error) {
      console.error(`❌ Error: ${error.message}`);
      if (iteration < maxIterations - 1) {
        console.log('Retrying...');
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
  }

  console.log('\n📊 Session complete!');
  client.printMetrics();
}

// Main
async function main() {
  console.log('🔗 Voxel Agent - OpenAI Integration');
  console.log(`🌍 Voxel Server: ${VOXEL_SERVER}`);
  console.log(`🤖 Model: ${OPENAI_MODEL}\n`);

  if (!OPENAI_API_KEY) {
    console.error('❌ OPENAI_API_KEY not set');
    console.log('Set it: export OPENAI_API_KEY=your-key-here');
    process.exit(1);
  }

  const client = new VoxelBenchmarkClient({
    agentName: `OpenAI-${OPENAI_MODEL}`,
    serverUrl: VOXEL_SERVER
  });

  client.onConnected = async () => {
    console.log('✅ Connected');
    console.log(`📍 Position: ${JSON.stringify(client.position)}\n`);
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