export const PASS_REFERENCE = {
  season: 56,
  progress: 175,
  required: 950,
  nextTier: 38,
  remaining: '3d 17h',
  rewards: [
    { tier: 1, upper: { export: 'brawlpass_reward_premium_coins', amount: 1000 }, lower: { export: 'brawlpass_reward_free_power_points', amount: 1000 } },
    { tier: 2, upper: { export: 'brawlpass_reward_premium_power_points', amount: 500 }, lower: { export: 'brawlpass_reward_free_coins', amount: 1000 } },
    { tier: 3, upper: { export: 'brawlpass_reward_premium_cosmetic_coins', amount: 1000 }, lower: { export: 'brawlpass_reward_free_mega_box', amount: 0 } },
  ],
} as const;
