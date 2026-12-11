import { number, labelCategory } from './behavior.js';

export const chartColors = { blue: '#416d9f', teal: '#147b7d', gold: '#95612b', purple: '#76528e', slate: '#2d6580' };
export const seriesColors = { pv: chartColors.blue, users: chartColors.slate, fav: chartColors.purple, cart: chartColors.teal, buy: chartColors.gold };
export const rankColor = (rank) => [chartColors.gold, chartColors.blue, chartColors.teal][rank - 1] || '#698495';
const palette = Object.values(chartColors);
const darkPalette = ['#a2adff', '#76d7bd', '#f0b774', '#d9b3ff', '#88bde6'];
function base(dark = false) {
  const ink = dark ? '#c0d0eb' : '#4f6575';
  return {
    animationDuration: 350, animationDurationUpdate: 250,
    textStyle: { fontFamily: 'Inter, Microsoft YaHei, sans-serif', color: ink },
    color: dark ? darkPalette : palette,
    tooltip: { trigger: 'axis', renderMode: 'richText', backgroundColor: dark ? '#263652' : '#fff', borderColor: dark ? '#405271' : '#dbe6eb', textStyle: { color: dark ? '#f1f5ff' : '#173342', fontSize: 12 }, padding: 14 },
    legend: { top: 4, right: 8, itemWidth: 14, itemHeight: 8, textStyle: { color: ink, fontSize: 12 }, icon: 'roundRect' },
    grid: { top: 57, bottom: 32, left: 54, right: 50, containLabel: false },
  };
}
const axis = (dark = false) => ({ axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: dark ? '#a6b9dc' : '#4f6575', fontSize: 12, margin: 10 }, splitLine: { lineStyle: { color: dark ? '#354561' : '#e4edf1', type: 'solid' } } });
const compact = value => value >= 10000 ? `${(value / 10000).toFixed(1)}万` : number(value);
const shorten = (label) => label.length > 11 ? `${label.slice(0, 10)}…` : label;

export function overviewTrendOption(days, { key, label }, color) {
  const style = base();
  const scale = axis();
  return {
    ...style,
    color: [color],
    legend: { show: false },
    tooltip: {
      ...style.tooltip,
      axisPointer: { type: 'line', lineStyle: { color, type: 'dashed' } },
      valueFormatter: value => `${number(value)} ${key === 'users' ? '人' : '次'}`,
    },
    grid: { top: 14, bottom: 29, left: 56, right: 17 },
    xAxis: {
      ...scale, type: 'category', data: days.map(day => day.day), boundaryGap: false,
      axisLabel: { ...scale.axisLabel, formatter: value => value.slice(5), hideOverlap: true, showMaxLabel: true },
      splitLine: { show: false },
    },
    yAxis: {
      ...scale, type: 'value', minInterval: 1, splitNumber: 4,
      axisLabel: { ...scale.axisLabel, formatter: value => value >= 1e8 ? `${Number((value / 1e8).toFixed(1))}亿` : compact(value) },
    },
    series: [{
      name: label, type: 'line', data: days.map(day => day[key]),
      symbol: 'circle', symbolSize: 7, showSymbol: days.length === 1, sampling: 'lttb',
      lineStyle: { width: 3, color },
      itemStyle: { color, borderColor: '#fff', borderWidth: 2 },
      areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [
        { offset: 0, color: `${color}46` }, { offset: 1, color: `${color}04` },
      ] } },
    }],
  };
}

export function trendOption(days, { detailed = false, dark = false } = {}) {
  const colors = dark ? darkPalette : palette;
  const style = base(dark);
  return {
    ...style,
    legend: detailed ? { ...style.legend, left: 'center', right: 'auto' } : style.legend,
    grid: { top: 66, bottom: 33, left: 50, right: 50 },
    xAxis: { type: 'category', data: days.map(d => d.day.slice(5)), ...axis(dark), boundaryGap: detailed, splitLine: { show: false } },
    yAxis: [
      { type: 'value', name: '浏览 / 次', ...axis(dark), axisLabel: { ...axis(dark).axisLabel, formatter: compact } },
      { type: 'value', name: detailed ? '用户及其他行为' : '购买 / 次', ...axis(dark), splitLine: { show: false }, axisLabel: { ...axis(dark).axisLabel, formatter: compact } },
    ],
    series: detailed ? [
      {
        name: '浏览数', type: 'bar', data: days.map(d => d.pv), barMaxWidth: 62,
        itemStyle: { color: dark ? colors[0] : { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [
          { offset: 0, color: colors[0] }, { offset: 1, color: `${colors[0]}35` },
        ] }, borderRadius: [4, 4, 0, 0] },
      },
      ...[['用户数', 'users', colors[4]], ['收藏数', 'fav', colors[3]], ['加购数', 'cart', colors[1]], ['购买数', 'buy', colors[2]]].map(([name, key, color]) => ({ name, type: 'line', yAxisIndex: 1, smooth: true, symbolSize: 5, data: days.map(d => d[key]), lineStyle: { width: 2, color }, itemStyle: { color } })),
    ] : [
      { name: '浏览量', type: 'line', smooth: true, symbol: 'circle', symbolSize: 6, data: days.map(d => d.pv), lineStyle: { width: 2.5 }, areaStyle: { opacity: .045 } },
      { name: '购买量', type: 'line', yAxisIndex: 1, smooth: true, symbol: 'diamond', symbolSize: 6, data: days.map(d => d.buy), lineStyle: { width: 2.5, color: colors[2] }, itemStyle: { color: colors[2] } },
    ],
  };
}

