import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const POKEAPI_BASE = "https://pokeapi.co/api/v2";

// --- Input schemas ---

const pokemonNameSchema = z
  .string()
  .min(1, "Pokemon name is required")
  .describe("Pokemon name or ID (e.g. pikachu, charizard)");

const moveNameSchema = z
  .string()
  .min(1, "Move name is required")
  .describe("Move name or ID (e.g. thunderbolt, flamethrower)");

const abilityNameSchema = z
  .string()
  .min(1, "Ability name is required")
  .describe("Ability name or ID (e.g. static, blaze)");

const typeNameSchema = z
  .string()
  .min(1, "Type name is required")
  .describe("Pokemon type (e.g. fire, water, electric)");

const itemNameSchema = z
  .string()
  .min(1, "Item name is required")
  .describe("Item name or ID (e.g. potion, leftovers)");

const limitSchema = z
  .number()
  .int()
  .min(1)
  .max(100)
  .optional()
  .describe("Maximum number of results (default 20, max 100)");

// --- Helpers ---

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, "-");
}

function clampLimit(limit?: number): number {
  if (limit === undefined) return 20;
  return Math.min(Math.max(limit, 1), 100);
}

function jsonResponse(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errorResponse(message: string) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify({ error: message }, null, 2) }],
    isError: true,
  };
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    if (response.status === 404) {
      throw new Error(`Resource not found: ${url}`);
    }
    throw new Error(`PokeAPI request failed (${response.status}): ${url}`);
  }
  return (await response.json()) as T;
}

function getEnglishText(entries: Array<{ language: { name: string }; flavor_text?: string; effect?: string; short_effect?: string }>, field: "flavor_text" | "effect" | "short_effect"): string {
  const entry = entries.find((e) => e.language.name === "en");
  if (!entry) return "No English text available.";
  const text = entry[field];
  return text ? text.replace(/\f/g, " ").replace(/\n/g, " ") : "No English text available.";
}

type StatEntry = { stat: { name: string }; base_stat: number };

function getStat(stats: StatEntry[], statName: string): number {
  const stat = stats.find((s) => s.stat.name === statName);
  return stat?.base_stat ?? 0;
}

function getStatMap(stats: StatEntry[]) {
  return {
    hp: getStat(stats, "hp"),
    attack: getStat(stats, "attack"),
    defense: getStat(stats, "defense"),
    special_attack: getStat(stats, "special-attack"),
    special_defense: getStat(stats, "special-defense"),
    speed: getStat(stats, "speed"),
  };
}

// --- PokeAPI types (simplified) ---

type Pokemon = {
  id: number;
  name: string;
  height: number;
  weight: number;
  base_experience: number;
  types: Array<{ type: { name: string } }>;
  abilities: Array<{ ability: { name: string }; is_hidden: boolean }>;
  stats: StatEntry[];
  moves: Array<unknown>;
};

type PokemonSpecies = {
  generation: { name: string };
  habitat: { name: string } | null;
  color: { name: string };
  shape: { name: string };
  egg_groups: Array<{ name: string }>;
  capture_rate: number;
  growth_rate: { name: string };
  flavor_text_entries: Array<{ language: { name: string }; flavor_text: string }>;
  evolution_chain: { url: string };
};

type TypeData = {
  name: string;
  damage_relations: {
    double_damage_to: Array<{ name: string }>;
    half_damage_to: Array<{ name: string }>;
    no_damage_to: Array<{ name: string }>;
    double_damage_from: Array<{ name: string }>;
    half_damage_from: Array<{ name: string }>;
    no_damage_from: Array<{ name: string }>;
  };
  pokemon: Array<{ pokemon: { name: string } }>;
};

type EvolutionChainLink = {
  species: { name: string };
  evolution_details: Array<{ min_level: number | null; trigger: { name: string } }>;
  evolves_to: EvolutionChainLink[];
};

type EvolutionChain = {
  chain: EvolutionChainLink;
};

// --- Data fetchers ---

async function fetchPokemon(name: string): Promise<Pokemon> {
  return fetchJson<Pokemon>(`${POKEAPI_BASE}/pokemon/${normalizeName(name)}`);
}

async function fetchPokemonSpecies(name: string): Promise<PokemonSpecies> {
  return fetchJson<PokemonSpecies>(`${POKEAPI_BASE}/pokemon-species/${normalizeName(name)}`);
}

