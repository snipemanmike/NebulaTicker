import { useMemo } from 'react';
import type { PricePoint } from '../../shared/types';

interface Props {
  data: PricePoint[];
  width?: number;
  height?: number;
  positive?: boolean;
}

const Sparkline = ({ data, width = 110, height = 36, positive = true }: Props) => {
  const path = useMemo(() => buildPath(data, width, height), [data, width, height]);
  const stroke = positive ? '#34d399' : '#f87171';

  if (!data.length) {
    return <div className="sparkline-placeholder">—</div>;
  }

  return (
    <svg className="sparkline" width={width} height={height} role="presentation">
      <path d={path} stroke={stroke} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={width} cy={getY(data[data.length - 1].price, data, height)} r={3} fill={stroke} />
    </svg>
  );
};

export default Sparkline;

function buildPath(points: PricePoint[], width: number, height: number) {
  if (points.length === 0) {
    return '';
  }
  const prices = points.map((point) => point.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const range = max - min || 1;
  const step = width / Math.max(points.length - 1, 1);

  return points
    .map((point, index) => {
      const x = index * step;
      const y = height - ((point.price - min) / range) * height;
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function getY(value: number, points: PricePoint[], height: number) {
  const prices = points.map((point) => point.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const range = max - min || 1;
  return height - ((value - min) / range) * height;
}
