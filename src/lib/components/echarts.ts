// Tree-shaken ECharts bundle: only the pieces FreshCraft uses.
import * as echarts from 'echarts/core';
import { BarChart, LineChart, HeatmapChart, TreemapChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, CalendarComponent, VisualMapComponent, MarkLineComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';

echarts.use([BarChart, LineChart, HeatmapChart, TreemapChart, GridComponent, TooltipComponent, CalendarComponent, VisualMapComponent, MarkLineComponent, SVGRenderer]);

export const init = echarts.init;