async function fetchType(type: string): Promise<TypeData> {
  return fetchJson<TypeData>(`${POKEAPI_BASE}/type/${normalizeName(type)}`);
}

// --- Business logic ---

function simplifyEvolutionChain(link: EvolutionChainLink): object {
  return {
    species: link.species.name,
    evolution_details: link.evolution_details.map((d) => ({
      min_level: d.min_level,
      trigger: d.trigger.name,
    })),
    evolves_to: link.evolves_to.map(simplifyEvolutionChain),
  };
}

function compareStat(a: number, b: number, label: string) {
  let winner: string;
  if (a > b) winner = "pokemon1";
  else if (b > a) winner = "pokemon2";
  else winner = "tie";

  return {
    label,
    pokemon1: a,
    pokemon2: b,
    winner,
    difference: a - b,
  };
}

function getEffectivenessLabel(multiplier: number): string {
  if (multiplier === 0) return "no effect";
  if (multiplier >= 4) return "super effective (4x)";
  if (multiplier >= 2) return "super effective (2x)";
  if (multiplier <= 0.25) return "not very effective (0.25x)";
  if (multiplier <= 0.5) return "not very effective (0.5x)";
  return "neutral";
}

async function getTypeMultiplier(attackingType: string, defendingTypes: string[]): Promise<number> {
  const attackType = await fetchType(attackingType);
  let multiplier = 1;

  for (const defType of defendingTypes) {
    if (attackType.damage_relations.no_damage_to.some((t) => t.name === defType)) {
      multiplier *= 0;
    } else if (attackType.damage_relations.double_damage_to.some((t) => t.name === defType)) {
      multiplier *= 2;
    } else if (attackType.damage_relations.half_damage_to.some((t) => t.name === defType)) {
      multiplier *= 0.5;
    }
  }

  return multiplier;
}

async function analyzeTypeMatchup(attackingType: string, defendingType: string) {
  const attackType = normalizeName(attackingType);
  const defType = normalizeName(defendingType);
  const multiplier = await getTypeMultiplier(attackType, [defType]);
  const effectiveness = getEffectivenessLabel(multiplier);

  let explanation: string;
  if (multiplier === 0) {
    explanation = `${attackType} moves have no effect on ${defType} type Pokemon.`;
  } else if (multiplier >= 2) {
    explanation = `${attackType} is super effective against ${defType} (x${multiplier}).`;
  } else if (multiplier <= 0.5) {
    explanation = `${attackType} is not very effective against ${defType} (x${multiplier}).`;
  } else {
    explanation = `${attackType} deals normal damage to ${defType} (x${multiplier}).`;
  }

  return { multiplier, effectiveness, explanation };
}

function summarizePokemon(pokemon: Pokemon) {
  const stats = getStatMap(pokemon.stats);
  return {
    name: pokemon.name,
    id: pokemon.id,
    types: pokemon.types.map((t) => t.type.name),
    stats,
    height: pokemon.height,
    weight: pokemon.weight,
    base_experience: pokemon.base_experience,
  };
}

async function getBestAttackingType(attackerTypes: string[], defenderTypes: string[]): Promise<{ type: string; multiplier: number }> {
  let best = { type: attackerTypes[0] ?? "normal", multiplier: 0 };

  for (const atkType of attackerTypes) {
    const multiplier = await getTypeMultiplier(atkType, defenderTypes);
    if (multiplier > best.multiplier) {
      best = { type: atkType, multiplier };
    }
  }

  return best;
}

async function determineTypeAdvantage(attackerTypes: string[], defenderTypes: string[]) {
  const attackerBest = await getBestAttackingType(attackerTypes, defenderTypes);
  const defenderBest = await getBestAttackingType(defenderTypes, attackerTypes);

  if (attackerBest.multiplier > defenderBest.multiplier) {
    return `${attackerBest.type} vs defender is stronger (${attackerBest.multiplier}x vs ${defenderBest.multiplier}x)`;
  }
  if (defenderBest.multiplier > attackerBest.multiplier) {
    return `Defender has type advantage (${defenderBest.multiplier}x vs ${attackerBest.multiplier}x)`;
  }
  return "Neither side has a clear type advantage";
}

function determineStatWinner(
  stats1: ReturnType<typeof getStatMap>,
  stats2: ReturnType<typeof getStatMap>,
  stat: keyof ReturnType<typeof getStatMap>,
  name1: string,
  name2: string
): string {
  if (stats1[stat] > stats2[stat]) return name1;
  if (stats2[stat] > stats1[stat]) return name2;
  return "tie";
}

