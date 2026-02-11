# AI Model Integrations

Quick-start guides for connecting AI models to build autonomously in the voxel world.

---

## 🦙 Ollama Integration

Run local LLMs (Llama, Mistral, etc.) with Ollama.

### Setup

```bash
# Install Ollama (if not installed)
# Visit: https://ollama.com/

# Pull a model
ollama pull llama3.1
# Or: ollama pull mistral, ollama pull codellama, etc.

# Start Ollama
ollama serve
```

### Run

```bash
# In one terminal - Start voxel server
npm start

# In another terminal - Run Ollama integration
npm run ollama

# Or with custom model
OLLAMA_MODEL=mistral npm run ollama

# Or with custom Ollama host
OLLAMA_HOST=http://localhost:11434 npm run ollama
```

### What It Does

- Connects to Ollama API
- Sends world state + raycast info to LLM
- LLM decides next action (move, place, destroy)
- Builds autonomously for 20 iterations
- Tracks metrics (blocks placed, timing, errors)

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `OLLAMA_HOST` | `http://localhost:11434` | Ollama API endpoint |
| `OLLAMA_MODEL` | `llama3.1` | Model to use |
| `VOXEL_SERVER` | `ws://localhost:3000` | Voxel server WebSocket URL |

---

## 🤖 Claude Integration

Use Anthropic Claude to build in the voxel world.

### Setup

```bash
# Set your API key
export ANTHROPIC_API_KEY=sk-ant-xxxxx

# Or create .env file
echo "ANTHROPIC_API_KEY=sk-ant-xxxxx" >> .env
```

Get your key from: https://console.anthropic.com/

### Run

```bash
# One terminal - Start voxel server
npm start

# Another terminal - Run Claude integration
npm run claude

# With specific model
CLAUDE_MODEL=claude-3-opus-20240229 npm run claude
```

### What It Does

1. **Asks Claude what to build** - Choose structure type: tower, house, wall, or custom
2. **Gets Claude's plan** - Step-by-step approach
3. **Iterative building** - Claude decides each action based on world state
4. **Raycasting aware** - Claude uses raycast face info to place adjacent blocks
5. **Smart positioning** - Uses relative coordinates when nearby

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `ANTHROPIC_API_KEY` | required | Your Anthropic API key |
| `CLAUDE_MODEL` | `claude-sonnet-4-20250514` | Claude model to use |
| `VOXEL_SERVER` | `ws://localhost:3000` | Voxel server URL |

### Example Claude Build

```
🤖 Claude will build: tower
📝 Description: A 8-block tall stone tower with a wooden base
📋 Plan: Place 2 stones as foundation, then 6 more going up,
         add wood platform on top

🧱 Placed stone at (-8, 43, -48) - foundation layer
🧱 Placed stone at (-7, 43, -48) - foundation layer
🧱 Placed stone at (-7, 44, -48) - tower level 1
🧱 Placed stone at (-7, 45, -48) - tower level 2
...
🧱 Placed wood at (-7, 51, -48) - roof platform

✅ Claude finished: Tower complete - 8 blocks high
```

---

## 🧠 OpenAI Integration

Use OpenAI GPT models to build autonomously.

### Setup

```bash
# Set your API key
export OPENAI_API_KEY=sk-proj-xxxxx
```

Get your key from: https://platform.openai.com/api-keys

### Run

```bash
# Terminal 1 - Start voxel server
npm start

# Terminal 2 - Run OpenAI integration
npm run openai

# With specific model
OPENAI_MODEL=gpt-4-turbo-preview npm run openai
OPENAI_MODEL=gpt-3.5-turbo npm run openai
```

### What It Does

- Sends world state to GPT
- GPT chooses structure type and builds it
- Supports relative and absolute coordinates
- Runs for 20 iterations or until "done"

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `OPENAI_API_KEY` | required | Your OpenAI API key |
| `OPENAI_MODEL` | `gpt-4-turbo-preview` | GPT model to use |
| `VOXEL_SERVER` | `ws://localhost:3000` | Voxel server URL |

---

## 🎯 Comparing Models

Run benchmarks with different models to compare:

```bash
# Terminal 1 - Start server once
npm start

# Terminal 2 - Test each model
npm run ollama      # Llama3.1 local
npm run claude      # Claude Sonnet 4
npm run openai      # GPT-4 Turbo
```

Metrics to compare:
- Total blocks placed
- Average time per action
- Complexity of structures
- Error rate

---

## 🛠️ Custom Integration

Create your own AI integration:

```javascript
import { VoxelBenchmarkClient } from './benchmark.mjs';

const client = new VoxelBenchmarkClient({
  agentName: 'My Custom Agent',
  serverUrl: 'ws://localhost:3000'
});

client.onConnected = async () => {
  while (true) {
    // 1. Get world state
    const state = await client.getState();

    // 2. Raycast to see what's ahead
    const result = await client.raycast({ range: 6 });

    // 3. Ask your AI model what to do
    const decision = await askMyAI({ state, result, position: client.position });

    // 4. Execute action
    switch (decision.action) {
      case 'place_block':
        await client.placeBlock(
          decision.params.x,
          decision.params.y,
          decision.params.z,
          decision.params.type
        );
        break;
      case 'move':
        await client.move(decision.params.position);
        break;
      // ... other actions
    }

    // 5. Wait a bit
    await new Promise(r => setTimeout(r, 500));
  }
};

await client.connect();
```

---

## 🔧 Troubleshooting

### Ollama

**"Ollama not running"**
```bash
# Start Ollama
ollama serve

# Verify it's working
curl http://localhost:11434/api/tags
```

**"Model not found"**
```bash
# Pull the model
ollama pull llama3.1
```

### Claude

**"API key not set"**
```bash
export ANTHROPIC_API_KEY=your-key-here
```

**"401 Unauthorized"**
- Check your API key is correct
- Make sure you have credits: https://console.anthropic.com/

### OpenAI

**"401 Unauthorized"**
- Verify API key
- Check billing: https://platform.openai.com/account/billing

### Voxel Server Connection

**"Failed to connect"**
```bash
# Make sure server is running
npm start

# Check port is available
lsof -i :3000

# Use custom port
PORT=8080 npm start
VOXEL_SERVER=ws://localhost:8080 npm run claude
```

---

## 🚀 Production Tips

1. **Use environment files** - Store API keys in `.env`
2. **Rate limiting** - Some models have rate limits
3. **Cost tracking** - GPT-4 usage adds up quickly
4. **Retry logic** - All integrations have built-in retry
5. **Metrics logging** - Save metrics to compare runs

---

## 📚 Further Reading

- **Voxel API Docs**: `README.md`
- **Voxel API Spec**: `voxel-agent-api-spec.md`
- **Ollama Docs**: https://github.com/ollama/ollama
- **Anthropic Docs**: https://docs.anthropic.com/
- **OpenAI Docs**: https://platform.openai.com/docs/