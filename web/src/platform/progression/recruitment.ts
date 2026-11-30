export const RECRUITMENT_BUILD = {
  version: 1, build: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  percentageKey: 10054, percentageFallback: 100, divisor: 100, roundingBias: 99,
} as const;
export const LOCAL_RECRUITMENT_POLICY = { provenance: 'local-all-playable', maximumEntries: 4096, maximumValue: 0x7fffffff } as const;
export interface CreditFameConversion { index: number; credits: number; fame: number; fameAfter: number }
export interface LocalRecruitment { version: 1; build: string; policy: 'local-all-playable'; fame: number; conversions: CreditFameConversion[] }
const counter = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= LOCAL_RECRUITMENT_POLICY.maximumValue;

export function creditFameValue(credits: number, percentage: number = RECRUITMENT_BUILD.percentageFallback) {
  if (!counter(credits) || !counter(percentage)) throw new Error('Invalid credit conversion snapshot');
  if (!percentage || !credits) return 0;
  const product = credits * percentage;
  if (!Number.isSafeInteger(product) || product > LOCAL_RECRUITMENT_POLICY.maximumValue - RECRUITMENT_BUILD.roundingBias) throw new Error('Credit conversion exceeds the supported native arithmetic range');
  return Math.trunc((product + RECRUITMENT_BUILD.roundingBias) / RECRUITMENT_BUILD.divisor);
}

export function readLocalRecruitment(value: unknown): LocalRecruitment | null {
  if (value === undefined) return { version: 1, build: RECRUITMENT_BUILD.build, policy: LOCAL_RECRUITMENT_POLICY.provenance, fame: 0, conversions: [] };
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<LocalRecruitment>;
  if (row.version !== 1 || row.build !== RECRUITMENT_BUILD.build || row.policy !== LOCAL_RECRUITMENT_POLICY.provenance || !counter(row.fame) || !Array.isArray(row.conversions) || row.conversions.length > LOCAL_RECRUITMENT_POLICY.maximumEntries) return null;
  let fame = 0, previous = 0;
  try {
    for (const item of Array.from(row.conversions)) {
      if (!item || !counter(item.index) || item.index <= previous || !counter(item.credits) || item.credits < 1 || !counter(item.fame) || item.fame !== creditFameValue(item.credits) || !counter(item.fameAfter)) return null;
      fame += item.fame; if (!counter(fame) || item.fameAfter !== fame) return null; previous = item.index;
    }
  } catch { return null; }
  if (row.fame !== fame) return null;
  return { version: 1, build: row.build, policy: row.policy, fame, conversions: row.conversions.map(item => ({ index: item.index, credits: item.credits, fame: item.fame, fameAfter: item.fameAfter })) };
}

export function convertAllOwnedCredits(value: LocalRecruitment | undefined, credits: number, index: number) {
  const account = readLocalRecruitment(value);
  if (!account || !counter(index) || index < 1 || index <= (account.conversions.at(-1)?.index ?? 0)) throw new Error('Saved recruitment conversion history is invalid');
  const fame = creditFameValue(credits), after = account.fame + fame;
  if (!fame || !counter(after) || account.conversions.length >= LOCAL_RECRUITMENT_POLICY.maximumEntries) throw new Error('Credit conversion cannot be committed');
  account.fame = after; account.conversions.push({ index, credits, fame, fameAfter: after }); return account;
}