export function hourlyOption(hours) {
  const series = [['浏览', 'pv', seriesColors.pv], ['收藏', 'fav', seriesColors.fav], ['加购', 'cart', seriesColors.cart], ['购买', 'buy', seriesColors.buy]]
    .filter(([, key]) => hours.some((hour) => hour[key] > 0))
    .map(([name, key, color]) => key === 'pv'
      ? { name, type: 'bar', yAxisIndex: 0, data: hours.map((hour) => hour[key]), itemStyle: { color, borderRadius: [3, 3, 0, 0] }, barMaxWidth: 28 }
      : { name, type: 'line', yAxisIndex: 1, data: hours.map((hour) => hour[key]), itemStyle: { color }, lineStyle: { color, width: 2 }, symbolSize: 5 });
  const valueAxis = { ...axis(), type: 'value', minInterval: 1, axisLabel: { ...axis().axisLabel, formatter: compact } };
  return { ...base(), grid: { top: 60, bottom: 35, left: 54, right: 54 },
    xAxis: { ...axis(), type: 'category', data: hours.map(h => `${String(h.hour).padStart(2, '0')}:00`), splitLine: { show: false } },
    yAxis: [
      { ...valueAxis, name: '浏览 / 次', show: series.some((entry) => entry.yAxisIndex === 0) },
      { ...valueAxis, name: '其他行为 / 次', position: 'right', show: series.some((entry) => entry.yAxisIndex === 1), splitLine: { show: series.every((entry) => entry.yAxisIndex === 1) } },
    ],
    series,
  };
}

export function activityHeatmapOption(rows, key, label) {
  const days = [...new Set(rows.map(row => row.day))];
  const dayIndex = new Map(days.map((day, index) => [day, index]));
  const hours = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`);
  const data = rows.map(row => [row.hour, dayIndex.get(row.day), row[key]]);
  const style = base();
  return {
    ...style,
    legend: { show: false },
    grid: { top: 16, bottom: 50, left: 52, right: 13 },
    tooltip: { ...style.tooltip, trigger: 'item', renderMode: 'richText', formatter: ({ value: [hour, day, count] }) =>
      `${days[day]} ${hours[hour]}\n${label} ${number(count)} 次` },
    xAxis: { ...axis(), type: 'category', data: hours, axisLabel: { color: '#48616b', interval: 3, margin: 8 }, splitLine: { show: false } },
    yAxis: { ...axis(), type: 'category', data: days, inverse: true, axisLabel: { color: '#48616b', formatter: day => day.slice(5), hideOverlap: true }, splitLine: { show: false } },
    visualMap: { type: 'continuous', min: 0, max: Math.max(1, ...data.map(cell => cell[2])), orient: 'horizontal',
      left: 'center', bottom: 2, calculable: false, itemWidth: 10, itemHeight: 95, text: ['多', '少'],
      inRange: { color: key === 'buy' ? ['#f5f1e8', '#ce9851', seriesColors.buy] : ['#ecf4fb', '#8cb2d5', seriesColors.pv] } },
    series: [{ name: label, type: 'heatmap', data, itemStyle: { borderWidth: 0.8, borderColor: '#fafdfe' },
      emphasis: { itemStyle: { borderColor: '#173342', borderWidth: 1.5 } }, progressive: 0 }],
  };
}

export function rankingOption(values, field = 'category', dark = false, sample = false) {
  const list = values.slice(0, 8).reverse();
  return { ...base(dark), legend: { show: false }, grid: { top: 10, bottom: 25, left: field === 'category' ? 102 : 100, right: 35 },
    xAxis: { ...axis(dark), type: 'value', minInterval: 1 },
    yAxis: { ...axis(dark), type: 'category', data: list.map(r => field === 'category' ? labelCategory(r.id, sample) : `商品 ${r.id}`), axisLabel: { ...axis(dark).axisLabel, formatter: shorten }, splitLine: { show: false } },
    series: [{ name: '购买事件', type: 'bar', barMaxWidth: 20, data: list.map((entry, index) => ({ value: entry.count, itemStyle: { color: rankColor(list.length - index) } })), itemStyle: { borderRadius: [0, 4, 4, 0] }, label: { show: true, position: 'right', color: dark ? '#b8d6e1' : '#4f6575', fontSize: 12 } }],
  };
}

export function segmentOption(profiles) {
  const groups = new Map(); profiles.forEach(p => groups.set(p.segment, (groups.get(p.segment) || 0) + 1));
  const data = profiles.length && 'value' in profiles[0] ? profiles : [...groups].map(([name, value]) => ({ name, value }));
  return { ...base(), tooltip: { ...base().tooltip, trigger: 'item' }, legend: { orient: 'vertical', left: '57%', top: 'middle', itemGap: 15 },
    series: [{ type: 'pie', radius: ['48%', '73%'], center: ['28%', '50%'], avoidLabelOverlap: true, label: { show: false }, itemStyle: { borderColor: '#fff', borderWidth: 3, borderRadius: 4 }, data }],
  };
}

export function interestOption(profile, sample = false) {
  const cats = profile?.cats || [];
  const total = cats.reduce((sum, c) => sum + c[1], 0);
  return { ...base(), legend: { show: false }, grid: { top: 10, left: 100, right: 35, bottom: 25 },
    xAxis: { ...axis(), type: 'value', max: 100, axisLabel: { formatter: '{value}%' } },
    yAxis: { ...axis(), type: 'category', inverse: true, data: cats.slice(0, 5).map(([id]) => labelCategory(id, sample)), axisLabel: { ...axis().axisLabel, formatter: shorten }, splitLine: { show: false } },
    series: [{ type: 'bar', data: cats.slice(0, 5).map(([, n]) => Math.round(n / total * 100)), barMaxWidth: 16, itemStyle: { color: '#63a99e', borderRadius: [0, 5, 5, 0] }, label: { show: true, position: 'right', formatter: '{c}%', color: '#69898a', fontSize: 11 } }],
  };
}
