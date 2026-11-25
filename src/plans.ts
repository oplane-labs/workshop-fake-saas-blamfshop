export const PLANS = [
  { id: 'hobbyist', name: 'Hobbyist', price: '€0', blurb: 'For one shop and a dream.', features: ['Payments and email', 'Community support'] },
  { id: 'merchant', name: 'Merchant', price: '€49', blurb: 'Most shops start here.', features: ['Telemetry dashboards', 'Logistics at member rates'] },
  { id: 'emporium', name: 'Emporium', price: '€399', blurb: 'For brands with a warehouse and a lawyer.', features: ['Multiple storefronts', 'Dedicated account manager', 'Custom integrations', '99.95% uptime SLA'] },
] as const

export type PlanId = (typeof PLANS)[number]['id']

export const isPlan = (id: string): id is PlanId => PLANS.some((p) => p.id === id)
