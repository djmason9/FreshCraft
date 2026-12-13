import { moneyCompact, money } from './money';

export type ChartTheme = {
	income: string;
	expense: string;
	net: string;
	prev: string;
	grid: string;
	axis: string;
	ink: string;
	ink2: string;
	surface: string;
	brand: string;
	channels: string[];
	other: string;
	seq: string[];
};

export function readTheme(el: Element): ChartTheme {
	const s = getComputedStyle(el);
	const v = (n: string) => s.getPropertyValue(n).trim();
	const dark = document.documentElement.dataset.theme === 'dark';
	return {
		income: v('--series-income'),
		expense: v('--series-expense'),
		net: v('--series-net'),
		prev: v('--series-prev'),
		grid: v('--grid'),
		axis: v('--axis'),
		ink: v('--ink'),
		ink2: v('--ink-3'),
		surface: v('--surface'),
		brand: v('--brand'),
		channels: [v('--ch-1'), v('--ch-2'), v('--ch-3')],
		other: v('--ch-other'),
		// Sequential blue ramp (light → dark), reversed for dark mode so "more" is always more contrast.
		seq: dark
			? ['#1d2a3a', '#0f4a96', '#1b64be', '#257de0', '#519ced', '#9dc8f7']
			: ['#eef5fe', '#cce3fd', '#9dc8f7', '#519ced', '#2370cd', '#0e3d7e']
	};
}

/** Recessive axes + hairline grid, money ticks. */
export function axes(t: ChartTheme, categories: string[], opts: { horizontal?: boolean; currency?: string } = {}) {
	const cat = {
		type: 'category' as const,
		data: categories,
		axisLine: { lineStyle: { color: t.axis } },
		axisTick: { show: false },
		axisLabel: { color: t.ink2, fontSize: 11, hideOverlap: true }
	};
	const val = {
		type: 'value' as const,
		splitLine: { lineStyle: { color: t.grid, width: 1 } },
		axisLabel: { color: t.ink2, fontSize: 11, formatter: (n: number) => moneyCompact(n, opts.currency) }
	};
	return opts.horizontal ? { xAxis: val, yAxis: { ...cat, inverse: true } } : { xAxis: cat, yAxis: val };
}

export function tooltip(t: ChartTheme, currency = 'USD', trigger: 'axis' | 'item' = 'axis') {
	return {
		trigger,
		confine: true,
		backgroundColor: t.surface,
		borderColor: t.grid,
		textStyle: { color: t.ink, fontSize: 12 },
		valueFormatter: (n: unknown) => (typeof n === 'number' ? money(n, currency) : String(n ?? '')),
		axisPointer: trigger === 'axis' ? { type: 'line' as const, lineStyle: { color: t.axis } } : undefined
	};
}

export const GRID = { left: 8, right: 12, top: 16, bottom: 8, outerBoundsMode: 'same' as const, outerBoundsContain: 'axisLabel' as const };

/** Bar mark spec: thin, 4px rounded data-end, 2px surface gap between neighbours. */
export function barStyle(color: string, surface: string, horizontal = false) {
	return {
		color,
		borderRadius: horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0],
		borderColor: surface,
		borderWidth: 1
	};
}

export function lineSeries(name: string, data: number[], color: string, surface: string, opts: { dashed?: boolean; area?: boolean } = {}) {
	return {
		name,
		type: 'line' as const,
		data,
		smooth: false,
		symbol: 'circle',
		symbolSize: 8,
		showSymbol: false,
		lineStyle: { width: 2, color, type: opts.dashed ? ('dashed' as const) : ('solid' as const) },
		itemStyle: { color, borderColor: surface, borderWidth: 2 },
		emphasis: { focus: 'series' as const },
		...(opts.area ? { areaStyle: { color, opacity: 0.08 } } : {})
	};
}
