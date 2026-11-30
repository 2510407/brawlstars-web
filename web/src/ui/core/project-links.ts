export const PROJECT_WEBSITE = 'https://sonrevenge.lol/';

const actions = new Set([
  'navigation-unavailable:support',
  'navigation-unavailable:scid',
  'settings-unavailable:button_faq',
  'settings-unavailable:button_sc_id',
  'settings-unavailable:button_terms',
  'settings-unavailable:button_privacy',
  'settings-unavailable:button_parentsguide',
  'shop-info:values',
]);

export function openProjectLink(action: string) {
  if (!actions.has(action)) return false;
  window.open(PROJECT_WEBSITE, '_blank', 'noopener,noreferrer');
  return true;
}