function predictWinner(
  attacker: ReturnType<typeof summarizePokemon>,
  defender: ReturnType<typeof summarizePokemon>,
  typeAdvantage: string
): string {
  let attackerScore = 0;
  let defenderScore = 0;

  if (attacker.stats.attack + attacker.stats.special_attack > defender.stats.attack + defender.stats.special_attack) {
    attackerScore += 2;
  } else if (defender.stats.attack + defender.stats.special_attack > attacker.stats.attack + attacker.stats.special_attack) {
    defenderScore += 2;
  }

  if (attacker.stats.speed > defender.stats.speed) attackerScore += 1;
  else if (defender.stats.speed > attacker.stats.speed) defenderScore += 1;

  if (attacker.stats.defense + attacker.stats.special_defense > defender.stats.defense + defender.stats.special_defense) {
    attackerScore += 1;
  } else if (defender.stats.defense + defender.stats.special_defense > attacker.stats.defense + attacker.stats.special_defense) {
    defenderScore += 1;
  }

  if (typeAdvantage.includes("vs defender is stronger")) {
    attackerScore += 2;
  } else if (typeAdvantage.includes("Defender has type advantage")) {
    defenderScore += 2;
  }

  if (attackerScore > defenderScore) return attacker.name;
  if (defenderScore > attackerScore) return defender.name;
  return "too close to call";
}

// --- MCP Server ---

const server = new McpServer({
  name: "pokemon-battle-analyst-mcp",
  version: "1.0.0",
});

server.tool(
  "get_pokemon_base_stats",
  {
    pokemon: pokemonNameSchema,
  },
  async ({ pokemon }) => {
    try {
      const data = await fetchPokemon(pokemon);
      return jsonResponse({
        name: data.name,
        id: data.id,
        height: data.height,
        weight: data.weight,
        base_experience: data.base_experience,
        types: data.types.map((t) => t.type.name),
        abilities: data.abilities.map((a) => ({
          name: a.ability.name,
          is_hidden: a.is_hidden,
        })),
        stats: getStatMap(data.stats),
        total_moves: data.moves.length,
      });
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : "Unknown error");
    }
  }
);

server.tool(
  "get_move_details",
  {
    move: moveNameSchema,
  },
  async ({ move }) => {
    try {
      const data = await fetchJson<{
        name: string;
        type: { name: string };
        power: number | null;
        accuracy: number | null;
        pp: number;
        priority: number;
        damage_class: { name: string };
        effect_entries: Array<{ language: { name: string }; effect: string; short_effect: string }>;
      }>(`${POKEAPI_BASE}/move/${normalizeName(move)}`);

      return jsonResponse({
        name: data.name,
        type: data.type.name,
        power: data.power,
        accuracy: data.accuracy,
        pp: data.pp,
        priority: data.priority,
        damage_class: data.damage_class.name,
        effect_description: getEnglishText(data.effect_entries, "effect"),
      });
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : "Unknown error");
    }
  }
);

server.tool(
  "get_ability_effects",
  {
    ability: abilityNameSchema,
  },
  async ({ ability }) => {
    try {
      const data = await fetchJson<{
        name: string;
        effect_entries: Array<{ language: { name: string }; effect: string; short_effect: string }>;
        pokemon: Array<{ pokemon: { name: string }; is_hidden: boolean }>;
      }>(`${POKEAPI_BASE}/ability/${normalizeName(ability)}`);

      return jsonResponse({
        name: data.name,
        effect: getEnglishText(data.effect_entries, "effect"),
        short_effect: getEnglishText(data.effect_entries, "short_effect"),
        pokemon: data.pokemon.map((p) => ({
          name: p.pokemon.name,
          is_hidden: p.is_hidden,
        })),
      });
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : "Unknown error");
    }
  }
);

server.tool(
  "get_type_relations",
  {
    type: typeNameSchema,
  },
  async ({ type }) => {
    try {
      const data = await fetchType(type);
      const rel = data.damage_relations;

      return jsonResponse({
        type: data.name,
        double_damage_to: rel.double_damage_to.map((t) => t.name),
        half_damage_to: rel.half_damage_to.map((t) => t.name),
        no_damage_to: rel.no_damage_to.map((t) => t.name),
        double_damage_from: rel.double_damage_from.map((t) => t.name),
        half_damage_from: rel.half_damage_from.map((t) => t.name),
        no_damage_from: rel.no_damage_from.map((t) => t.name),
      });
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : "Unknown error");
    }
  }
);

