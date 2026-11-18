export { compassPoint } from './conditionLayers'

// Small formatting shared by the forecast cards (the chart's own wording is
// in forecastChart.ts).

export const feet = (v: number) => `${Math.round(v).toLocaleString('en-US')} ft`
