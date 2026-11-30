export const MAPMAKER_BANNER_BUILD = {
  sourceSHA: 'a05c7c85432b7b76dc95e260928ca99a8d7b37e3f3f83f856b3565a771ac8bab',
  graph: { path: '/assets/native/mapmaker_banners/ui.json', sha256: '46bf5df8a4543e8ee8f50ae1e9adac258987f8bd8d14e5249d0e0f4ab90fbee5' },
  roots: {
    event_canyon_banner: 4439,
    event_stormvalley_banner: 3004,
    event_gemmine_banner: 4125,
    event_brawlball_banner: 4618,
  },
  THEME_BANNERS: {
    Default: 'event_canyon_banner',
    DefaultShowdown: 'event_stormvalley_banner',
    Mine: 'event_gemmine_banner',
    Grassfield: 'event_brawlball_banner',
  },
} as const;
