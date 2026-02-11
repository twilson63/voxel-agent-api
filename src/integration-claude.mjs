#!/usr/bin/env node

/**
 * Anthropic Claude Integration for Voxel Agent
 * Demonstrates connecting Claude to build autonomously
 */

import { VoxelBenchmarkClient } from './benchmark.mjs';

// Configuration
const CLAUDE_API_KEY = process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY;
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-4-20250514';
const VOXEL_SERVER = process.env.VOXEL_SERVER || 'ws://localhost:3000';

async function askClaude(prompt) {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': CLAUDE_API_KEY,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: prompt
        }
      ]
    })
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Claude API error: ${response.status} - ${error}`);
  }

  const data = await response.json();
  const content = data.content[0].text;

  // Extract JSON from response (Claude might wrap it in markdown)
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    return JSON.parse(jsonMatch[0]);
  }

  throw new Error('Could not parse JSON from Claude response');
}

async function runBuildingSession(client) {
  console.log(`\n🤖 Starting ${CLAUDE_MODEL} building session...\n`);

  // Ask Claude what it wants to build
  const taskPrompt = `You are an AI builder in a voxel world. Your position is at (${client.position.x.toFixed(0)}, ${client.position.y.toFixed(0)}, ${client.position.z.toFixed(0)}).

What would you like to build? Choose one:
- tower: Build a tall tower (5-10 blocks high)
- house: Build a small house with walls and roof
- wall: Build a straight wall (10 blocks long)
- custom: Describe your own custom structure

Respond in this JSON format:
{
  "structure": "tower|house|wall|custom",
  "description": "brief description of what you'll build",
  "plan": "step by step of how you'll build it"
}`;

  const taskChoice = await askClaude(taskPrompt);
  console.log(`🏗️  ${CLAUDE_MODEL} will build: ${taskChoice.structure}`);
  console.log(`📝 Description: ${taskChoice.description}`);
  console.log(`📋 Plan: ${taskChoice.plan}\n`);

  let iteration = 0;
  const maxIterations = 25;

  while (iteration < maxIterations) {
    iteration++;

    // Get current world state
    const state = await client.getState();

    // Raycast to see what's in front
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

    const context = `Building: ${taskChoice.description}

Your position: (${client.position.x.toFixed(0)}, ${client.position.y.toFixed(0)}, ${client.position.z.toFixed(0)})

Raycast result: ${raycast.hit ? `Hit ${raycast.block.type} block at (${raycast.block.x}, ${raycast.block.y}, ${raycast.block.z})` : 'No block in range'}

Nearby blocks (${nearbyBlocks.length}): ${nearbyBlocks.slice(0, 8).map(b => `${b.type} at (${b.x},${b.y},${b.z})`).join(', ')}

Total blocks placed: ${client.metrics?.blocksPlaced || 0}

If raycast hit, you can place block adjacent to hit block by adding face normal:
face: ${raycast.face ? `(${raycast.face.x}, ${raycast.face.y}, ${raycast.face.z})` : 'none'}
adjacent position: (${raycast.block?.x + raycast.face?.x || 0}, ${raycast.block?.y + raycast.face?.y || 0}, ${raycast.block?.z + raycast.face?.z || 0})

Decide your next action. Respond ONLY with JSON:
{
  "action": "move" | "place_block" | "destroy_block" | "done",
  "params": {
    "x": number (relative if <50, absolute if >=50),
    "y": number (relative if <50, absolute if >=50),
    "z": number (relative if <50, absolute if >=50),
    "type": "wood|stone|brick|grass|dirt|water",
    "reason": "brief explanation"
  }
}

For "place_block":
- Use relative coordinates (small numbers) to build near your current position
- Or use raycast face to place adjacent to hit block
- Example: if raycast hit at (10,30,10) with face (0,1,0), place at (10,31,10)

For "move":
- Use relative coordinates (small numbers) to move nearby

Use "done" when you've finished the structure.`;

    console.log(`\n📝 Iteration ${iteration}: Asking Claude...`);

    try {
      const decision = await askClaude(context);

      if (decision.action === 'done') {
        console.log(`✅ ${CLAUDE_MODEL} finished: ${decision.params?.reason || 'Structure complete'}`);
        break;
      }

      console.log(`🎯 Action: ${decision.action}`);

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
          const { x = 0, y = 0, z = 0, type = 'wood' } = decision.params;

          // If coordinates are small, treat as relative
          const absX = Math.abs(x) < 50 ? client.position.x + x : x;
          const absY = Math.abs(y) < 50 ? client.position.y + y : y;
          const absZ = Math.abs(z) < 50 ? client.position.z + z : z;

          await client.placeBlock(absX, absY, absZ, type);
          console.log(`🧱 Placed ${type} at (${absX}, ${absY}, ${absZ}) - ${decision.params.reason}`);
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

      // Delay between actions
      await new Promise(resolve => setTimeout(resolve, 500));

    } catch (error) {
      console.error(`❌ Error in iteration ${iteration}:`, error.message);
      if (iteration < maxIterations) {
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
  console.log('🔗 Voxel Agent - Anthropic Claude Integration');
  console.log(`🌍 Voxel Server: ${VOXEL_SERVER}`);
  console.log(`🤖 Claude Model: ${CLAUDE_MODEL}\n`);

  // Check API key
  if (!CLAUDE_API_KEY) {
    console.error('❌ ANTHROPIC_API_KEY not set');
    console.log('Set it: export ANTHROPIC_API_KEY=your-key-here');
    console.log('Get key: https://console.anthropic.com/');
    process.exit(1);
  }

  // Create client
  const client = new VoxelBenchmarkClient({
    agentName: `Claude-${CLAUDE_MODEL}`,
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