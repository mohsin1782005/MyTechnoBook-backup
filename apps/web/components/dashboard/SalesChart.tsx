"use client";

import React from "react";
import { TrendingUp } from "lucide-react";

export function SalesChart() {
  // Hourly sales data
  const data = [
    { hour: "08:00", sales: 120 },
    { hour: "10:00", sales: 340 },
    { hour: "12:00", sales: 580 },
    { hour: "14:00", sales: 420 },
    { hour: "16:00", sales: 690 },
    { hour: "18:00", sales: 850 },
    { hour: "20:00", sales: 510 },
  ];

  const maxVal = Math.max(...data.map(d => d.sales));
  
  // Chart dimensions
  const width = 600;
  const height = 200;
  const padding = 30;
  
  // Helper to map coordinates
  const getX = (index: number) => padding + (index / (data.length - 1)) * (width - padding * 2);
  const getY = (value: number) => height - padding - (value / maxVal) * (height - padding * 2);

  // Generate SVG path string for the line
  const points = data.map((d, i) => `${getX(i)},${getY(d.sales)}`).join(" ");
  
  // Generate SVG path string for the area under the line
  const areaPoints = `${getX(0)},${height - padding} ${points} ${getX(data.length - 1)},${height - padding}`;

  return (
    <div className="bg-white p-6 rounded-2xl border border-teal-accent/10 shadow-sm flex flex-col space-y-4 select-none">
      <div className="flex justify-between items-center border-b border-light-grey pb-3">
        <div className="flex items-center space-x-2">
          <TrendingUp className="h-5 w-5 text-teal-accent animate-pulse" />
          <div>
            <h3 className="text-lg font-extrabold text-navy tracking-tight">Hourly Sales Trend</h3>
            <p className="text-xs text-muted-text">Real-time hourly performance tracking</p>
          </div>
        </div>
        <span className="text-xs font-bold px-2.5 py-1 bg-success-green-bg text-success-green rounded-full border border-success-green/10 flex items-center space-x-1">
          <span className="h-2 w-2 bg-success-green rounded-full animate-ping mr-1" />
          <span>Live updates</span>
        </span>
      </div>

      <div className="w-full overflow-x-auto scrollbar-none pt-2">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full min-w-[500px] h-auto">
          <defs>
            {/* Area gradient */}
            <linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#028090" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#028090" stopOpacity="0.00" />
            </linearGradient>
            {/* Line gradient */}
            <linearGradient id="lineGradient" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#028090" />
              <stop offset="50%" stopColor="#0d1b3e" />
              <stop offset="100%" stopColor="#028090" />
            </linearGradient>
          </defs>

          {/* Grid Lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const yVal = padding + ratio * (height - padding * 2);
            return (
              <line
                key={ratio}
                x1={padding}
                y1={yVal}
                x2={width - padding}
                y2={yVal}
                className="stroke-gray-100"
                strokeWidth={1}
                strokeDasharray="4,4"
              />
            );
          })}

          {/* Area Under the Line */}
          <polygon points={areaPoints} fill="url(#chartGradient)" />

          {/* Trend Line */}
          <polyline
            fill="none"
            stroke="url(#lineGradient)"
            strokeWidth={3}
            points={points}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Interactive Data Nodes */}
          {data.map((d, i) => (
            <g key={i} className="group cursor-pointer">
              {/* Outer glow ring on hover */}
              <circle
                cx={getX(i)}
                cy={getY(d.sales)}
                r={8}
                className="fill-teal-accent/20 stroke-teal-accent opacity-0 group-hover:opacity-100 transition-opacity duration-150"
                strokeWidth={1.5}
              />
              {/* Inner solid node */}
              <circle
                cx={getX(i)}
                cy={getY(d.sales)}
                r={4}
                className="fill-white stroke-teal-accent"
                strokeWidth={2.5}
              />
              {/* Tooltip background on hover */}
              <rect
                x={getX(i) - 30}
                y={getY(d.sales) - 28}
                width={60}
                height={18}
                rx={4}
                className="fill-navy opacity-0 group-hover:opacity-100 transition-opacity duration-150 shadow-md"
              />
              {/* Tooltip value on hover */}
              <text
                x={getX(i)}
                y={getY(d.sales) - 15}
                className="fill-white font-extrabold text-[10px] text-center opacity-0 group-hover:opacity-100 transition-opacity duration-150"
                textAnchor="middle"
              >
                ${d.sales}
              </text>
              {/* Axis Label */}
              <text
                x={getX(i)}
                y={height - 8}
                className="fill-muted-text font-bold text-[10px]"
                textAnchor="middle"
              >
                {d.hour}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}