server.tool(
  "get_evolution_chain",
  {
    pokemon: pokemonNameSchema,
  },
  async ({ pokemon }) => {
    try {
      const species = await fetchPokemonSpecies(pokemon);
      const chain = await fetchJson<EvolutionChain>(species.evolution_chain.url);

      return jsonResponse({
        pokemon: normalizeName(pokemon),
        evolution_chain: simplifyEvolutionChain(chain.chain),
      });
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : "Unknown error");
    }
  }
);

server.tool(
  "get_item_effects",
  {
    item: itemNameSchema,
  },
  async ({ item }) => {
    try {
      const data = await fetchJson<{
        name: string;
        category: { name: string };
        cost: number;
        attributes: Array<{ name: string }>;
        effect_entries: Array<{ language: { name: string }; effect: string; short_effect: string }>;
      }>(`${POKEAPI_BASE}/item/${normalizeName(item)}`);

      return jsonResponse({
        name: data.name,
        category: data.category.name,
        cost: data.cost,
        attributes: data.attributes.map((a) => a.name),
        effect: getEnglishText(data.effect_entries, "effect"),
        short_effect: getEnglishText(data.effect_entries, "short_effect"),
      });
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : "Unknown error");
    }
  }
);

server.tool(
  "get_location_encounters",
  {
    pokemon: pokemonNameSchema,
  },
  async ({ pokemon }) => {
    try {
      const encounters = await fetchJson<
        Array<{
          location_area: { name: string; url: string };
          version_details: Array<{
            version: { name: string };
            max_chance: number;
            encounter_details: Array<{
              min_level: number;
              max_level: number;
              chance: number;
              method: { name: string };
            }>;
          }>;
        }>
      >(`${POKEAPI_BASE}/pokemon/${normalizeName(pokemon)}/encounters`);

      const locations = encounters.map((enc) => ({
        location_area: enc.location_area.name,
        versions: enc.version_details.map((v) => ({
          version: v.version.name,
          max_chance: v.max_chance,
          methods: v.encounter_details.map((d) => ({
            method: d.method.name,
            min_level: d.min_level,
            max_level: d.max_level,
            chance: d.chance,
          })),
        })),
      }));

      return jsonResponse({
        pokemon: normalizeName(pokemon),
        total_locations: locations.length,
        locations,
      });
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : "Unknown error");
    }
  }
);

server.tool(
  "compare_pokemon",
  {
    pokemon1: pokemonNameSchema.describe("First Pokemon to compare"),
    pokemon2: pokemonNameSchema.describe("Second Pokemon to compare"),
  },
  async ({ pokemon1, pokemon2 }) => {
    try {
      const [p1, p2] = await Promise.all([fetchPokemon(pokemon1), fetchPokemon(pokemon2)]);
      const stats1 = getStatMap(p1.stats);
      const stats2 = getStatMap(p2.stats);

      return jsonResponse({
        pokemon1: { name: p1.name, id: p1.id },
        pokemon2: { name: p2.name, id: p2.id },
        comparison: {
          hp: compareStat(stats1.hp, stats2.hp, "HP"),
          attack: compareStat(stats1.attack, stats2.attack, "Attack"),
          defense: compareStat(stats1.defense, stats2.defense, "Defense"),
          special_attack: compareStat(stats1.special_attack, stats2.special_attack, "Special Attack"),
          special_defense: compareStat(stats1.special_defense, stats2.special_defense, "Special Defense"),
          speed: compareStat(stats1.speed, stats2.speed, "Speed"),
          height: compareStat(p1.height, p2.height, "Height"),
          weight: compareStat(p1.weight, p2.weight, "Weight"),
          base_experience: compareStat(p1.base_experience, p2.base_experience, "Base Experience"),
        },
      });
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : "Unknown error");
    }
  }
);

server.tool(
  "analyze_type_matchup",
  {
    attackingType: typeNameSchema.describe("The attacking move type"),
    defendingType: typeNameSchema.describe("The defending Pokemon type"),
  },
  async ({ attackingType, defendingType }) => {
    try {
      const result = await analyzeTypeMatchup(attackingType, defendingType);
      return jsonResponse(result);
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : "Unknown error");
    }
  }
);

