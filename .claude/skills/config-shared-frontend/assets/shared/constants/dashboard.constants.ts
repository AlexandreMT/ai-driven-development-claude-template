/** Period choices; render each label with `t(option.labelKey, { count: option.count })`. */
export const DASHBOARD_PERIOD_OPTIONS = [
  { value: '3', labelKey: 'dashboard.period.lastMonths', count: 3 },
  { value: '6', labelKey: 'dashboard.period.lastMonths', count: 6 },
  { value: '12', labelKey: 'dashboard.period.lastMonths', count: 12 },
  { value: '18', labelKey: 'dashboard.period.lastMonths', count: 18 },
  { value: '24', labelKey: 'dashboard.period.lastMonths', count: 24 },
] as const;

/** Item-count choices for `DashboardRankingListCard` (`limitOptions`). */
export const DASHBOARD_RANKING_LIMIT_OPTIONS = [
  { value: '5', labelKey: 'dashboard.ranking.limit', count: 5 },
  { value: '10', labelKey: 'dashboard.ranking.limit', count: 10 },
  { value: '15', labelKey: 'dashboard.ranking.limit', count: 15 },
] as const;
