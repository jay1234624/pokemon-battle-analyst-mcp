# Pokemon Battle Analyst MCP

A beginner-friendly [Model Context Protocol (MCP)](https://modelcontextprotocol.io) server for Pokemon battle analysis. It uses the [PokeAPI](https://pokeapi.co/) to fetch Pokemon data and exposes 13 tools for stats, type matchups, evolutions, and battle predictions.

## Requirements

- Node.js 18+ (for native `fetch`)
- npm

## Setup

```bash
npm install
npm run build
```

## Running

```bash
npm start
```

The server uses **stdio** transport, so it is meant to be launched by an MCP client (such as Cursor).

### Cursor configuration

Add this to your MCP settings:

```json
{
  "mcpServers": {
    "pokemon-battle-analyst": {
      "command": "node",
      "args": ["/absolute/path/to/pokemon-battle-analyst-mcp/dist/index.js"]
    }
  }
}
```

Replace the path with your local project path.

## Tools

All tools accept Pokemon names, moves, abilities, types, or items as strings. Names are normalized automatically (trimmed, lowercased, spaces replaced with hyphens).

### 1. `get_pokemon_base_stats`

Fetch base Pokemon information.

**Parameters:**
- `pokemon` (string) — Pokemon name or ID

**Returns:** name, id, height, weight, base_experience, types, abilities, stats, total_moves

**Example:** `get_pokemon_base_stats({ pokemon: "pikachu" })`

---

### 2. `get_move_details`

Get details about a Pokemon move.

**Parameters:**
- `move` (string) — Move name or ID

**Returns:** type, power, accuracy, pp, priority, damage_class, effect_description

**Example:** `get_move_details({ move: "thunderbolt" })`

---

### 3. `get_ability_effects`

Get ability effects and which Pokemon have the ability.

**Parameters:**
- `ability` (string) — Ability name or ID

**Returns:** name, effect, short_effect, pokemon (with is_hidden flag)

**Example:** `get_ability_effects({ ability: "static" })`

---

### 4. `get_type_relations`

Get type effectiveness relationships for a Pokemon type.

**Parameters:**
- `type` (string) — Type name (e.g. fire, water)

**Returns:** double_damage_to, half_damage_to, no_damage_to, double_damage_from, half_damage_from, no_damage_from

**Example:** `get_type_relations({ type: "fire" })`

---

### 5. `get_evolution_chain`

Fetch a Pokemon's evolution chain.

**Parameters:**
- `pokemon` (string) — Pokemon name or ID

**Returns:** A simplified evolution tree with species names, evolution triggers, and min levels

**Example:** `get_evolution_chain({ pokemon: "bulbasaur" })`

---

### 6. `get_item_effects`

Get item category, cost, attributes, and effects.

**Parameters:**
- `item` (string) — Item name or ID

**Returns:** category, cost, attributes, effect, short_effect

**Example:** `get_item_effects({ item: "leftovers" })`

---

### 7. `get_location_encounters`

Find where a Pokemon can be encountered in the wild.

**Parameters:**
- `pokemon` (string) — Pokemon name or ID

**Returns:** List of location areas with version, encounter method, level range, and chance

**Example:** `get_location_encounters({ pokemon: "pikachu" })`

---

### 8. `compare_pokemon`

Side-by-side stat comparison of two Pokemon.

**Parameters:**
- `pokemon1` (string) — First Pokemon
- `pokemon2` (string) — Second Pokemon

**Returns:** Comparison of HP, Attack, Defense, Special Attack, Special Defense, Speed, Height, Weight, and Base Experience with winner for each

**Example:** `compare_pokemon({ pokemon1: "charizard", pokemon2: "blastoise" })`

---

### 9. `analyze_type_matchup`

Analyze how effective one type is against another.

**Parameters:**
- `attackingType` (string) — Attacking move type
- `defendingType` (string) — Defending Pokemon type

**Returns:** multiplier, effectiveness label, explanation

**Example:** `analyze_type_matchup({ attackingType: "electric", defendingType: "water" })`

---

### 10. `get_pokemon_moves`

List moves a Pokemon can learn.

**Parameters:**
- `pokemon` (string) — Pokemon name or ID
- `limit` (number, optional) — Max results (default 20, max 100)

**Returns:** move_name, learn_method, version_group, level_learned_at

**Example:** `get_pokemon_moves({ pokemon: "mewtwo", limit: 10 })`

---

### 11. `get_pokemon_species_details`

Get species-level details like habitat, color, and flavor text.

**Parameters:**
- `pokemon` (string) — Pokemon name or ID

**Returns:** generation, habitat, color, shape, egg_groups, capture_rate, growth_rate, flavor_text

**Example:** `get_pokemon_species_details({ pokemon: "eevee" })`

---

### 12. `search_pokemon_by_type`

Find Pokemon that have a given type.

**Parameters:**
- `type` (string) — Type name
- `limit` (number, optional) — Max results (default 20, max 100)

**Returns:** List of Pokemon names with that type

**Example:** `search_pokemon_by_type({ type: "dragon", limit: 15 })`

---

### 13. `build_battle_report`

Advanced battle analysis comparing two Pokemon.

**Parameters:**
- `attacker` (string) — Attacking Pokemon
- `defender` (string) — Defending Pokemon

**Returns:**
- `attacker` — Summary with stats and types
- `defender` — Summary with stats and types
- `stat_comparison` — Full stat breakdown
- `type_advantage` — Who has the better type matchup
- `speed_winner` — Faster Pokemon
- `attack_winner` — Higher physical attack
- `defense_winner` — Higher physical defense
- `predicted_winner` — Overall predicted winner

**Example:** `build_battle_report({ attacker: "garchomp", defender: "salamence" })`

## Project structure

```
pokemon-battle-analyst-mcp/
├── src/
│   └── index.ts      # MCP server and all 13 tools
├── package.json
├── tsconfig.json
├── README.md
└── .gitignore
```

## License

MIT