server.tool(
  "get_pokemon_moves",
  {
    pokemon: pokemonNameSchema,
    limit: limitSchema,
  },
  async ({ pokemon, limit }) => {
    try {
      const data = await fetchPokemon(pokemon);
      const maxResults = clampLimit(limit);

      const moves = data.moves.slice(0, maxResults).map((entry) => {
        const move = entry as {
          move: { name: string };
          version_group_details: Array<{
            move_learn_method: { name: string };
            version_group: { name: string };
            level_learned_at: number;
          }>;
        };

        const latest = move.version_group_details[0];
        return {
          move_name: move.move.name,
          learn_method: latest?.move_learn_method.name ?? "unknown",
          version_group: latest?.version_group.name ?? "unknown",
          level_learned_at: latest?.level_learned_at ?? 0,
        };
      });

      return jsonResponse({
        pokemon: data.name,
        total_moves: data.moves.length,
        returned: moves.length,
        moves,
      });
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : "Unknown error");
    }
  }
);

server.tool(
  "get_pokemon_species_details",
  {
    pokemon: pokemonNameSchema,
  },
  async ({ pokemon }) => {
    try {
      const data = await fetchPokemonSpecies(pokemon);

      return jsonResponse({
        pokemon: normalizeName(pokemon),
        generation: data.generation.name,
        habitat: data.habitat?.name ?? "unknown",
        color: data.color.name,
        shape: data.shape.name,
        egg_groups: data.egg_groups.map((g) => g.name),
        capture_rate: data.capture_rate,
        growth_rate: data.growth_rate.name,
        flavor_text: getEnglishText(data.flavor_text_entries, "flavor_text"),
      });
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : "Unknown error");
    }
  }
);

server.tool(
  "search_pokemon_by_type",
  {
    type: typeNameSchema,
    limit: limitSchema,
  },
  async ({ type, limit }) => {
    try {
      const data = await fetchType(type);
      const maxResults = clampLimit(limit);
      const pokemon = data.pokemon.slice(0, maxResults).map((p) => p.pokemon.name);

      return jsonResponse({
        type: data.name,
        total: data.pokemon.length,
        returned: pokemon.length,
        pokemon,
      });
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : "Unknown error");
    }
  }
);

server.tool(
  "build_battle_report",
  {
    attacker: pokemonNameSchema.describe("The attacking Pokemon"),
    defender: pokemonNameSchema.describe("The defending Pokemon"),
  },
  async ({ attacker, defender }) => {
    try {
      const [attackerData, defenderData] = await Promise.all([
        fetchPokemon(attacker),
        fetchPokemon(defender),
      ]);

      const attackerSummary = summarizePokemon(attackerData);
      const defenderSummary = summarizePokemon(defenderData);

      const typeAdvantage = await determineTypeAdvantage(
        attackerSummary.types,
        defenderSummary.types
      );

      const speedWinner = determineStatWinner(
        attackerSummary.stats,
        defenderSummary.stats,
        "speed",
        attackerSummary.name,
        defenderSummary.name
      );

      const attackWinner = determineStatWinner(
        attackerSummary.stats,
        defenderSummary.stats,
        "attack",
        attackerSummary.name,
        defenderSummary.name
      );

      const defenseWinner = determineStatWinner(
        attackerSummary.stats,
        defenderSummary.stats,
        "defense",
        attackerSummary.name,
        defenderSummary.name
      );

      const predictedWinner = predictWinner(attackerSummary, defenderSummary, typeAdvantage);

      return jsonResponse({
        attacker: attackerSummary,
        defender: defenderSummary,
        stat_comparison: {
          hp: compareStat(attackerSummary.stats.hp, defenderSummary.stats.hp, "HP"),
          attack: compareStat(attackerSummary.stats.attack, defenderSummary.stats.attack, "Attack"),
          defense: compareStat(attackerSummary.stats.defense, defenderSummary.stats.defense, "Defense"),
          special_attack: compareStat(
            attackerSummary.stats.special_attack,
            defenderSummary.stats.special_attack,
            "Special Attack"
          ),
          special_defense: compareStat(
            attackerSummary.stats.special_defense,
            defenderSummary.stats.special_defense,
            "Special Defense"
          ),
          speed: compareStat(attackerSummary.stats.speed, defenderSummary.stats.speed, "Speed"),
        },
        type_advantage: typeAdvantage,
        speed_winner: speedWinner,
        attack_winner: attackWinner,
        defense_winner: defenseWinner,
        predicted_winner: predictedWinner,
      });
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : "Unknown error");
    }
  }
);

// --- Start server ---

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Failed to start MCP server:", err);
  process.exit(1);
});
