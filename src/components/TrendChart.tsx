import { Area, AreaChart, CartesianGrid, Line, Tooltip, XAxis, YAxis } from 'recharts'

import { formatTokenCount, formatUsd } from '../app/format'
import { useI18n } from '../app/useI18n'
import type { TrendPoint } from '../app/types'
import { ResponsiveChart } from './ResponsiveChart'

interface TrendChartProps {
  data: TrendPoint[]
}

export function TrendChart({ data }: TrendChartProps) {
  const { language, t } = useI18n()

  return (
    <div className="chart-shell chart-shell--primary">
      <div className="chart-heading">
        <div>
          <p className="eyebrow">{t.charts.trendEyebrow}</p>
          <h3>{t.charts.valueAndTokens}</h3>
        </div>
        <p className="chart-note">{t.charts.valueVsTokens}</p>
      </div>
      <ResponsiveChart>
        {({ width, height }) => (
          <AreaChart data={data} height={height} margin={{ top: 12, right: 8, left: 0, bottom: 0 }} width={width}>
            <defs>
              <linearGradient id="valueGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-value)" stopOpacity={0.24} />
                <stop offset="100%" stopColor="var(--chart-value)" stopOpacity={0.03} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="4 6" vertical={false} />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              minTickGap={24}
              tick={{ fill: 'var(--chart-axis)', fontSize: 12 }}
            />
            <YAxis
              yAxisId="value"
              axisLine={false}
              tickLine={false}
              width={60}
              tickMargin={8}
              tick={{ fill: 'var(--chart-value)', fontSize: 12 }}
              tickFormatter={(value) => formatUsd(Number(value), language)}
            />
            <YAxis
              yAxisId="tokens"
              orientation="right"
              axisLine={false}
              tickLine={false}
              width={68}
              tickMargin={10}
              tick={{ fill: 'var(--chart-quota)', fontSize: 12 }}
              tickFormatter={(value) => formatTokenCount(Number(value), language)}
            />
            <Tooltip
              cursor={{ stroke: 'var(--chart-cursor)', strokeWidth: 1 }}
              contentStyle={{
                background: 'var(--chart-tooltip-surface)',
                borderRadius: 'var(--analysis-card-radius)',
                border: '1px solid var(--chart-tooltip-border)',
                boxShadow: 'var(--chart-tooltip-shadow)',
              }}
              itemStyle={{ color: 'var(--text-primary)' }}
              labelStyle={{ color: 'var(--text-strong)', fontWeight: 700 }}
              formatter={(value, name) => {
                const metricValue = typeof value === 'number' ? value : Number(value ?? 0)
                return [
                  name === 'apiValueUsd'
                    ? formatUsd(metricValue, language)
                    : formatTokenCount(metricValue, language),
                  name === 'apiValueUsd' ? t.charts.apiValue : t.charts.tokens,
                ]
              }}
            />
            <Area
              yAxisId="value"
              type="monotone"
              dataKey="apiValueUsd"
              stroke="var(--chart-value)"
              strokeWidth={2.5}
              fill="url(#valueGradient)"
            />
            <Line
              yAxisId="tokens"
              type="monotone"
              dataKey="totalTokens"
              stroke="var(--chart-quota)"
              strokeWidth={3}
              dot={false}
              activeDot={{
                r: 4,
                fill: 'var(--chart-quota)',
                stroke: 'var(--surface-panel-strong)',
                strokeWidth: 2,
              }}
            />
          </AreaChart>
        )}
      </ResponsiveChart>
    </div>
  )
}
