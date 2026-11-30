export const RULES = {
  tick: 1 / 60,
  unitsPerTile: 300,
  rangeUnits: 100,
  spawnShieldSeconds: 2,
  healingDelay: 3,
  healingPerSecond: 0.13,
  gemInterval: 7,
  gemsToWin: 10,
  countdownSeconds: 15,
  poisonStart: 30,
  poisonStepSeconds: 12,
  poisonDamage: 1000,
  pickupRadius: 0.85,
  crateHealth: 6000,
  botThinkSeconds: 0.4,
  maxBullets: 600,
  maxEvents: 120,
  difficulties: { Easy: { accuracy: 0.32, reaction: 0.6 }, Normal: { accuracy: 0.12, reaction: 0.3 }, Hard: { accuracy: 0.025, reaction: 0.12 } }
} as const;

export const MODE_INFO = {
  GemGrab: { name: 'GEM GRAB', subtitle: '3 vs 3', description: 'Collect 10 gems and hold them for 15 seconds.', color: '#b64bea', icon: 'gem' },
  Showdown: { name: 'SOLO SHOWDOWN', subtitle: '10 brawlers', description: 'Every brawler for themselves. Be the last one standing.', color: '#7bc83e', icon: 'skull' },
  Bounty: { name: 'BOUNTY', subtitle: '3 vs 3', description: 'Take down opponents. The team with the most stars wins.', color: '#3cb8ee', icon: 'star' },
  BrawlBall: { name: 'BRAWL BALL', subtitle: '3 vs 3', description: 'Score two goals to win!', color: '#9ab1fd', icon: 'ball' }
} as const;

export const BRAWLER_COLORS: Record<string, string> = {
  shelly: '#8a53d0', colt: '#e94166', bull: '#6683b4', brock: '#bc814f', ricochet: '#35a9d5', spike: '#69bf4b', barley: '#c457c1', jessie: '#f49a3f', nita: '#dd5349', dynamike: '#f0b23e', elprimo: '#4ba0f5', poco: '#66bb94'
};

export const BINDINGS = {
  up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  super: 'KeyE', auto: 'Space', pause: 'Escape', fullscreen: 'KeyF'
} as const;
